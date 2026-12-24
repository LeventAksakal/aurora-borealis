// usage: node soak.mjs sky.ts <seed> <seconds>: long run through every state; reports bad values and the fastest flicker
import { chromium } from 'playwright-core'
import { compile } from './compile.mjs'
const [file, seed, total] = [process.argv[2], +process.argv[3], +process.argv[4]]
const br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-frame-rate-limit', '--disable-gpu-vsync'] })
try {
  const pg = await br.newPage(); pg.on('pageerror', e => console.log('PAGEERR', e.message)); await pg.setContent('<body></body>'); await pg.addScriptTag({ path: new URL('./player.js', import.meta.url).pathname.slice(1) })
  await pg.evaluate(async p => { window.R = await window.boot(p, 1600, 1000, 1, 'high-performance') }, compile(file))
  // Turns of asking, thinking, tools, writing, then a wait, while the context climbs from 2% to 100%.
  const plan = [[2, 4], [3, 14], [5, 10], [3, 8], [5, 12], [4, 16], [1, 8], [0, 8]]
  let t = 0, turn = 0, worst = 0, over = 0, bad = 0, push = 0, field = 0, step = 0, n = 0, at = ''
  while (t < total) { turn++
    for (const [act, secs] of plan) { if (t >= total) break
      const v = { seed, storm: Math.min(1, 0.02 + t / total), act, agents: act === 5 ? turn % 5 : 0, meteor: turn % 64 }
      const r = await pg.evaluate(([s, v]) => { const f = Math.min(s, 8); const tr = window.R.trace(f * 30, 1 / 30, v, 32, 20); for (let i = 0; i < (s - f) * 30; i++) window.R.step(1 / 30, v); let bad = 0; const o = {}; for (const b of ['clock', 'course', 'breeze', 'stream', 'plume', 'sheets', 'curtain', 'glow']) { o[b] = window.R.peek(b); bad += o[b].bad } return { tr, bad, push: Math.max(...o.plume.max.slice(0, 2).map(Math.abs), ...o.plume.min.slice(0, 2).map(Math.abs)), field: o.stream.max[0] } }, [secs, v])
      t += secs; n++; bad += r.bad; push = Math.max(push, r.push); field = Math.max(field, r.field); over += r.tr.over25; step = Math.max(step, r.tr.maxLumStepPerFrame); if (r.tr.worstSwingsPerSec > worst) { worst = r.tr.worstSwingsPerSec; at = 't' + t + ' act' + act } } }
  console.log(JSON.stringify({ seed, minutes: t / 60, segments: n, bad, worstReversalsPerSec: worst, at, cellsOver2_5: over, maxPushKm: push, maxField: field, maxStep: step }))
} finally { await br.close() }
