// usage: node bench.mjs sky.ts [width height] [low-power]: milliseconds a frame, at the size the app draws a full 2560 x 1440 window
import { chromium } from 'playwright-core'
import { compile } from './compile.mjs'
const [file, w = 2560, h = 1392, power = 'high-performance'] = process.argv.slice(2)
const br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync', ...(power === 'low-power' ? ['--force_low_power_gpu'] : ['--force_high_performance_gpu'])] })
try {
  const pg = await br.newPage(); await pg.setContent('<body></body>'); await pg.addScriptTag({ path: new URL('./player.js', import.meta.url).pathname.slice(1) })
  console.log(await pg.evaluate(async ([p, w, h, power]) => {
    const R = await window.boot(p, w, h, 1, power), v = { storm: 0.4, act: 0, agents: 0, meteor: 0, seed: 7, tone: 1, glide: 0 }
    const run = n => { const t = performance.now(); for (let i = 0; i < n; i++) R.step(1 / 30, v); R.png(); return performance.now() - t }
    run(60); const a = run(20), b = run(420); const g = document.createElement('canvas').getContext('webgl2', { powerPreference: power }), x = g.getExtension('WEBGL_debug_renderer_info')
    return ((b - a) / 400).toFixed(2) + ' ms  ' + (x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '')
  }, [compile(file), +w, +h, power]))
} finally { await br.close() }
