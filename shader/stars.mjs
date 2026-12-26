// usage: node shader/stars.mjs   fetches NASA's copy of the Bright Star Catalogue and writes shader/stars.csv.
// Source: HEASARC, table bsc5p (Hoffleit and Warren 1991, 5th edition), https://heasarc.gsfc.nasa.gov/w3browse/star-catalog/bsc5p.html
import { writeFileSync } from 'node:fs'
const ask = new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', QUERY: 'SELECT name, ra, dec, vmag, bv_color FROM bsc5p WHERE vmag < 6.5' })
const text = await (await fetch('https://heasarc.gsfc.nasa.gov/xamin/vo/tap/sync?' + ask)).text()
// VOTable BINARY: a counted string, two doubles, two floats.
const raw = Buffer.from(/<STREAM[^>]*>([\s\S]*?)<\/STREAM>/.exec(text)[1].replace(/\s/g, ''), 'base64')
const rows = []
for (let i = 0; i < raw.length; ) {
  const n = raw.readUInt32BE(i)
  const name = raw.toString('latin1', i + 4, i + 4 + n).trim()
  i += 4 + n
  rows.push([name, raw.readDoubleBE(i).toFixed(3), raw.readDoubleBE(i + 8).toFixed(3), raw.readFloatBE(i + 16).toFixed(2), raw.readFloatBE(i + 20).toFixed(2)])
  i += 24
}
rows.sort((a, b) => a[3] - b[3])
writeFileSync(new URL('./stars.csv', import.meta.url), 'name,ra,dec,vmag,bv\n' + rows.map(r => r.join(',')).join('\n') + '\n')
console.log(rows.length, 'stars')
