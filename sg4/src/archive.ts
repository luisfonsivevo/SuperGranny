/* Reads pack.boo at run time, fetched as a static file beside the page (sg4/assets/pack.boo). The game's reader
   (0x40ac50, its entries 0x40ab40) reads, u32 little-endian: a version (1), the root's entry count, then per entry: the
   name's length and the name, a directory flag (u8), the data's offset in the file, its unpacked size, a method (2 for
   every entry here: a bzip2 stream, read through bzip2_stream's unbzip2 streambuf, 0x409800) and the entry count of a
   directory, whose entries follow it. The packed size is not stored: a stream runs to its bzip2 end, here to the next
   entry's data. Files are unpacked when first asked for (bzip2.ts), not all at load.
   Names are matched without regard to case, as Windows' files are, and with either slash (the game also reads a loose
   "data" folder, 0x402c20, which the port has no use for). */
import { bunzip2 } from './bzip2.ts'

type Entry = { off: number; size: number; method: number; end: number; data?: Uint8Array }
let raw = new Uint8Array()
let files = new Map<string, Entry>()

export function openArchive(buf: ArrayBuffer) {
  const dv = new DataView(buf)
  raw = new Uint8Array(buf)
  const m = new Map<string, Entry>()
  let p = 8
  const walk = (count: number, dir: string) => {
    for (let i = 0; i < count; i++) {
      const len = dv.getUint32(p, true)
      let name = ''
      for (let k = 0; k < len; k++) name += String.fromCharCode(raw[p + 4 + k])
      p += 4 + len
      const isDir = raw[p] !== 0
      const off = dv.getUint32(p + 1, true),
        size = dv.getUint32(p + 5, true),
        method = dv.getUint32(p + 9, true),
        kids = dv.getUint32(p + 13, true)
      p += 17
      const path = dir ? dir + '/' + name : name
      if (isDir) walk(kids, path)
      else m.set(path.toLowerCase(), { off, size, method, end: 0 })
    }
  }
  walk(dv.getUint32(4, true), '')
  // each packed stream ends where the next entry's data starts (or at the end of the file)
  const starts = [...new Set([...m.values()].map(e => e.off))].sort((a, b) => a - b)
  const next = new Map(starts.map((o, i) => [o, starts[i + 1] ?? raw.length]))
  for (const e of m.values()) e.end = next.get(e.off)!
  files = m
}

/** a name as the archive keys it: lower case, and "\\" as "/" (the game names some files with either, as
    gfx\\fonts\\menu_big.jpg at 0x458b50) */
const nameKey = (path: string) => path.replace(/\\/g, '/').toLowerCase()
export const has = (path: string) => files.has(nameKey(path))
/** the archive's file names (lower case) */
export const names = () => [...files.keys()]
export function bytes(path: string): Uint8Array {
  const e = files.get(nameKey(path))
  if (!e) throw new Error('missing from pack.boo: ' + path)
  if (!e.data) {
    const packed = raw.subarray(e.off, e.end)
    e.data = e.method === 2 ? (e.size ? bunzip2(packed, e.size) : new Uint8Array()) : packed.subarray(0, e.size)
  }
  return e.data
}
export const contents = bytes
/** the game's text files are single-byte (windows-1252) */
export const text = (path: string) => new TextDecoder('windows-1252').decode(bytes(path))

/** fetches the archive; `progress` is awaited with the fraction received after each piece (the loading screen counts it) */
export async function loadData(progress: (fraction: number) => Promise<void>) {
  const res = await fetch('pack.boo')
  if (!res.ok || !res.body) throw new Error(`pack.boo: ${res.status} ${res.statusText}`)
  const total = parseInt(res.headers.get('content-length') ?? '0', 10)
  const reader = res.body.getReader(),
    parts: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.length
    if (total) await progress(got / total)
  }
  const out = new Uint8Array(got)
  for (let o = 0, i = 0; i < parts.length; o += parts[i].length, i++) out.set(parts[i], o)
  await progress(1)
  openArchive(out.buffer)
}

/* ---------- images ---------- */
export type Img = { w: number; h: number; el: HTMLCanvasElement }
/** b: colour image; a: its alpha map (luminance -> alpha, the game's alphamap="..."); crop: a sub-rectangle;
    lum: the image itself is a luminance mask, white with that as alpha (the dig masks) */
export type Recipe = { b: string; a?: string; crop?: [number, number, number, number]; lum?: boolean }

const decoded = new Map<string, Promise<ImageBitmap>>()
function bitmap(path: string) {
  let p = decoded.get(path)
  if (!p) {
    p = createImageBitmap(new Blob([bytes(path) as BlobPart]))
    decoded.set(path, p)
  }
  return p
}
function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

const built = new Map<string, Promise<Img>>()
export function image(r: Recipe): Promise<Img> {
  const key = JSON.stringify(r)
  let p = built.get(key)
  if (!p) {
    p = build(r)
    built.set(key, p)
  }
  return p
}
async function build(r: Recipe): Promise<Img> {
  const col = await bitmap(r.b)
  const [sx, sy, w, h] = r.crop ?? [0, 0, col.width, col.height]
  const c = canvasOf(w, h),
    g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(col, sx, sy, w, h, 0, 0, w, h)
  if (r.a || r.lum) {
    const px = g.getImageData(0, 0, w, h)
    let lum = px
    if (r.a && has(r.a)) {
      const am = await bitmap(r.a)
      const ac = canvasOf(w, h).getContext('2d', { willReadFrequently: true })!
      ac.drawImage(am, sx, sy, w, h, 0, 0, w, h)
      lum = ac.getImageData(0, 0, w, h)
    }
    const d = px.data,
      l = lum.data
    for (let i = 0; i < d.length; i += 4) {
      const a = (l[i] * 299 + l[i + 1] * 587 + l[i + 2] * 114) / 1000 // PIL's convert('L')
      if (r.lum) {
        d[i] = d[i + 1] = d[i + 2] = 255
      }
      d[i + 3] = Math.round(a)
    }
    g.putImageData(px, 0, 0)
  }
  return { w, h, el: c }
}

/** data: URLs for <img> elements (menus) */
const urls = new Map<string, Promise<string>>()
export function imageUrl(r: Recipe): Promise<string> {
  const key = JSON.stringify(r)
  let p = urls.get(key)
  if (!p) {
    p = image(r).then(im => im.el.toDataURL('image/png'))
    urls.set(key, p)
  }
  return p
}
