//! Where in the sky each auroral color is emitted, from electron-beam physics.
//! Prints the constants shader/sky.ts uses: for each emission a lower edge h0 (km)
//! and two e-folding widths in ln(height). Sources are in ../docs/aurora-physics.md.

/// US Standard Atmosphere 1976: height km, temperature K, number densities m^-3.
const ATM: [(f64, f64, f64, f64, f64); 12] = [
    // h, T, N2, O, O2
    (86.0, 186.87, 1.130e20, 8.600e16, 3.031e19),
    (90.0, 186.87, 5.547e19, 2.443e17, 1.479e19),
    (100.0, 195.08, 9.210e18, 4.298e17, 2.151e18),
    (110.0, 240.00, 1.641e18, 2.303e17, 2.621e17),
    (120.0, 360.00, 3.726e17, 9.275e16, 4.395e16),
    (130.0, 469.27, 1.326e17, 4.625e16, 1.376e16),
    (150.0, 634.39, 3.124e16, 1.780e16, 2.750e15),
    (200.0, 854.56, 2.925e15, 4.050e15, 1.918e14),
    (250.0, 941.33, 4.826e14, 1.380e15, 2.469e13),
    (300.0, 976.01, 9.593e13, 5.443e14, 3.942e12),
    (400.0, 995.83, 4.669e12, 9.584e13, 1.252e11),
    (500.0, 999.24, 2.592e11, 1.836e13, 4.607e9),
];

/// Fang et al. 2010, GRL 37, L22106, table 1 (mono-energetic electrons).
const P: [[f64; 4]; 8] = [
    [1.24616, 1.45903, -2.42269e-1, 5.95459e-2],
    [2.23976, -4.22918e-7, 1.36458e-2, 2.53332e-3],
    [1.41754, 1.44597e-1, 1.70433e-2, 6.39717e-4],
    [2.48775e-1, -1.50890e-1, 6.30894e-9, 1.23707e-3],
    [-4.65119e-1, -1.05081e-1, -8.95701e-2, 1.22450e-2],
    [3.86019e-1, 1.75430e-3, -7.42960e-4, 4.60881e-4],
    [-6.45454e-1, 8.49555e-4, -4.28581e-2, -2.99302e-3],
    [9.48930e-1, 1.97385e-1, -2.50660e-3, -2.06938e-3],
];

struct Air { t: f64, n2: f64, o: f64, o2: f64, rho: f64, scale: f64 }

/// Air at height h (km), densities in cm^-3, rho in g/cm^3, scale height in cm.
fn air(h: f64) -> Air {
    let at = |h: f64| {
        let i = (1..ATM.len() - 1).find(|&i| ATM[i].0 >= h).unwrap_or(ATM.len() - 1);
        let (a, b) = (ATM[i - 1], ATM[i]);
        let f = (h - a.0) / (b.0 - a.0);
        let lg = |x: f64, y: f64| (x.ln() * (1.0 - f) + y.ln() * f).exp() * 1e-6;
        (a.1 + (b.1 - a.1) * f, lg(a.2, b.2), lg(a.3, b.3), lg(a.4, b.4))
    };
    let rho = |s: (f64, f64, f64, f64)| (s.1 * 28.013 + s.2 * 15.999 + s.3 * 31.998) * 1.66054e-24;
    let s = at(h);
    let (lo, hi) = (rho(at(h - 1.0)), rho(at(h + 1.0)));
    Air { t: s.0, n2: s.1, o: s.2, o2: s.3, rho: rho(s), scale: 2.0e5 / (lo / hi).ln() }
}

/// Ion pairs made per unit energy flux by a beam of e keV electrons.
fn ionise(e: f64, a: &Air) -> f64 {
    let c: Vec<f64> = P.iter().map(|p| { let l = e.ln(); (p[0] + p[1] * l + p[2] * l * l + p[3] * l * l * l).exp() }).collect();
    let y = 2.0 / e * (a.rho * a.scale / 6e-6).powf(0.7);
    let f = c[0] * y.powf(c[1]) * (-c[2] * y.powf(c[3])).exp() + c[4] * y.powf(c[5]) * (-c[6] * y.powf(c[7])).exp();
    f / (0.035 * a.scale)
}

/// Ionisation by a Maxwellian beam of characteristic energy e0 (keV).
fn beam(e0: f64, a: &Air) -> f64 {
    let (mut sum, mut norm) = (0.0, 0.0);
    for i in 0..80 {
        let e = 0.1 * (300.0f64).powf(i as f64 / 79.0);
        let w = e * e * (-e / e0).exp() * e; // energy flux per d(ln e)
        sum += w * ionise(e, a);
        norm += w;
    }
    sum / norm
}

/// Emission rates: green 557.7, red 630.0, blue-violet N2+ 1NG, pink N2 1PG.
fn lines(e0: f64, h: f64) -> [f64; 4] {
    let a = air(h);
    let q = beam(e0, &a);
    let tot = 0.92 * a.n2 + 1.5 * a.o2 + 0.56 * a.o; // Rees 1989 ionisation shares
    let (fn2, fo, fo2) = (0.92 * a.n2 / tot, 0.56 * a.o / tot, 1.5 * a.o2 / tot);
    // O(1S): energy transfer from N2(A) to O, plus O2+ recombination; lost to O2, O or light.
    let na = 2.8e-11 * a.o / (2.8e-11 * a.o + 4.1e-12 * a.o2 + 0.38);
    let k1s = 1.26 / (1.35 + 4.0e-12 * (-865.0 / a.t).exp() * a.o2 + 2.0e-14 * a.o);
    let green = q * (0.5 * fn2 * na + 0.1 * fo + 0.05 * fo2) * k1s;
    // O(1D): lives 110 s, so collisions kill it low down.
    let loss = 2.0e-11 * (107.8 / a.t).exp() * a.n2 + 2.9e-11 * (67.5 / a.t).exp() * a.o2 + 8.0e-12 * a.o;
    let red = q * (1.0 * fo + 1.2 * fo2 + 0.2) * 0.0071 / (0.0093 + loss);
    [green, red, q * fn2, q * fn2 * 1.5e5 / (1.5e5 + 1e-10 * a.n2)]
}

fn main() {
    let hs: Vec<f64> = (0..400).map(|i| 88.0 + i as f64).collect();
    let name = ["557.7 green", "630.0 red", "N2+ violet", "N2 pink"];
    println!("peak height (km) by beam energy");
    for e0 in [0.3, 1.0, 3.0, 5.0, 10.0, 20.0] {
        let v: Vec<[f64; 4]> = hs.iter().map(|&h| lines(e0, h)).collect();
        let pk = |c: usize| hs[(0..hs.len()).max_by(|&a, &b| v[a][c].total_cmp(&v[b][c])).unwrap()];
        let col = |c: usize| v.iter().map(|x| x[c]).sum::<f64>();
        println!("  {e0:>4} keV  green {:>3}  red {:>3}  violet {:>3}  | column red/green {:.3} violet/green {:.2}", pk(0), pk(1), pk(2), col(1) / col(0), col(2) / col(0));
    }
    println!("fit: brightness(ln h) = exp(-x/wd) - exp(-x/wr), x = ln(h/h0)");
    for (e0, set) in [(1.0, "soft"), (4.0, "typical"), (12.0, "hard")] {
        let v: Vec<[f64; 4]> = hs.iter().map(|&h| lines(e0, h)).collect();
        for c in 0..4 {
            let m = v.iter().map(|x| x[c]).fold(0.0, f64::max);
            let mut best = (f64::MAX, 0.0, 0.0, 0.0);
            for hi in 0..70 { for a in 1..24 { for b in 1..40 {
                let (h0, wr, wd) = (86.0 + 2.0 * hi as f64, 0.008 * a as f64, 0.025 * b as f64);
                if wd <= wr * 1.05 { continue }
                let xp = (wd / wr).ln() / (1.0 / wr - 1.0 / wd);
                let kp = (-xp / wd).exp() - (-xp / wr).exp();
                let err: f64 = hs.iter().zip(&v).map(|(&h, s)| { let x = (h / h0).ln(); let k = if x > 0.0 { ((-x / wd).exp() - (-x / wr).exp()) / kp } else { 0.0 }; (k - s[c] / m).powi(2) / h }).sum();
                if err < best.0 { best = (err, h0, wr, wd) }
            } } }
            println!("  {set:>7} {:<12} h0 {:>5.0}  wr {:.3}  wd {:.3}  rms {:.3}", name[c], best.1, best.2, best.3, (best.0 / hs.iter().map(|h| 1.0 / h).sum::<f64>()).sqrt());
        }
    }
}
