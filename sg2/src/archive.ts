/* Reads GrannyData00.data at run time, fetched as a static file beside the page (<game>/assets/GrannyData00.data).
   Format (u32 little-endian): 0xDCAC, entry count, then per entry: name\0, offset, size. */

let files = new Map<string, Uint8Array>()

export function openArchive(buf: ArrayBuffer) {
  const dv = new DataView(buf),
    raw = new Uint8Array(buf)
  const count = dv.getUint32(4, true)
  const m = new Map<string, Uint8Array>()
  let p = 8
  for (let i = 0; i < count; i++) {
    let e = p
    while (raw[e] !== 0) e++
    let name = ''
    for (let k = p; k < e; k++) name += String.fromCharCode(raw[k])
    const off = dv.getUint32(e + 1, true),
      size = dv.getUint32(e + 5, true)
    m.set(name.toLowerCase(), raw.subarray(off, off + size))
    p = e + 9
  }
  files = m
}

export const has = (path: string) => files.has(path.toLowerCase())
/** the archive's file names (lower case) */
export const names = () => [...files.keys()]
export function bytes(path: string): Uint8Array {
  const b = files.get(path.toLowerCase())
  if (!b) throw new Error('missing from GrannyData00.data: ' + path)
  return b
}
/* The XML .txt files are stored scrambled: every byte has a repeating 16-byte key added to it (mod 256), counted from the
   start of the file. The .map files are plain. A file is unscrambled when that turns its first byte into '<'. */
const XKEY = [...'b83dop277ipork62'].map(c => c.charCodeAt(0))
function unscramble(b: Uint8Array): Uint8Array {
  if (b.length === 0 || ((b[0] - XKEY[0]) & 255) !== 0x3c) return b
  const out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = (b[i] - XKEY[i & 15]) & 255
  return out
}
/** a file's contents, unscrambled if it is one of the scrambled XML files */
export const contents = (path: string) => unscramble(bytes(path))
/** the game's text files are single-byte (windows-1252) */
export const text = (path: string) => new TextDecoder('windows-1252').decode(contents(path))

/** fetches the archive; `progress` is awaited with the fraction received after each piece (the loading screen counts it) */
export async function loadData(progress: (fraction: number) => Promise<void>) {
  const res = await fetch('GrannyData00.data')
  if (!res.ok || !res.body) throw new Error(`GrannyData00.data: ${res.status} ${res.statusText}`)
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
const ready = new Map<string, Img>()
export function image(r: Recipe): Promise<Img> {
  const key = JSON.stringify(r)
  let p = built.get(key)
  if (!p) {
    p = build(r).then(im => {
      ready.set(key, im)
      return im
    })
    built.set(key, p)
  }
  return p
}
/** an image already built by image(): what the game makes during play takes its pictures at once, as the original does
    (they are loaded beforehand, with the level or the game) */
export function imageNow(r: Recipe): Img {
  const im = ready.get(JSON.stringify(r))
  if (!im) throw new Error('image not loaded beforehand: ' + r.b)
  return im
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
