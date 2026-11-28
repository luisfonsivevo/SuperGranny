/* Reads GrannyData00.data at run time. The build (build.ts) embeds it in the page as base64 in
   <script id="granny-data" type="application/octet-stream">, placed before the app's script.
   Format (u32 little-endian): 0xDCAC, entry count, then per entry: name\0, offset, size. */

let files = new Map<string, Uint8Array>()

export function openArchive(buf: ArrayBuffer) {
  const dv = new DataView(buf), raw = new Uint8Array(buf)
  const count = dv.getUint32(4, true)
  const m = new Map<string, Uint8Array>()
  let p = 8
  for (let i = 0; i < count; i++) {
    let e = p
    while (raw[e] !== 0) e++
    let name = ''
    for (let k = p; k < e; k++) name += String.fromCharCode(raw[k])
    const off = dv.getUint32(e + 1, true), size = dv.getUint32(e + 5, true)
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
/** the game's text files are single-byte (windows-1252) */
export const text = (path: string) => new TextDecoder('windows-1252').decode(unscramble(bytes(path)))

/** the embedded archive, decoded in `chunks` pieces with `step` awaited after each (the loading screen counts them) */
export async function loadEmbedded(chunks: number, step: () => Promise<void>) {
  const tag = document.getElementById('granny-data')!
  const t = tag.textContent!
  tag.textContent = ''   // only the decoded bytes are kept
  let len = t.length
  while (len > 0 && t.charCodeAt(len - 1) <= 32) len--
  const pad = t.charCodeAt(len - 1) === 61 ? (t.charCodeAt(len - 2) === 61 ? 2 : 1) : 0
  const out = new Uint8Array((len >> 2) * 3 - pad)
  const per = Math.max(4, Math.ceil(len / chunks / 4) * 4)
  for (let i = 0, o = 0; i < len; i += per) {
    o = decodeInto(t, i, Math.min(len, i + per), out, o)
    await step()
  }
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
  if (!p) { p = createImageBitmap(new Blob([bytes(path) as BlobPart])); decoded.set(path, p) }
  return p
}
function canvasOf(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }

const built = new Map<string, Promise<Img>>()
export function image(r: Recipe): Promise<Img> {
  const key = JSON.stringify(r)
  let p = built.get(key)
  if (!p) { p = build(r); built.set(key, p) }
  return p
}
async function build(r: Recipe): Promise<Img> {
  const col = await bitmap(r.b)
  const [sx, sy, w, h] = r.crop ?? [0, 0, col.width, col.height]
  const c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true })!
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
    const d = px.data, l = lum.data
    for (let i = 0; i < d.length; i += 4) {
      const a = (l[i] * 299 + l[i + 1] * 587 + l[i + 2] * 114) / 1000   // PIL's convert('L')
      if (r.lum) { d[i] = d[i + 1] = d[i + 2] = 255 }
      d[i + 3] = Math.round(a)
    }
    g.putImageData(px, 0, 0)
  }
  return { w, h, el: c }
}

/* No fetch() and no blob: URLs anywhere: sandboxed previewers can block both, while data: URLs load. */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const REV = new Uint8Array(256); for (let i = 0; i < 64; i++) REV[B64.charCodeAt(i)] = i
/** base64 chars [i, end) (a multiple of 4, '=' padding only at the very end) into out at o; returns the new o */
function decodeInto(s: string, i: number, end: number, out: Uint8Array, o: number): number {
  for (; i + 3 < end; i += 4) {
    const third = s.charCodeAt(i + 2), fourth = s.charCodeAt(i + 3)
    const v = (REV[s.charCodeAt(i)] << 18) | (REV[s.charCodeAt(i + 1)] << 12) | (REV[third] << 6) | REV[fourth]
    out[o++] = v >> 16
    if (third !== 61) out[o++] = (v >> 8) & 255
    if (fourth !== 61) out[o++] = v & 255
  }
  return o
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
