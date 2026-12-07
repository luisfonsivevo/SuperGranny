/* The game's bitmap fonts, turned into web fonts while the game loads, from the bitmaps in GrannyData00.data.

   A font in the data is a node with <bitmap bitmap=".png" alphamap="-alpha.png"/> and a .fm file (<metrics metrics=""> or a
   <metrics> child). The .fm gives a grid of tilesx x tilesy cells over the bitmap and, per <l c="" w=""/>, the advance of cell c.
   Font::Load (0x47f930) keeps the advances as ftol(w) in a table of 96 that starts zeroed, so a cell the .fm does not list
   advances by 0. Font::Draw (0x47fb50 / 0x47fdc0) maps a char ch (signed) to cell ch - 32, chars below 32 (and so every byte
   from 0x80 up) to cell 0, and draws the whole cell, cellW x cellH from the cell's corner, at pen - (cellW - advance) / 2 (C
   division) and the line's top; then the pen moves on by the advance.

   Each font becomes an OpenType font with one colour glyph per cell (COLR/CPAL version 0): a layer per colour, its outline the
   cell's pixels of that colour (bitmap colour, alphamap luminance as alpha) traced as squares. One font unit is 1/16 px and the
   em is the cell height, ascent the whole em, so at font-size = cell height the glyphs are pixel for pixel the bitmap's cells,
   placed and advanced the way Font::Draw does. The text itself stays HTML; these only give it the game's glyphs. A font is made
   as a plain TrueType file in memory and handed to the browser as a FontFace (the PNGs decoded by the browser, read back from a canvas). */

/** a font made of a bitmap: its family name (the bitmap's file name), cell height, advances and the TrueType file */
export type BitmapFont = { family: string; h: number; w: number[]; ttf: ArrayBuffer }

/** units per pixel */
const U = 16

enum GlyphFlag {
  OnCurve = 0x01,
  XShort = 0x02,
  YShort = 0x04,
  /** a short x is positive; a long one repeats the last */
  XSame = 0x10,
  /** a short y is positive; a long one repeats the last */
  YSame = 0x20,
}
/* ---- PNG to RGB, decoded by the browser as stored (no colour conversion: createImageBitmap's colorSpaceConversion "none"
   ignores the files' gAMA / cHRM / iCCP) ---- */
async function decodePng(b: Uint8Array): Promise<{ w: number; h: number; rgb: Uint8Array }> {
  const bm = await createImageBitmap(new Blob([b as BlobPart], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  const { width: w, height: h } = bm
  const g = new OffscreenCanvas(w, h).getContext('2d')!
  g.drawImage(bm, 0, 0)
  bm.close()
  const d = g.getImageData(0, 0, w, h).data
  const rgb = new Uint8Array(w * h * 3)
  for (let i = 0; i < w * h; i++) rgb.set(d.subarray(i * 4, i * 4 + 3), i * 3)
  return { w, h, rgb }
}

/* ---- outlines: a set of pixels as closed contours of their outer edges (filled side on the right, y up) ---- */
type Pt = [number, number]
function trace(on: (x: number, y: number) => boolean, cw: number, ch: number): Pt[][] {
  // directed edges around every pixel, filled side on the right in y-down coordinates; shared edges cancel out
  const out = new Map<number, number[]>() // start vertex -> end vertices
  const key = (x: number, y: number) => y * (cw + 1) + x
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0)
    let l = out.get(k)
    if (!l) out.set(k, (l = []))
    l.push(key(x1, y1))
  }
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      if (!on(x, y)) continue
      if (y === 0 || !on(x, y - 1)) add(x, y, x + 1, y)
      if (x === cw - 1 || !on(x + 1, y)) add(x + 1, y, x + 1, y + 1)
      if (y === ch - 1 || !on(x, y + 1)) add(x + 1, y + 1, x, y + 1)
      if (x === 0 || !on(x - 1, y)) add(x, y + 1, x, y)
    }
  const loops: Pt[][] = []
  for (const [start, l] of out) {
    while (l.length) {
      const pts: number[] = [start]
      let at = l.pop()!
      while (at !== start) {
        pts.push(at)
        at = out.get(at)!.pop()!
      }
      // corners only
      const n = pts.length,
        xy = pts.map(k => [k % (cw + 1), Math.trunc(k / (cw + 1))] as Pt)
      const c = xy.filter((q, i) => {
        const a = xy[(i + n - 1) % n],
          b = xy[(i + 1) % n]
        return (q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0]) !== 0
      })
      loops.push(c)
    }
  }
  return loops
}

/* ---- the sfnt tables ---- */
class W {
  private b: number[] = []
  u8(v: number) {
    this.b.push(v & 255)
    return this
  }
  u16(v: number) {
    return this.u8(v >> 8).u8(v)
  }
  i16(v: number) {
    return this.u16(v & 0xffff)
  }
  u32(v: number) {
    return this.u16(v >>> 16).u16(v & 0xffff)
  }
  bytes(a: ArrayLike<number>) {
    for (let i = 0; i < a.length; i++) this.b.push(a[i])
    return this
  }
  get length() {
    return this.b.length
  }
  buf() {
    return Uint8Array.from(this.b)
  }
}

type Glyph = { contours: Pt[][]; adv: number } // points in font units

function glyf(g: Glyph): { data: Uint8Array; xMin: number; yMin: number; xMax: number; yMax: number; points: number } {
  const pts = g.contours.flat()
  if (!pts.length) return { data: new Uint8Array(0), xMin: 0, yMin: 0, xMax: 0, yMax: 0, points: 0 }
  const xs = pts.map(p => p[0]),
    ys = pts.map(p => p[1])
  const box = { xMin: Math.min(...xs), yMin: Math.min(...ys), xMax: Math.max(...xs), yMax: Math.max(...ys) }
  const w = new W().i16(g.contours.length).i16(box.xMin).i16(box.yMin).i16(box.xMax).i16(box.yMax)
  let end = -1
  for (const c of g.contours) w.u16((end += c.length))
  w.u16(0) // no instructions
  const flags: number[] = [],
    dx = new W(),
    dy = new W()
  let px = 0,
    py = 0
  for (const [x, y] of pts) {
    let f: number = GlyphFlag.OnCurve
    const ax = x - px,
      ay = y - py
    if (ax === 0) f |= GlyphFlag.XSame
    else if (Math.abs(ax) < 256) {
      f |= GlyphFlag.XShort | (ax > 0 ? GlyphFlag.XSame : 0)
      dx.u8(Math.abs(ax))
    } else dx.i16(ax)
    if (ay === 0) f |= GlyphFlag.YSame
    else if (Math.abs(ay) < 256) {
      f |= GlyphFlag.YShort | (ay > 0 ? GlyphFlag.YSame : 0)
      dy.u8(Math.abs(ay))
    } else dy.i16(ay)
    flags.push(f)
    px = x
    py = y
  }
  w.bytes(flags).bytes(dx.buf()).bytes(dy.buf())
  while (w.length & 3) w.u8(0)
  return { data: w.buf(), ...box, points: pts.length }
}

/** cmap format 4 from (code, glyph) pairs sorted by code */
function cmap(map: [number, number][]): Uint8Array {
  type Seg = { start: number; end: number; ids: number[] }
  const segs: Seg[] = []
  for (const [c, g] of map) {
    const s = segs[segs.length - 1]
    if (s && s.end === c - 1) {
      s.end = c
      s.ids.push(g)
    } else segs.push({ start: c, end: c, ids: [g] })
  }
  segs.push({ start: 0xffff, end: 0xffff, ids: [0] })
  const n = segs.length
  const delta = (s: Seg) => (s.ids.every((g, i) => g - i === s.ids[0]) ? s.ids[0] - s.start : null)
  const arr: number[] = [],
    ro: number[] = []
  segs.forEach((s, i) => {
    if (s.start === 0xffff) {
      ro.push(0)
      return
    }
    if (delta(s) !== null) {
      ro.push(0)
      return
    }
    ro.push((n - i + arr.length) * 2)
    arr.push(...s.ids)
  })
  const sub = new W()
  const len = 16 + n * 8 + arr.length * 2
  let es = 0
  while (2 << es <= n) es++
  sub
    .u16(4)
    .u16(len)
    .u16(0)
    .u16(n * 2)
    .u16((1 << es) * 2)
    .u16(es)
    .u16(n * 2 - (1 << es) * 2)
  for (const s of segs) sub.u16(s.end)
  sub.u16(0)
  for (const s of segs) sub.u16(s.start)
  segs.forEach((s, i) => sub.i16(s.start === 0xffff ? 1 : ro[i] ? 0 : delta(s)!))
  for (const r of ro) sub.u16(r)
  for (const g of arr) sub.u16(g)
  return new W().u16(0).u16(1).u16(3).u16(1).u32(12).bytes(sub.buf()).buf()
}

/** a string as UTF-16 big-endian */
const utf16be = (s: string) => {
  const w = new W()
  for (let i = 0; i < s.length; i++) w.u16(s.charCodeAt(i))
  return w.buf()
}
const latin1 = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function name(family: string): Uint8Array {
  const recs: [number, string][] = [
    [1, family],
    [2, 'Regular'],
    [3, family],
    [4, family],
    [6, family.replace(/[^\x21-\x7e]|[[\](){}<>/%]/g, '')],
  ]
  const strs = recs.map(([, s]) => utf16be(s))
  const w = new W()
    .u16(0)
    .u16(recs.length)
    .u16(6 + recs.length * 12)
  let off = 0
  recs.forEach(([id], i) => {
    w.u16(3).u16(1).u16(0x409).u16(id).u16(strs[i].length).u16(off)
    off += strs[i].length
  })
  for (const s of strs) w.bytes(s)
  return w.buf()
}

function checksum(b: Uint8Array) {
  let s = 0
  for (let i = 0; i < b.length; i += 4)
    s = (s + ((b[i] << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>> 0
  return s
}

/* windows-1252's characters above 0x7f that are not U+0080..U+00FF */
const CP1252 = [
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c,
  0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]

/** the tables as a TrueType file (sorted directory, 4-byte aligned tables, checksums and head.checkSumAdjustment) */
function sfnt(tables: Map<string, Uint8Array>): ArrayBuffer {
  const tags = [...tables.keys()].sort()
  let es = 0
  while (2 << es <= tags.length) es++
  const dir = new W()
    .u32(0x00010000)
    .u16(tags.length)
    .u16((1 << es) * 16)
    .u16(es)
    .u16(tags.length * 16 - (1 << es) * 16)
  const head = tables.get('head')!
  head.fill(0, 8, 12)
  let off = 12 + tags.length * 16,
    sum = 0
  const body: Uint8Array[] = []
  for (const t of tags) {
    const b = tables.get(t)!,
      cs = checksum(b),
      padded = new Uint8Array((b.length + 3) & ~3)
    padded.set(b)
    dir.bytes(latin1(t)).u32(cs).u32(off).u32(b.length)
    body.push(padded)
    sum = (sum + cs) >>> 0
    off += padded.length
  }
  const d = dir.buf()
  const adj = (0xb1b0afba - ((sum + checksum(d)) >>> 0)) >>> 0
  const file = concat([d, ...body])
  const at = 12 + tags.length * 16 + body.slice(0, tags.indexOf('head')).reduce((a, b) => a + b.length, 0) + 8
  file[at] = adj >>> 24
  file[at + 1] = adj >>> 16
  file[at + 2] = adj >>> 8
  file[at + 3] = adj
  return file.buffer
}

/** one font: the bitmap's cells as colour glyphs */
export async function makeFont(family: string, bmp: Uint8Array, alpha: Uint8Array, fm: string): Promise<BitmapFont> {
  const [img, am] = await Promise.all([decodePng(bmp), decodePng(alpha)])
  if (am.w !== img.w || am.h !== img.h) throw new Error(family + ': alphamap size differs')
  const tx = parseInt(/<tilesx>(\d+)/.exec(fm)![1], 10),
    ty = parseInt(/<tilesy>(\d+)/.exec(fm)![1], 10)
  const cw = Math.trunc(img.w / tx),
    ch = Math.trunc(img.h / ty)
  const adv = new Array<number>(96).fill(0)
  for (const m of fm.matchAll(/<l\s+c="(\d+)"\s+w="([^"]+)"/g)) adv[+m[1]] = Math.trunc(parseFloat(m[2]))
  const cells: Cell[] = []
  for (let c = 0; c < 96; c++) {
    const ox = (c % tx) * cw,
      oy = Math.trunc(c / tx) * ch
    // the cell's pixels as RGBA (alpha: the alphamap's luminance, as the archive's images take it); 0 where it is clear
    const px = new Uint32Array(cw * ch)
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        const i = (oy + y) * img.w + ox + x,
          a = Math.round((am.rgb[i * 3] * 299 + am.rgb[i * 3 + 1] * 587 + am.rgb[i * 3 + 2] * 114) / 1000)
        px[y * cw + x] = a === 0 ? 0 : ((img.rgb[i * 3] << 24) | (img.rgb[i * 3 + 1] << 16) | (img.rgb[i * 3 + 2] << 8) | a) >>> 0
      }
    cells.push({ px, w: cw, adv: adv[c], shift: Math.trunc((cw - adv[c]) / 2) })
  }
  // chars: 32..127 to their cells; everything else (control chars, the bytes above 0x7f) to cell 0
  const map = new Map<number, number>()
  for (let c = 0; c < 0x100; c++) map.set(c, c < 32 || c > 127 ? 0 : c - 32)
  for (const c of CP1252) map.set(c, 0)
  return { family, h: ch, w: adv, ttf: colorFont(family, ch, cells, map) }
}

/** a glyph's bitmap: its pixels (RGBA, 0 where clear), its width, the pen's advance and how far left of the pen it starts */
export type Cell = { px: Uint32Array; w: number; adv: number; shift: number }

/** Bitmaps of height `ch` as a colour font: cell i is glyph 1 + i (glyph 0, .notdef, a copy of cell 0); `map` takes each
    char code to its cell. One unit is 1/16 px, the em the height. */
export function colorFont(family: string, ch: number, cells: Cell[], map: Map<number, number>): ArrayBuffer {
  const upem = ch * U

  // colours: the palette, BGRA
  const palette: number[] = [],
    palIdx = new Map<number, number>()
  const colour = (rgba: number) => {
    let i = palIdx.get(rgba)
    if (i === undefined) {
      palIdx.set(rgba, (i = palette.length))
      palette.push(rgba)
    }
    return i
  }
  const glyphs: Glyph[] = []
  const base: { layers: [number, number][] }[] = [] // per cell: (layer glyph, palette index)
  const plain: Glyph[] = []
  for (const cell of cells) {
    const { px, w: cw, adv, shift } = cell
    const units = (loops: Pt[][]) => loops.map(l => l.map(([x, y]) => [(x - shift) * U, (ch - y) * U] as Pt).reverse())
    // opaque colours, most pixels first: each one's layer also covers the opaque pixels of the layers drawn after it (which
    // paint over it), so no edge between two opaque colours is anti-aliased against what is behind the text
    const count = new Map<number, number>()
    for (const v of px) if (v) count.set(v, (count.get(v) ?? 0) + 1)
    const opaque = [...count.keys()].filter(v => (v & 255) === 255).sort((a, b) => count.get(b)! - count.get(a)! || a - b)
    const clear = [...count.keys()].filter(v => (v & 255) !== 255).sort((a, b) => a - b)
    const rank = new Map(opaque.map((v, k) => [v, k]))
    const order = Int32Array.from(px, v => rank.get(v) ?? -1)
    const layers: [number, number][] = []
    opaque.forEach((v, k) => {
      glyphs.push({ contours: units(trace((x, y) => order[y * cw + x] >= k, cw, ch)), adv })
      layers.push([glyphs.length - 1, colour(v)])
    })
    for (const v of clear) {
      glyphs.push({ contours: units(trace((x, y) => px[y * cw + x] === v, cw, ch)), adv })
      layers.push([glyphs.length - 1, colour(v)])
    }
    base.push({ layers })
    // the plain glyph (for a renderer without colour fonts): the pixels at least half covered
    plain.push({ contours: units(trace((x, y) => (px[y * cw + x] & 255) >= 128, cw, ch)), adv })
  }
  // glyph 0 (.notdef) is cell 0; cells are glyphs 1..n, then the layers
  const all: Glyph[] = [plain[0], ...plain, ...glyphs]
  const layerGid = (g: number) => 1 + cells.length + g
  const tables = fontTables(family, upem, all, cells.length, map)
  // COLR v0
  const colr = new W(),
    baseRecs = base.map((b, c) => ({ gid: 1 + c, layers: b.layers })).filter(b => b.layers.length)
  const nLayers = baseRecs.reduce((a, b) => a + b.layers.length, 0)
  colr
    .u16(0)
    .u16(baseRecs.length)
    .u32(14)
    .u32(14 + baseRecs.length * 6)
    .u16(nLayers)
  let first = 0
  for (const b of baseRecs) {
    colr.u16(b.gid).u16(first).u16(b.layers.length)
    first += b.layers.length
  }
  for (const b of baseRecs) for (const [g, p] of b.layers) colr.u16(layerGid(g)).u16(p)
  tables.set('COLR', colr.buf())
  const cpal = new W().u16(0).u16(palette.length).u16(1).u16(palette.length).u32(14).u16(0)
  for (const v of palette)
    cpal
      .u8(v >>> 8)
      .u8(v >>> 16)
      .u8(v >>> 24)
      .u8(v) // B G R A
  tables.set('CPAL', cpal.buf())
  return sfnt(tables)
}

/** Bitmaps of height `ch` as a font of bitmap glyphs (an sbix table, one strike at `ch` pixels an em), for bitmaps of
    so many colours that colour layers would not do (a JPEG's): cell i is glyph 1 + i, its picture `pngs[i]` (a PNG of
    the cell, none for an empty one) with its bottom left at the pen on the baseline, the em's bottom. Its outline (for a
    renderer without bitmap glyphs) is the pixels at least half covered, with a point at each of the cell's corners so
    its box is the cell's. `map` takes each char code to its cell. */
export function stripFont(family: string, ch: number, cells: Cell[], pngs: (Uint8Array | null)[], map: Map<number, number>) {
  const upem = ch * U
  const plain: Glyph[] = cells.map(({ px, w: cw, adv, shift }) => {
    const contours = trace((x, y) => (px[y * cw + x] & 255) >= 128, cw, ch).map(l =>
      l.map(([x, y]) => [(x - shift) * U, (ch - y) * U] as Pt).reverse(),
    )
    if (cw) contours.push([[-shift * U, 0]], [[(cw - shift) * U, upem]])
    return { contours, adv }
  })
  const all: Glyph[] = [plain[0], ...plain]
  const tables = fontTables(family, upem, all, cells.length, map)
  // sbix: version 1, flags (bit 0 set), one strike at offset 12: ppem, ppi, the glyphs' data offsets, the data (origin
  // offsets x and y, 'png ', the PNG)
  const data: Uint8Array[] = []
  const offs: number[] = []
  let o = 4 + (all.length + 1) * 4
  all.forEach((_, g) => {
    offs.push(o)
    const png = g === 0 ? null : pngs[g - 1]
    if (!png) return
    const d = new W()
      .i16(-cells[g - 1].shift)
      .i16(0)
      .bytes(latin1('png '))
      .bytes(png)
      .buf()
    data.push(d)
    o += d.length
  })
  offs.push(o)
  const sbix = new W().u16(1).u16(1).u32(1).u32(12).u16(ch).u16(72)
  for (const v of offs) sbix.u32(v)
  tables.set('sbix', concat([sbix.buf(), ...data]))
  return sfnt(tables)
}

/** the tables every font made here has: the glyphs `all` (glyph 0 .notdef, glyph 1 + i cell i of the `n` cells, then
    any others), their metrics, the names, and `map`'s char codes to their cells' glyphs */
function fontTables(family: string, upem: number, all: Glyph[], n: number, map: Map<number, number>) {
  const enc = all.map(glyf)

  const tables = new Map<string, Uint8Array>()
  const locaW = new W(),
    glyfParts: Uint8Array[] = []
  let o = 0
  for (const e of enc) {
    locaW.u32(o)
    glyfParts.push(e.data)
    o += e.data.length
  }
  locaW.u32(o)
  tables.set('glyf', concat(glyfParts))
  tables.set('loca', locaW.buf())
  const drawn = enc.filter(e => e.points)
  const xMin = Math.min(0, ...drawn.map(e => e.xMin)),
    yMin = Math.min(0, ...drawn.map(e => e.yMin))
  const xMax = Math.max(0, ...drawn.map(e => e.xMax)),
    yMax = Math.max(0, ...drawn.map(e => e.yMax))
  tables.set(
    'head',
    new W()
      .u32(0x00010000)
      .u32(0x00010000)
      .u32(0)
      .u32(0x5f0f3cf5)
      .u16(1)
      .u16(upem)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(0)
      .i16(xMin)
      .i16(yMin)
      .i16(xMax)
      .i16(yMax)
      .u16(0)
      .u16(8)
      .i16(2)
      .i16(1)
      .i16(0)
      .buf(),
  )
  const advs = all.map(g => g.adv * U)
  tables.set(
    'hhea',
    new W()
      .u32(0x00010000)
      .i16(upem)
      .i16(0)
      .i16(0)
      .u16(Math.max(...advs))
      .i16(Math.min(0, ...enc.map((e, i) => (all[i].contours.length ? e.xMin : 0))))
      .i16(Math.min(0, ...enc.map((e, i) => (all[i].contours.length ? advs[i] - e.xMax : 0))))
      .i16(xMax)
      .i16(1)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .u16(all.length)
      .buf(),
  )
  const hm = new W()
  all.forEach((_, i) => hm.u16(advs[i]).i16(enc[i].points ? enc[i].xMin : 0))
  tables.set('hmtx', hm.buf())
  tables.set(
    'maxp',
    new W()
      .u32(0x00010000)
      .u16(all.length)
      .u16(Math.max(...enc.map(e => e.points)))
      .u16(Math.max(...all.map(g => g.contours.length)))
      .u16(0)
      .u16(0)
      .u16(2)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .buf(),
  )
  const avg = Math.round(advs.slice(1, 1 + n).reduce((a, b) => a + b, 0) / n)
  tables.set(
    'OS/2',
    new W()
      .u16(4)
      .i16(avg)
      .u16(400)
      .u16(5)
      .u16(0)
      .i16(upem >> 1)
      .i16(upem >> 1)
      .i16(0)
      .i16(0)
      .i16(upem >> 1)
      .i16(upem >> 1)
      .i16(0)
      .i16(upem >> 1)
      .i16(U)
      .i16(upem >> 1)
      .i16(0)
      .bytes(new Array(10).fill(0))
      .u32(3)
      .u32(0)
      .u32(0)
      .u32(0)
      .bytes(latin1('NONE'))
      .u16(0x40 | 0x80)
      .u16(0)
      .u16(0xffff)
      .i16(upem)
      .i16(0)
      .i16(0)
      .u16(Math.max(upem, yMax))
      .u16(Math.max(0, -yMin))
      .u32(1)
      .u32(0)
      .i16(upem >> 1)
      .i16(upem)
      .u16(0)
      .u16(32)
      .u16(0)
      .buf(),
  )
  tables.set('post', new W().u32(0x00030000).u32(0).i16(0).i16(U).u32(0).u32(0).u32(0).u32(0).u32(0).buf())
  tables.set('name', name(family))
  tables.set('cmap', cmap([...map].map(([c, k]) => [c, 1 + k] as [number, number]).sort((a, b) => a[0] - b[0])))
  return tables
}

/** the family name of a font bitmap: its file name without the extension */
export const familyOf = (bitmap: string) => bitmap.replace(/^.*\//, '').replace(/\.png$/i, '')

/** A font node of the data: its bitmap, alphamap and .fm. */
export type FontFiles = { bitmap: string; alpha: string; metrics: string }

/** every font bitmap the data's XML files name, with its alphamap and metrics */
export function fontFiles(xml: Iterable<string>): FontFiles[] {
  const found = new Map<string, FontFiles>()
  for (const x of xml) {
    for (const m of x.matchAll(/<bitmap\s+bitmap="(assets\/fonts\/[^"]+)"\s+alphamap="([^"]+)"\s*\/>/g)) {
      // the font node: a metrics attribute on the tag that opens it, or a <metrics> child before it closes
      const open = x.lastIndexOf('<', m.index - 1)
      const attr = /\bmetrics="([^"]+)"/.exec(x.slice(open, x.indexOf('>', open)))?.[1]
      const child =
        /^\s*<metrics>\s*([^<\s]+)\s*<\/metrics>/.exec(x.slice(m.index + m[0].length))?.[1] ??
        /<metrics>\s*([^<\s]+)\s*<\/metrics>\s*$/.exec(x.slice(x.indexOf('>', open) + 1, m.index))?.[1]
      const metrics = (attr ?? child)?.toLowerCase()
      if (!metrics) throw new Error('no metrics for ' + m[1])
      const bitmap = m[1].toLowerCase(),
        alpha = m[2].toLowerCase(),
        had = found.get(bitmap)
      if (had && (had.alpha !== alpha || had.metrics !== metrics)) throw new Error(`${bitmap}: two different font nodes`)
      found.set(bitmap, { bitmap, alpha, metrics })
    }
  }
  return [...found.values()]
}

/** families already handed to the browser */
const added = new Set<string>()
/** a font for the page's text (its FontFace, loaded); a family already added is left as it is. `source` is the font file's
    bytes, or a CSS src (url(...)) for one made in advance (the loading screen's, scripts/loadscreen-font.ts) */
export async function addFont(family: string, source: ArrayBuffer | string) {
  if (added.has(family)) return
  added.add(family)
  const face = new FontFace(family, source)
  await face.load()
  document.fonts.add(face)
}
export const hasFont = (family: string) => added.has(family)
