// usage: node motion.mjs job.json   {out, sheet?, runs:[{name,file,warm,secs,values,save?}]}: movement, softness, jitter and contrast figures
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { compile } from './compile.mjs'
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-frame-rate-limit', '--disable-gpu-vsync'] })
try {
  const shots = []
  for (const r of job.runs) {
    const pg = await br.newPage(); pg.on('pageerror', e => console.log('PAGEERR', e.message)); await pg.setContent('<body></body>')
    for (const f of ['player.js', 'motion.js']) await pg.addScriptTag({ path: new URL('./' + f, import.meta.url).pathname.slice(1) })
    await pg.evaluate(async ([p, w, h]) => { window.R = await window.boot(p, w, h, 1, 'high-performance') }, [compile(r.file), 1600, 1000])
    const res = await pg.evaluate(([r]) => { const dt = 1 / (r.fps ?? 30); for (let i = 0; i < r.warm / dt; i++) window.R.step(dt, r.values ?? {}); return window.motion(window.R, r.values ?? {}, r.secs, dt, r.strip ?? { x: 0.5, y: 0.6 }) }, [r])
    console.log(r.name, JSON.stringify(res.figs))
    if (r.save) { writeFileSync(job.out + '/' + r.name + '-x.png', Buffer.from(res.kx, 'base64')); writeFileSync(job.out + '/' + r.name + '-y.png', Buffer.from(res.ky, 'base64')); writeFileSync(job.out + '/' + r.name + '.png', Buffer.from(await pg.evaluate(() => window.R.png()), 'base64')) }
    if (job.sheet) shots.push(await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 500; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; const im = new Image(); im.src = 'data:image/png;base64,' + window.R.png(); return im.decode().then(() => { x.drawImage(im, 0, 0, 800, 500); return c.toDataURL('image/jpeg', 0.92) }) }))
    await pg.close()
  }
  if (job.sheet) {
    const pg = await br.newPage(); await pg.setContent('<body></body>')
    const b = await pg.evaluate(async list => { const c = document.createElement('canvas'); c.width = 1600; c.height = 500 * Math.ceil(list.length / 2); const x = c.getContext('2d'); for (let i = 0; i < list.length; i++) { const im = new Image(); im.src = list[i]; await im.decode(); x.drawImage(im, (i % 2) * 800, (i >> 1) * 500) } return c.toDataURL('image/jpeg', 0.92).split(',')[1] }, shots)
    writeFileSync(job.out + '/' + job.sheet + '.jpg', Buffer.from(b, 'base64'))
  }
} finally { await br.close() }
