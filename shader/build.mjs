// usage: node shader/build.mjs   writes hooks/sky.ts and hooks/sky-low.ts (low power) from shader/sky.ts.
// The engine takes a shader as one file whose sizes are written out in it.
import { readFileSync, writeFileSync } from 'node:fs'
const at = p => new URL(p, import.meta.url)
// Basis of the camera and the sizes: docs/how-it-works.md, "The camera", "Why these choices" and "Size and cost".
// HAZE is log2(FINE): it keeps the glow as wide on the screen whatever the size. FINE 1 and SHEET 1536 looked the
// same at true size and cost 0.6 to 1 ms more, which put the integrated Radeon over the 8.4 ms the app allows.
const camera = { LENS: 0.86, PITCH: 1, TURN: 1.25 }
const files = {
  sky: {"FINE":0.8,"HAZE":-0.32,"SHEET":1344,"RUNS":10},
  'sky-low': {"FINE":0.38,"HAZE":-1.4,"SHEET":256,"RUNS":3},
}
const source = readFileSync(at('./sky.ts'), 'utf8')
// The app reads a 32-bit buffer unblended even where it says 'linear': its steps then show as evenly spaced dark lines.
for (const [made] of source.matchAll(/buffer\(\{[^}]*float: 32[^}]*\}/g)) if (!made.includes("filter: 'nearest'")) throw new Error('32-bit buffers are never blended by the app; say nearest and blend by hand: ' + made)
for (const [name, sizes] of Object.entries(files)) {
  const fill = { ...camera, ...sizes }
  writeFileSync(at('../hooks/' + name + '.ts'), '// Written by shader/build.mjs from shader/sky.ts: edit that file, not this one.\n' + source.replace(/\$([A-Z]+)/g, (all, k) => fill[k] ?? all))
}
