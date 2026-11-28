/* Makes SG3's loading screen font ahead of time: app.txt <loadscreen><font> from assets/sg3/GrannyData00.data, made into
   a web font by the game's own converter (src/sg3/bitmapFonts.ts) and written as WOFF2 to
   assets/sg3/loadscreen/<family>.woff2, with <family>.json holding its cell height and advances (the loading screen
   right-aligns its build string by them). The loading screen shows before the data arrives, so it cannot make this font
   itself. (SG1's loading screen has no text.) Run: npm run loadscreen-font */
import fs from 'node:fs'
import zlib from 'node:zlib'
import { familyOf, makeFont } from '../src/sg3/bitmapFonts.ts'
import { bytes, openArchive, text } from '../src/sg3/archive.ts'

const root = new URL('../', import.meta.url)
const raw = fs.readFileSync(new URL('assets/sg3/GrannyData00.data', root))
openArchive(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
const m =
  /<loadscreen>[\s\S]*?<font>\s*<bitmap\s+bitmap="([^"]+)"\s+alphamap="([^"]+)"\s*\/>\s*<metrics>\s*([^<\s]+)\s*<\/metrics>/.exec(
    text('assets/xml/app.txt'),
  )
if (!m) throw new Error('no <loadscreen><font> in app.txt')
const [, bitmap, alpha, metrics] = m
const font = await makeFont(familyOf(bitmap.toLowerCase()), bytes(bitmap), bytes(alpha), text(metrics))

/* the TrueType file as WOFF2: every table untransformed (glyf and loca with transform version 3, the null transform), the
   table data in one brotli stream */
const TAGS = [
  'cmap',
  'head',
  'hhea',
  'hmtx',
  'maxp',
  'name',
  'OS/2',
  'post',
  'cvt ',
  'fpgm',
  'glyf',
  'loca',
  'prep',
  'CFF ',
  'VORG',
  'EBDT',
  'EBLC',
  'gasp',
  'hdmx',
  'kern',
  'LTSH',
  'PCLT',
  'VDMX',
  'vhea',
  'vmtx',
  'BASE',
  'GDEF',
  'GPOS',
  'GSUB',
  'EBSC',
  'JSTF',
  'MATH',
  'CBDT',
  'CBLC',
  'COLR',
  'CPAL',
]
function woff2(ttf: Buffer): Buffer {
  const n = ttf.readUInt16BE(4)
  const tables = Array.from({ length: n }, (_, i) => {
    const d = 12 + i * 16
    return {
      tag: ttf.toString('latin1', d, d + 4),
      data: ttf.subarray(ttf.readUInt32BE(d + 8), ttf.readUInt32BE(d + 8) + ttf.readUInt32BE(d + 12)),
    }
  })
  const dir: number[] = []
  const base128 = (v: number) => {
    const out: number[] = []
    do {
      out.unshift(v & 0x7f)
      v >>>= 7
    } while (v)
    out.forEach((b, i) => dir.push(i < out.length - 1 ? b | 0x80 : b))
  }
  for (const t of tables) {
    const i = TAGS.indexOf(t.tag),
      xf = t.tag === 'glyf' || t.tag === 'loca' ? 3 << 6 : 0
    if (i < 0) dir.push(63 | xf, ...Buffer.from(t.tag, 'latin1'))
    else dir.push(i | xf)
    base128(t.data.length)
  }
  const stream = Buffer.concat(tables.map(t => t.data))
  const packed = zlib.brotliCompressSync(stream, {
    params: {
      [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_FONT,
      [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: stream.length,
    },
  })
  let length = 48 + dir.length + packed.length
  const pad = (4 - (length & 3)) & 3
  length += pad
  const hdr = Buffer.alloc(48)
  hdr.write('wOF2', 0, 'latin1')
  hdr.writeUInt32BE(0x00010000, 4)
  hdr.writeUInt32BE(length, 8)
  hdr.writeUInt16BE(n, 12)
  hdr.writeUInt32BE(ttf.length, 16)
  hdr.writeUInt32BE(packed.length, 20)
  hdr.writeUInt16BE(1, 24)
  return Buffer.concat([hdr, Buffer.from(dir), packed, Buffer.alloc(pad)])
}

const out = new URL('assets/sg3/loadscreen/', root)
fs.writeFileSync(new URL(font.family + '.woff2', out), woff2(Buffer.from(font.ttf)))
fs.writeFileSync(new URL(font.family + '.json', out), JSON.stringify({ family: font.family, h: font.h, w: font.w }) + '\n')
console.log(`${font.family}.woff2 and ${font.family}.json written`)
