// usage: node shader/build.mjs   writes hooks/sky.ts and hooks/sky-low.ts (low power) from shader/sky.ts.
// The engine takes a shader as one file whose sizes are written out in it.
import { readFileSync, writeFileSync } from 'node:fs'
const at = p => new URL(p, import.meta.url)
// Basis of the camera and the sizes: docs/how-it-works.md, "The camera" and "Why these choices".
const camera = { LENS: 0.86, PITCH: 1, TURN: 1.25 }
const files = {
  sky: { FINE: 0.5, SHEET: 1152, SWEEP: 704, RUNS: 10 },
  'sky-low': { FINE: 0.15, SHEET: 272, SWEEP: 192, RUNS: 3 },
}
const source = readFileSync(at('./sky.ts'), 'utf8')
for (const [name, sizes] of Object.entries(files)) {
  const fill = { ...camera, ...sizes }
  writeFileSync(at('../hooks/' + name + '.ts'), '// Written by shader/build.mjs from shader/sky.ts: edit that file, not this one.\n' + source.replace(/\$([A-Z]+)/g, (all, k) => fill[k] ?? all))
}
