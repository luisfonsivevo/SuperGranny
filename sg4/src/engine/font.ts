/* Bitmap fonts (BitmapFont, 0x40ff30): a texture and a .fnt file of lines "code: x y w h" (a glyph's place in the
   texture) and "spacing: n". Every glyph is as tall as the first one read; a letter missing in one case uses the other
   case's glyph. Text is drawn glyph by glyph (DrawTextEx, 0x40bae0): each glyph w x height, scaled, the pen moving on
   (w + spacing) * scale. Its width (0x40b820) is the pens' sum less one spacing. The game's four fonts (0x458b50):
   main, menu (menu_big), tooltip (main again) and cutscene.
   The page's texts are real text in these fonts: each font's glyphs are made into a web font of bitmap glyphs (SG3's
   converter, sg3/src/bitmapFonts.ts: stripFont; the JPEG textures have far too many colours for SG3's colour layers),
   one glyph per code, its picture the texture's (the image's colour, the alpha map's red as alpha), one em the font's
   height, advancing (w + spacing); a glyph whose advance is negative (none of the game's) advances 0 and its text
   gives it the rest (View.tsx). */
import { bytes, has, text } from '../archive.ts'
import { quad, texture, type Tex } from './gfx.ts'
import { addFont, stripFont, type Cell } from '../../../sg3/src/bitmapFonts.ts'

type Glyph = { x: number; y: number; w: number }

export class Font {
  /** the web font's family */
  family = ''
  tex: Tex | null = null
  glyphs: (Glyph | undefined)[] = []
  height = 0 // +0x24
  spacing = 0 // +0x734
  /** the texture (kind 0) and the glyph file (kind 2) */
  async load(image: string, fnt: string) {
    this.family = 'sg4-' + image.replace(/^.*\//, '').replace(/\.\w+$/, '')
    this.tex = await texture(image)
    for (const line of text(fnt).split('\n')) {
      const sp = /^\s*spacing\s*:\s*(-?\d+)/.exec(line)
      if (sp) {
        this.spacing = +sp[1]
        continue
      }
      const m = /^\s*(-?\d+)\s*:\s*(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)/.exec(line)
      if (!m) continue
      const code = +m[1]
      if (code < 0 || code > 255) continue
      this.glyphs[code] = { x: +m[2], y: +m[3], w: +m[4] & 0xff }
      if (!this.height) this.height = +m[5]
    }
    for (let c = 0x61; c < 0x7b; c++) if (!this.glyphs[c]?.w) this.glyphs[c] = this.glyphs[c - 0x20]
    for (let c = 0x41; c < 0x5b; c++) if (!this.glyphs[c]?.w) this.glyphs[c] = this.glyphs[c + 0x20]
    return this
  }
  /** 0x40b820: the width of `s` at `scale` */
  /** 0x40b820's width: each glyph's (its width and the spacing, a float) times the scale added as a float, the
      spacing times the scale taken off the sum */
  width(s: string, scale: number) {
    let w = 0
    for (let i = 0; i < s.length; i++)
      w = Math.fround(Math.fround((this.glyphs[s.charCodeAt(i) & 0xff]?.w ?? 0) + this.spacing) * scale + w)
    return Math.fround(w - this.spacing * scale)
  }
  /** 0x40bae0: `s` with its top left at (x, y) */
  draw(s: string, x: number, y: number, scale: number, rgb: number, alpha: number) {
    const t = this.tex
    if (!t || !s) return
    let pen = x
    for (let i = 0; i < s.length; i++) {
      const g = this.glyphs[s.charCodeAt(i) & 0xff]
      const w = g?.w ?? 0
      if (g && w) quad(t, g.x, g.y, w, this.height, pen, y, 0, 0, scale, 0, alpha, rgb)
      pen += (w + this.spacing) * scale
    }
  }
  /** a code's advance in pixels at scale 1 (the pen's move) */
  advance(code: number) {
    return (this.glyphs[code & 0xff]?.w ?? 0) + this.spacing
  }
  /** its web font (made once a family) */
  async addWebFont(image: string) {
    const base = image.slice(0, -4)
    const alpha = [base + '_alpha.png', base + '_alpha.jpg'].find(has)
    const [col, am] = await Promise.all([decode(bytes(image)), alpha ? decode(bytes(alpha)) : null])
    const h = this.height
    // cell 0 is empty: the codes with no glyph
    const cells: Cell[] = [{ px: new Uint32Array(0), w: 0, adv: 0, shift: 0 }]
    const pngs: Promise<Uint8Array | null>[] = [Promise.resolve(null)]
    const map = new Map<number, number>()
    for (let c = 0; c < 256; c++) {
      const g = this.glyphs[c]
      if (!g?.w) {
        map.set(c, 0)
        continue
      }
      const px = new Uint32Array(g.w * h),
        rgba = new Uint8Array(g.w * h * 4)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < g.w; x++) {
          const sx = g.x + x,
            sy = g.y + y
          if (sx >= col.w || sy >= col.h) continue
          const i = (sy * col.w + sx) * 4,
            a = am ? am.px[i] : col.px[i + 3]
          px[y * g.w + x] = a === 0 ? 0 : ((col.px[i] << 24) | (col.px[i + 1] << 16) | (col.px[i + 2] << 8) | a) >>> 0
          rgba.set([col.px[i], col.px[i + 1], col.px[i + 2], a], (y * g.w + x) * 4)
        }
      map.set(c, cells.length)
      cells.push({ px, w: g.w, adv: Math.max(0, g.w + this.spacing), shift: 0 })
      pngs.push(png(g.w, h, rgba))
    }
    await addFont(this.family, stripFont(this.family, h, cells, await Promise.all(pngs), map))
  }
}

/** RGBA pixels as a PNG (8-bit RGBA, no filtering, zlib by the browser's CompressionStream) */
async function png(w: number, h: number, rgba: Uint8Array) {
  const raw = new Uint8Array((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
  const z = new Uint8Array(
    await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer(),
  )
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const chunk = (type: string, d: Uint8Array) => {
    const out = new Uint8Array(12 + d.length),
      v = new DataView(out.buffer)
    v.setUint32(0, d.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(d, 8)
    let c = 0xffffffff
    for (let i = 4; i < 8 + d.length; i++) c = crcTable[(c ^ out[i]) & 0xff] ^ (c >>> 8)
    v.setUint32(8 + d.length, (c ^ 0xffffffff) >>> 0)
    return out
  }
  const ihdr = new Uint8Array(13),
    hv = new DataView(ihdr.buffer)
  hv.setUint32(0, w)
  hv.setUint32(4, h)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', ihdr),
    chunk('IDAT', z),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** an image's pixels as stored (no colour conversion), RGBA */
async function decode(b: Uint8Array) {
  const bm = await createImageBitmap(new Blob([b as BlobPart]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const g = new OffscreenCanvas(bm.width, bm.height).getContext('2d')!
  g.drawImage(bm, 0, 0)
  const px = g.getImageData(0, 0, bm.width, bm.height).data
  const r = { w: bm.width, h: bm.height, px }
  bm.close()
  return r
}

export const fonts = { main: new Font(), menu: new Font(), tooltip: new Font(), cutscene: new Font() }

/** 0x458b50 */
export async function loadFonts() {
  await Promise.all([
    fonts.main.load('gfx/fonts/main.jpg', 'gfx/fonts/main.fnt'),
    fonts.menu.load('gfx/fonts/menu_big.jpg', 'gfx/fonts/menu_big.fnt'),
    fonts.tooltip.load('gfx/fonts/main.jpg', 'gfx/fonts/main.fnt'),
    fonts.cutscene.load('gfx/fonts/cutscene.jpg', 'gfx/fonts/cutscene.fnt'),
  ])
  await Promise.all([
    fonts.main.addWebFont('gfx/fonts/main.jpg'),
    fonts.menu.addWebFont('gfx/fonts/menu_big.jpg'),
    fonts.cutscene.addWebFont('gfx/fonts/cutscene.jpg'),
  ])
}
