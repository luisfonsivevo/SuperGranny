/* bzip2 decompression: every file in SG4's pack.boo is a bzip2 stream (archive.ts). The game links libbz2.dll; browsers
   have no bzip2 decoder, so this is one, written from the format: "BZh" + block size digit, then blocks (48-bit magic
   0x314159265359, CRC, the BWT origin, the symbol map, Huffman tables and selectors, MTF/RLE2 symbols), the end marker
   0x177245385090 and the stream CRC. Each block is undone in reverse: Huffman, MTF and run lengths, inverse BWT, the
   first run-length coding. Concatenated streams are read one after another. Randomized blocks (bzip2 0.9.0 and older) are
   not supported: libbz2 has not written them since 1999. */

class Bits {
  private p = 0
  private buf = 0
  private n = 0
  private readonly d: Uint8Array
  constructor(d: Uint8Array) {
    this.d = d
  }
  get(count: number): number {
    if (count > 24) return ((this.get(count - 16) << 16) | this.get(16)) >>> 0
    while (this.n < count) {
      if (this.p >= this.d.length) throw new Error('bzip2: unexpected end of data')
      this.buf = ((this.buf << 8) | this.d[this.p++]) >>> 0
      this.n += 8
    }
    this.n -= count
    return (this.buf >>> this.n) & ((1 << count) - 1)
  }
  bit() {
    return this.get(1)
  }
  /** at the end of the input, once any padding bits of the last byte are dropped */
  done() {
    return this.p >= this.d.length && this.n === 0
  }
  /** drops the bits left in the current byte (streams start on a byte) */
  align() {
    this.n -= this.n % 8
  }
}

const CRC = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i << 24
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1
    t[i] = c >>> 0
  }
  return t
})()

type Table = { limit: Int32Array; base: Int32Array; perm: Int32Array; min: number }

function table(lengths: Uint8Array, alpha: number): Table {
  let min = 32,
    max = 0
  for (let i = 0; i < alpha; i++) {
    min = Math.min(min, lengths[i])
    max = Math.max(max, lengths[i])
  }
  const perm = new Int32Array(alpha),
    base = new Int32Array(22),
    limit = new Int32Array(22).fill(-1)
  let pp = 0
  for (let len = min; len <= max; len++) for (let s = 0; s < alpha; s++) if (lengths[s] === len) perm[pp++] = s
  const count = new Int32Array(22)
  for (let i = 0; i < alpha; i++) count[lengths[i]]++
  // canonical codes: limit[len] is the last code of that length, base[len] the perm index of its first code minus it
  let code = 0,
    idx = 0
  for (let len = min; len <= max; len++) {
    base[len] = idx - code
    code += count[len]
    idx += count[len]
    limit[len] = code - 1
    code <<= 1
  }
  return { limit, base, perm, min }
}

function symbol(b: Bits, t: Table): number {
  let len = t.min,
    code = b.get(len)
  while (len < 21) {
    if (code <= t.limit[len]) return t.perm[t.base[len] + code]
    code = (code << 1) | b.bit()
    len++
  }
  throw new Error('bzip2: bad Huffman code')
}

/** one block into `out` (from `at`); returns the new end */
function block(b: Bits, max: number, out: { buf: Uint8Array; len: number }) {
  const crc = b.get(32) >>> 0
  if (b.bit()) throw new Error('bzip2: randomized blocks are not supported')
  const origin = b.get(24)
  // the symbols in use: 16 groups of 16
  const used: number[] = []
  const groups = b.get(16)
  for (let i = 0; i < 16; i++)
    if (groups & (0x8000 >> i)) {
      const bits = b.get(16)
      for (let k = 0; k < 16; k++) if (bits & (0x8000 >> k)) used.push(i * 16 + k)
    }
  if (!used.length) throw new Error('bzip2: empty symbol map')
  const alpha = used.length + 2 // RUNA, RUNB, the bytes after the first, EOB
  const nTables = b.get(3)
  if (nTables < 2 || nTables > 6) throw new Error('bzip2: bad table count')
  const nSel = b.get(15)
  if (!nSel) throw new Error('bzip2: no selectors')
  // selectors, MTF coded in unary
  const mtfSel = [0, 1, 2, 3, 4, 5].slice(0, nTables)
  const sel = new Uint8Array(nSel)
  for (let i = 0; i < nSel; i++) {
    let j = 0
    while (b.bit()) if (++j >= nTables) throw new Error('bzip2: bad selector')
    const v = mtfSel[j]
    mtfSel.splice(j, 1)
    mtfSel.unshift(v)
    sel[i] = v
  }
  const tables: Table[] = []
  for (let t = 0; t < nTables; t++) {
    const lengths = new Uint8Array(alpha)
    let len = b.get(5)
    for (let s = 0; s < alpha; s++) {
      for (;;) {
        if (len < 1 || len > 20) throw new Error('bzip2: bad code length')
        if (!b.bit()) break
        len += b.bit() ? -1 : 1
      }
      lengths[s] = len
    }
    tables.push(table(lengths, alpha))
  }
  // symbols: MTF indices with runs of the front symbol (RUNA/RUNB, bijective base 2)
  const mtf = used.slice()
  const counts = new Int32Array(256)
  const tt = new Uint32Array(max)
  let n = 0,
    group = 0,
    left = 0,
    t = tables[sel[0]]
  let run = 0,
    runBit = 1
  for (;;) {
    if (!left) {
      if (group >= nSel) throw new Error('bzip2: out of selectors')
      t = tables[sel[group++]]
      left = 50
    }
    left--
    const s = symbol(b, t)
    if (s <= 1) {
      run += (s + 1) * runBit
      runBit <<= 1
      if (run > max) throw new Error('bzip2: run too long')
      continue
    }
    if (run) {
      const v = mtf[0]
      if (n + run > max) throw new Error('bzip2: block too long')
      counts[v] += run
      while (run--) tt[n++] = v
      run = 0
      runBit = 1
    }
    if (s === alpha - 1) break
    // MTF index s - 1
    const i = s - 1
    const v = mtf[i]
    mtf.splice(i, 1)
    mtf.unshift(v)
    if (n >= max) throw new Error('bzip2: block too long')
    counts[v]++
    tt[n++] = v
  }
  if (origin >= n) throw new Error('bzip2: bad origin')
  // inverse BWT: each tt entry gets the index of the next (in its high 24 bits)
  let sum = 0
  for (let i = 0; i < 256; i++) {
    const c = counts[i]
    counts[i] = sum
    sum += c
  }
  for (let i = 0; i < n; i++) {
    const v = tt[i] & 0xff
    tt[counts[v]++] |= i << 8
  }
  // undo the first run-length coding (4 equal bytes, then a count of more) while walking the chain
  let pos = tt[origin] >>> 8,
    last = -1,
    same = 0,
    c = 0xffffffff
  const need = (k: number) => {
    if (out.len + k > out.buf.length) {
      const nb = new Uint8Array(Math.max(out.buf.length * 2, out.len + k))
      nb.set(out.buf.subarray(0, out.len))
      out.buf = nb
    }
  }
  for (let i = 0; i < n; i++) {
    const e = tt[pos]
    const v = e & 0xff
    pos = e >>> 8
    if (same === 4) {
      need(v)
      for (let k = 0; k < v; k++) {
        out.buf[out.len++] = last
        c = (c << 8) ^ CRC[((c >>> 24) ^ last) & 0xff]
      }
      same = 0
      last = -1
      continue
    }
    if (v === last) same++
    else {
      same = 1
      last = v
    }
    need(1)
    out.buf[out.len++] = v
    c = (c << 8) ^ CRC[((c >>> 24) ^ v) & 0xff]
  }
  c = ~c >>> 0
  if (c !== crc) throw new Error('bzip2: block CRC mismatch')
  return c
}

/** the bytes of the bzip2 data `d`; `size`, when known, sizes the output buffer */
export function bunzip2(d: Uint8Array, size = 0): Uint8Array {
  const b = new Bits(d)
  const out = { buf: new Uint8Array(size || d.length * 4), len: 0 }
  do {
    if (b.get(8) !== 0x42 || b.get(8) !== 0x5a || b.get(8) !== 0x68) throw new Error('bzip2: not a bzip2 stream')
    const level = b.get(8) - 0x30
    if (level < 1 || level > 9) throw new Error('bzip2: bad block size')
    let combined = 0
    for (;;) {
      const hi = b.get(24),
        lo = b.get(24)
      if (hi === 0x314159 && lo === 0x265359) {
        const c = block(b, level * 100000, out)
        combined = (((combined << 1) | (combined >>> 31)) ^ c) >>> 0
      } else if (hi === 0x177245 && lo === 0x385090) {
        if (b.get(32) >>> 0 !== combined) throw new Error('bzip2: stream CRC mismatch')
        break
      } else throw new Error('bzip2: bad block magic')
    }
    b.align()
  } while (!b.done())
  return out.buf.length === out.len ? out.buf : out.buf.slice(0, out.len)
}
