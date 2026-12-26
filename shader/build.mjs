// usage: node shader/build.mjs   writes plugin/hooks/sky.ts and sky-low.ts (low power) from shader/sky.ts.
// The engine takes a shader as one file whose sizes are written out in it.
import { readFileSync, writeFileSync } from 'node:fs'
const at = p => new URL(p, import.meta.url)
// Basis of the camera and the sizes: docs/how-it-works.md, "The camera", "Why these choices" and "Size and cost".
// HAZE is log2(FINE): it keeps the glow as wide on the screen whatever the size. FINE 0.75 and SHEET 1024 looked the
// same at true size, side by side, and cost more.
// FALLS is how many shooting stars may fly together: each is worked out for every pixel, and a weak card pays 0.1 of its
// sharpness for the second.
const camera = { LENS: 0.86, PITCH: 1, TURN: 1.25 }
const files = {
  sky: { FINE: 0.65, HAZE: -0.62, SHEET: 896, RUNS: 10, FALLS: 2 },
  'sky-low': { FINE: 0.3, HAZE: -1.74, SHEET: 224, RUNS: 3, FALLS: 1 },
}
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
for (const [name, sizes] of Object.entries(files)) {
  const fill = { ...camera, ...sizes }
  writeFileSync(at('../plugin/hooks/' + name + '.ts'), '// Written by shader/build.mjs from shader/sky.ts: edit that file, not this one.\n' + source.replace(/\$([A-Z]+)/g, (all, k) => fill[k] ?? all))
}