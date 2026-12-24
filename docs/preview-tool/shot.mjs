
// usage: node shot.mjs job.json   {file,w,h,dpr,gpu,fps,out,shots:[{t,values,name}],bench,peek:[...]}
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { compile } from './compile.mjs'
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const prog = compile(job.file)
const low = job.gpu === 'low'
const br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', low ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--disable-frame-rate-limit', '--disable-gpu-vsync'] })
try {
  const pg = await br.newPage(); pg.on('pageerror', e => console.log('PAGEERR', e.message)); pg.on('console', m => console.log(m.text())); await pg.setContent('<body></body>'); await pg.addScriptTag({ path: new URL('./player.js', import.meta.url).pathname.slice(1) })
  const t0 = Date.now()
  const info = await pg.evaluate(async ([p, w, h, d, pr]) => { window.R = await window.boot(p, w, h, d, pr); return window.R.gpu }, [prog, job.w ?? 1600, job.h ?? 1000, job.dpr ?? 1, low ? 'low-power' : 'high-performance'])
  console.log('gpu', info, 'compile ms', Date.now() - t0)
  const fps = job.fps ?? 30
  for (const s of job.shots ?? []) {
    const b64 = await pg.evaluate(([secs, fps, v]) => { const n = Math.round(secs * fps); for (let i = 0; i < n; i++) window.R.step(1 / fps, v); return window.R.png() }, [s.t, fps, s.values ?? {}])
    writeFileSync(job.out + '/' + s.name + '.png', Buffer.from(b64, 'base64'))
  }
  for (const t of job.trace ?? []) console.log('trace', JSON.stringify(t.values), JSON.stringify(await pg.evaluate(([n, dt, v]) => window.R.trace(n, dt, v, 32, 20), [t.n, 1 / fps, t.values])))
  for (const n of job.peek ?? []) console.log('peek', n, JSON.stringify(await pg.evaluate(n => window.R.peek(n), n)))
  if (job.bench) { console.log('frame ms', (await pg.evaluate(([n, v]) => window.R.bench(n, 1 / 30, v), [job.bench, job.benchValues ?? {}])).toFixed(2)); console.log('pass ms', JSON.stringify(await pg.evaluate(([n, v]) => window.R.benchPass(n, 1 / 30, v), [job.bench, job.benchValues ?? {}]))) }
} finally { await br.close() }
