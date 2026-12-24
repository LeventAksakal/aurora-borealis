// usage: node film-motion.mjs <fps> <folder of 1.jpg..n.jpg> ...: the motion.mjs figures of real footage, for comparison
import { chromium } from 'playwright-core'
import { readFileSync, readdirSync } from 'node:fs'
const fps = +process.argv[2]
const br = await chromium.launch({ channel: 'chrome', headless: true })
try { for (const dir of process.argv.slice(3)) {
  const n = readdirSync(dir).filter(f => f.endsWith('.jpg')).length, pg = await br.newPage()
  await pg.route('http://frames.test/**', r => { const f = r.request().url().split('/').pop(); return f === 'p' ? r.fulfill({ contentType: 'text/html', body: '<body></body>' }) : r.fulfill({ contentType: 'image/jpeg', body: readFileSync(dir + '/' + f) }) })
  await pg.goto('http://frames.test/p'); await pg.addScriptTag({ path: new URL('./motion.js', import.meta.url).pathname.slice(1) })
  const res = await pg.evaluate(async ([n, fps, low]) => {
    const im = []; for (let i = 1; i <= n; i++) im.push(await createImageBitmap(await (await fetch('/' + i + '.jpg')).blob()))
    const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 900; const c = cv.getContext('2d', { willReadFrequently: true }); c.imageSmoothingQuality = 'high'; let k = 0
    const gl = { bindFramebuffer() {}, readPixels(x, y, w, h, f, t, buf) { buf.set(c.getImageData(0, 0, w, h).data) } }
    return window.motion({ cv, gl, step() { c.drawImage(im[Math.min(k++, n - 1)], 0, 0, 1600, 900) } }, {}, Math.floor(n / fps), 1 / fps, { x: 0.5, y: 0.5, low: low }).figs
  }, [n, fps, +(process.env.LOW ?? 0)])
  console.log(dir.split('/').pop(), JSON.stringify(res)); await pg.close()
} } finally { await br.close() }
