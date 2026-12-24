// usage: node film.mjs job.json   {file,out,name,cols,tw?,th?,crop?,steps:[{secs,values,wipe?,skip?}]}: moments of one run on one sheet; wipe clears the buffers as the app may
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { compile } from './compile.mjs'
// A strip of moments from one run: job {file, out, name, cols, steps:[{secs, values, wipe}]}
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-frame-rate-limit', '--disable-gpu-vsync'] })
try {
  const pg = await br.newPage(); pg.on('pageerror', e => console.log('PAGEERR', e.message)); pg.on('console', m => console.log(m.text())); await pg.setContent('<body></body>'); await pg.addScriptTag({ path: new URL('./player.js', import.meta.url).pathname.slice(1) })
  await pg.evaluate(async ([p, w, h]) => { window.R = await window.boot(p, w, h, 1, 'high-performance') }, [compile(job.file), job.w ?? 2560, job.h ?? 1392])
  const b = await pg.evaluate(async ([steps, cols, tw, th, crop]) => {
    const c = document.createElement('canvas'); c.width = cols * tw; c.height = Math.ceil(steps.filter(s => !s.skip).length / cols) * th; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'
    let i = -1
    for (const s of steps) { if (s.wipe) window.R.wipe(); for (let f = 0; f < Math.round(s.secs * 30); f++) window.R.step(1 / 30, s.values); if (s.skip) continue; i++; const im = new Image(); im.src = 'data:image/png;base64,' + window.R.png(); await im.decode(); crop ? x.drawImage(im, crop[0], crop[1], crop[2], crop[3], (i % cols) * tw, Math.floor(i / cols) * th, tw, th) : x.drawImage(im, (i % cols) * tw, Math.floor(i / cols) * th, tw, th) }
    return c.toDataURL('image/jpeg', 0.92).split(',')[1]
  }, [job.steps, job.cols, job.tw ?? 533, job.th ?? 333, job.crop])
  writeFileSync(job.out + '/' + job.name + '.jpg', Buffer.from(b, 'base64'))
} finally { await br.close() }
