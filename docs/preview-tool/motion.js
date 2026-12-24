
// Movement figures of a running shader: how far things travel, how fast the sky changes, how much of the change is jitter, how hard the edges are.
window.motion = (R, v, secs, dt, strip) => {
  const { gl, cv } = R, W = cv.width, H = cv.height, q = 4, w = W / q | 0, h = H / q | 0, n = Math.round(secs / dt)
  const buf = new Uint8Array(W * H * 4), keep = [], series = [], bx = 40, by = 25
  const rowY = Math.round(H * (1 - strip.y)), colX = Math.round(W * strip.x)
  const kx = document.createElement('canvas'); kx.width = W; kx.height = n; const cx = kx.getContext('2d'), ix = cx.createImageData(W, n)
  const ky = document.createElement('canvas'); ky.width = n; ky.height = H; const cy = ky.getContext('2d'), iy = cy.createImageData(n, H)
  let prev2 = null, prev1 = null; const speeds = [], edges = []; let lum = 0
  for (let f = 0; f < n; f++) {
    R.step(dt, v); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf)
    ix.data.set(buf.subarray(rowY * W * 4, (rowY + 1) * W * 4), f * W * 4)
    for (let y = 0; y < H; y++) { const s = (y * W + colX) * 4, d = ((H - 1 - y) * n + f) * 4; iy.data[d] = buf[s]; iy.data[d + 1] = buf[s + 1]; iy.data[d + 2] = buf[s + 2]; iy.data[d + 3] = 255 }
    const L = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const o = ((y * q + j) * W + x * q + i) * 4; s += 0.2126 * buf[o] + 0.7152 * buf[o + 1] + 0.0722 * buf[o + 2] } L[y * w + x] = s / (255 * q * q) }
    if (prev2 && f % 4 === 0) for (let y = Math.max(1, h * (strip.low ?? 0) | 0); y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) { const o = y * w + x, gx = (L[o + 1] - L[o - 1]) / 2, gy = (L[o + w] - L[o - w]) / 2, g = Math.hypot(gx, gy); if (g > 0.004) speeds.push(Math.abs(L[o] - prev2[o]) / (2 * dt) / g * q) }
    if (f % 30 === 0) for (let y = Math.max(1, h * (strip.low ?? 0) | 0); y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const o = y * w + x; edges.push(Math.hypot(L[o + 1] - L[o - 1], L[o + w] - L[o - w]) / (2 * q)) }
    prev2 = prev1; prev1 = L
    if (Math.abs((f * dt * 5) - Math.round(f * dt * 5)) < 1e-6) keep.push(L)
    const c = new Float32Array(bx * by), sx = w / bx, sy = h / by
    for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) { let s = 0, m = 0; for (let j = y * sy | 0; j < ((y + 1) * sy | 0); j += 2) for (let i = x * sx | 0; i < ((x + 1) * sx | 0); i += 2) { s += L[j * w + i]; m++ } c[y * bx + x] = s / m; lum += s / m }
    series.push(c)
  }
  const pct = (a, p) => { a.sort((x, y) => x - y); return a[Math.min(a.length - 1, a.length * p | 0)] }
  const corr = lag => { const k = Math.round(lag * 5); let out = 0, c = 0; for (let i = 0; i + k < keep.length; i += 3) { const a = keep[i], b = keep[i + k]; let ma = 0, mb = 0, N = a.length; for (let j = 0; j < N; j += 3) { ma += a[j]; mb += b[j] } const M = Math.ceil(N / 3); ma /= M; mb /= M; let ab = 0, aa = 0, bb = 0; for (let j = 0; j < N; j += 3) { const p = a[j] - ma, r = b[j] - mb; ab += p * r; aa += p * p; bb += r * r } out += ab / Math.sqrt(aa * bb); c++ } return +(out / c).toFixed(3) }
  const win = Math.round(1 / dt); let hp = 0, all = 0
  for (let k = 0; k < bx * by; k++) { let m = 0; for (const c of series) m += c[k]; m /= n; for (let f = win; f < n - win; f++) { let a = 0; for (let j = -win / 2 | 0; j <= win / 2; j++) a += series[f + (j | 0)][k]; a /= (win + 1); const d = series[f][k]; hp += (d - a) * (d - a); all += (d - m) * (d - m) } }
  // Reversals of brightness a second in the worst 40-pixel square, as the app's flash check would count them.
  let worst = 0; for (let k = 0; k < bx * by; k++) { let dir = 0, ext = Math.pow(series[0][k], 2.2), c = 0; for (let f = 1; f < n; f++) { const s = Math.pow(series[f][k], 2.2); if (dir > 0 && s > ext) ext = s; else if (dir < 0 && s < ext) ext = s; else if (Math.abs(s - ext) > Math.max(0.1 * Math.max(s, ext), 0.012)) { dir = s > ext ? 1 : -1; ext = s; c++ } } if (c > worst) worst = c }
  // Share of the window where pale text (#e8eef2) falls under 4.5:1.
  let hard = 0; for (const L of keep) for (let j = 0; j < L.length; j += 7) if ((0.84 + 0.05) / (Math.pow(L[j], 2.2) + 0.05) < 4.5) hard++
  let ch = 0, cn = 0; for (let i = 0; i + 5 < keep.length; i += 2) { const a = keep[i], b = keep[i + 5]; for (let j = 0; j < a.length; j += 3) { ch += Math.abs(a[j] - b[j]); cn++ } }
  cx.putImageData(ix, 0, 0); cy.putImageData(iy, 0, 0)
  return { figs: { swings: +(worst / secs).toFixed(2), hard: +(hard * 7 / (keep.length * w * h)).toFixed(3), lum: +(lum / (n * bx * by)).toFixed(3), changePerSec: +(ch / cn).toFixed(4), speedPxS: [0.5, 0.75, 0.9].map(p => +pct(speeds, p).toFixed(1)), corr: { '1s': corr(1), '2s': corr(2), '4s': corr(4), '8s': corr(8) }, jitter: +Math.sqrt(hp / all).toFixed(3), edge: [0.5, 0.9, 0.99].map(p => +(pct(edges, p) * 1000).toFixed(2)) }, kx: kx.toDataURL('image/png').split(',')[1], ky: ky.toDataURL('image/png').split(',')[1] }
}
