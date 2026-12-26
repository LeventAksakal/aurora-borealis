// usage: node shader/build.mjs   writes plugin/hooks/sky.ts from shader/sky.ts, with the real stars from shader/stars.csv.
// The engine takes a shader as one file whose sizes are written out in it.
import { readFileSync, writeFileSync } from 'node:fs'
const at = p => new URL(p, import.meta.url)
// Basis of the camera and the sizes: docs/how-it-works.md, "The camera", "Why these choices" and "Size and cost".
// HAZE is log2(FINE): it keeps the glow as wide on the screen whatever the size. FINE 0.75 and SHEET 1024 looked the
// same at true size, side by side, and cost more.
const camera = { LENS: 0.86, PITCH: 1, TURN: 1.25 }
const sizes = { FINE: 0.65, HAZE: -0.62, SHEET: 896, RUNS: 10 }

// ---- The real sky ----
// Seen from Poker Flat, Alaska, where NASA launches rockets into the aurora: 65.12 N, 147.47 W, and the field dips 77
// degrees there, as in sky.ts. The camera looks south, towards the point where the rays meet, at 5 h 40 min sidereal
// time (a December midnight): Auriga, Taurus and Gemini overhead, Orion low.
const LATITUDE = 65.12
const SIDEREAL = 85 // degrees
const rad = Math.PI / 180
const catalog = readFileSync(at('./stars.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(',')).map(c => ({ ra: +c[1], dec: +c[2], mag: +c[3], bv: +c[4] })).filter(s => Number.isFinite(s.bv))
// Right (west), up, ahead (south).
const local = (ra, dec) => {
  const h = (SIDEREAL - ra) * rad, d = dec * rad, l = LATITUDE * rad
  return [Math.cos(d) * Math.sin(h), Math.sin(l) * Math.sin(d) + Math.cos(l) * Math.cos(d) * Math.cos(h), -(Math.sin(d) * Math.cos(l) - Math.cos(d) * Math.sin(l) * Math.cos(h))]
}
// In half heights of the picture from its middle.
const project = ([x, u, z]) => {
  const p = camera.PITCH, depth = u * Math.sin(p) + z * Math.cos(p)
  return depth > 0.05 ? [x / depth / camera.LENS, (u * Math.cos(p) - z * Math.sin(p)) / depth / camera.LENS] : [9, 9]
}
// Temperature from the B-V color (Ballesteros 2012, doi:10.1209/0295-5075/97/34008), then Planck's law through the
// eye's color curves (Wyman, Sloan and Shirley 2013, JCGT 2(2)) to linear sRGB, brightest channel 1.
const kelvin = bv => 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
const bell = (x, m, a, b) => Math.exp(-0.5 * ((x - m) * (x < m ? a : b)) ** 2)
const rgbOf = T => {
  const sum = [0, 0, 0]
  for (let l = 380; l <= 780; l += 5) {
    const e = l ** -5 / (Math.exp(1.4388e7 / (l * T)) - 1)
    sum[0] += e * (1.056 * bell(l, 599.8, 0.0264, 0.0323) + 0.362 * bell(l, 442, 0.0624, 0.0374) - 0.065 * bell(l, 501.1, 0.049, 0.0382))
    sum[1] += e * (0.821 * bell(l, 568.8, 0.0213, 0.0247) + 0.286 * bell(l, 530.9, 0.0613, 0.0322))
    sum[2] += e * (1.217 * bell(l, 437, 0.0845, 0.0278) + 0.681 * bell(l, 459, 0.0385, 0.0725))
  }
  const [x, y, z] = sum
  const rgb = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z].map(c => Math.max(c, 0))
  // Star colors are pale to the eye and stronger on film: raised to 1.5, by eye.
  return rgb.map(c => (c / Math.max(...rgb)) ** 1.5)
}
// How hot the stars one sees are: eight equal shares of the catalog, coolest first.
const HEATS = 8
const byHeat = catalog.map(s => s.bv).sort((a, b) => b - a)
const hues = Array.from({ length: HEATS }, (_, i) => kelvin(byHeat[Math.floor(((i + 0.5) / HEATS) * byHeat.length)]))
const rankOf = bv => byHeat.findIndex(b => b <= bv) / byHeat.length
const num = (n, d) => String(+n.toFixed(d))
// The brightest in the widest picture, by name of place. More of them cost the app's allowance for what a drawing is told,
// which every change of the session draws on too; from magnitude 3.4 down one star looks like another. 64 is also the longest loop the app allows.
const seen = catalog.map(s => ({ ...s, at: project(local(s.ra, s.dec)) })).filter(s => Math.abs(s.at[0]) < 1.65 && Math.abs(s.at[1]) < 1.02).slice(0, 64)
const pole = local(192.859, 27.128) // the pole of the Milky Way
const real = {
  STARS: '[\n' + seen.map(s => `  [${num(s.at[0], 3)}, ${num(s.at[1], 3)}, ${num(10 ** (-0.4 * s.mag), 3)}, ${num(rankOf(s.bv), 2)}],`).join('\n') + '\n]',
  HEATS: '[\n' + hues.map(T => `  [${rgbOf(T).map(c => num(c, 2)).join(', ')}], // ${Math.round(T)} K`).join('\n') + '\n]',
  POLE: `vec3(${pole.map(c => num(c, 3)).join(', ')})`,
}
console.log(seen.length, 'real stars, down to magnitude', seen.at(-1).mag)
const source = readFileSync(at('./sky.ts'), 'utf8')
// The app reads a 32-bit buffer unblended even where it says 'linear': its steps then show as evenly spaced dark lines.
for (const [made] of source.matchAll(/buffer\(\{[^}]*float: 32[^}]*\}/g)) if (!made.includes("filter: 'nearest'")) throw new Error('32-bit buffers are never blended by the app; say nearest and blend by hand: ' + made)
// At rest the app draws less only while the picture is exactly the same from frame to frame, so what moves goes by now(),
// which can stand still. The app's own time is for the clock that now() reads, and for the rise at the start.
source.split('\n').forEach((line, i) => {
  if (/\btime\b/.test(line.replace(/\/\/.*/, '')) && !/^import |const (lost|moment) = |mix\(DARK, /.test(line)) throw new Error(`shader/sky.ts:${i + 1} uses time, so the sky never stands still; use now(): ${line.trim()}`)
})
// The app glides every value to a new one over a second. A seed that glides sweeps the clocks through hours in that second,
// and the sky races (1.0.0 to 1.2.0, on the way from one session to another): only the first frame may read it.
source.split('\n').forEach((line, i) => {
  if (/\bv\.seed\b/.test(line.replace(/\/\/.*/, '')) && !line.includes('const seed = alive ? own5.w : v.seed')) throw new Error(`shader/sky.ts:${i + 1} reads v.seed, so the sky races when the session changes; use seedOf(): ${line.trim()}`)
})
const fill = { ...camera, ...sizes, ...real }
writeFileSync(at('../plugin/hooks/sky.ts'), '// Written by shader/build.mjs from shader/sky.ts: edit that file, not this one.\n' + source.replace(/\$([A-Z]+)/g, (all, k) => fill[k] ?? all))
