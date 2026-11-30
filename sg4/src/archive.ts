/* Reads pack.boo at run time, fetched as a static file beside the page (sg4/assets/pack.boo). The game's reader
   (0x40ac50, its entries 0x40ab40) reads, u32 little-endian: a version (1), the root's entry count, then per entry: the
   name's length and the name, a directory flag (u8), the data's offset in the file, its unpacked size, a method (2 for
   every entry here: a bzip2 stream, read through bzip2_stream's unbzip2 streambuf, 0x409800) and the entry count of a
   directory, whose entries follow it. The packed size is not stored: a stream runs to its bzip2 end, here to the next
   entry's data. Files are unpacked when first asked for (bzip2.ts), not all at load.
   Names are matched without regard to case, as Windows' files are, and with either slash (the game also reads a loose
   "data" folder, 0x402c20, which the port has no use for). */
import { bunzip2 } from './bzip2.ts'
import { PackMethod } from './game/codes.ts'

type Entry = { off: number; size: number; method: PackMethod; end: number; data?: Uint8Array }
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
    e.data = e.method === PackMethod.Bzip2 ? (e.size ? bunzip2(packed, e.size) : new Uint8Array()) : packed.subarray(0, e.size)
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
