import { build } from 'esbuild'
import fs from 'node:fs'

/* the game's data, embedded as base64 after the app script: GRANNY_DATA=/path/to/GrannyData00.data, else GrannyData00.data
   next to this file */
const DATA = process.env.GRANNY_DATA ?? new URL('./GrannyData00.data', import.meta.url).pathname
if (!fs.existsSync(DATA)) throw new Error(`GrannyData00.data not found at ${DATA}: copy it next to build.ts, or set GRANNY_DATA=/path/to/it`)
const raw = fs.readFileSync(DATA)
if (raw.readUInt32LE(0) !== 0xdcac) throw new Error(DATA + ' is not GrannyData00.data')

/* the loading screen has to show while that is unpacked, so its own few files (app.txt <loadscreen>) go in separately as
   data: URLs, with the load count and the version string it prints */
const entries = new Map<string, Buffer>()
for (let i = 0, n = raw.readUInt32LE(4), p = 8; i < n; i++) {
  const e = raw.indexOf(0, p)
  const name = raw.toString('latin1', p, e).toLowerCase()
  const off = raw.readUInt32LE(e + 1), size = raw.readUInt32LE(e + 5)
  entries.set(name, raw.subarray(off, off + size))
  p = e + 9
}
const KEY = Buffer.from('b83dop277ipork62')
const unscramble = (b: Buffer) => Buffer.from(b.map((c, i) => (c - KEY[i & 15]) & 255))
const appTxt = unscramble(entries.get('assets/xml/app.txt')!).toString('latin1')
const ls = /<loadscreen>([\s\S]*?)<\/loadscreen>/.exec(appTxt)![1]
const attr = (tag: string, a: string) => new RegExp(`<${tag}\\b[^>]*\\b${a}="([^"]*)"`).exec(ls)?.[1]
const url = (path?: string) => {
  if (!path) return ''
  const b = entries.get(path.toLowerCase())!
  return `data:image/${path.endsWith('.png') ? 'png' : 'jpeg'};base64,` + b.toString('base64')
}
/* its font (the build string's): the bitmap, alphamap and .fm, made into a web font by the loading screen itself */
const lsFont = /<font>\s*<bitmap\s+bitmap="([^"]+)"\s+alphamap="([^"]+)"\s*\/>\s*<metrics>\s*([^<\s]+)\s*<\/metrics>/.exec(ls)!
const b64 = (path: string) => entries.get(path.toLowerCase())!.toString('base64')
const ver = /<version\s+pre="([^"]*)"\s+post="([^"]*)"/.exec(appTxt)
const LOADSCREEN = {
  loadcount: parseInt(/<loadcount>(\d+)<\/loadcount>/.exec(ls)![1], 10),
  background: url(attr('background', 'bitmap')),
  title: [url(attr('title', 'bitmap')), url(attr('title', 'alphamap'))],
  sandlot: [url(attr('sandlot', 'bitmap')), url(attr('sandlot', 'alphamap'))],
  bar: [url(attr('loading_bar', 'bitmap')), url(attr('loading_bar', 'alphamap'))],
  // build_number (0x435c9x): version/pre, then the number 75 appended, then version/post
  build: (ver?.[1] ?? '') + '75' + (ver?.[2] ?? ''),
  font: { bitmap: lsFont[1].toLowerCase(), png: b64(lsFont[1]), alpha: b64(lsFont[2]), metrics: b64(lsFont[3]) },
}

const result = await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  loader: { '.json': 'json', '.css': 'css' },
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', __LOADSCREEN__: JSON.stringify(LOADSCREEN) },
  outdir: 'out',
})

let js = ''
let css = ''
for (const f of result.outputFiles) {
  if (f.path.endsWith('.js')) js = f.text
  else css = f.text
}

// the app script comes first so the loading screen is up while the browser reads the 32 MB data tag after it
/* the game's icon (prog.exe's RT_GROUP_ICON, all six sizes, extracted to static/favicon.ico) */
const favicon = 'data:image/x-icon;base64,' + fs.readFileSync('static/favicon.ico').toString('base64')
const dataTag = '<script id="granny-data" type="application/octet-stream">' + raw.toString('base64') + '</script>'
const html = `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Super Granny 3</title><link rel="icon" href="${favicon}"><style>${css}</style></head><body><div id="root" style="display:contents"></div><script>${js.replace(/<\/script/g, '<\\/script')}</script>${dataTag}</body></html>`
fs.writeFileSync('sg3.html', html)
console.log('built', (html.length / 1048576).toFixed(1) + ' MB')
