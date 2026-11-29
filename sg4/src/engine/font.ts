/* Bitmap fonts (BitmapFont, 0x40ff30): a texture and a .fnt file of lines "code: x y w h" (a glyph's place in the
   texture) and "spacing: n". Every glyph is as tall as the first one read; a letter missing in one case uses the other
   case's glyph. Text is drawn glyph by glyph (DrawTextEx, 0x40bae0): each glyph w x height, scaled, the pen moving on
   (w + spacing) * scale. Its width (0x40b820) is the pens' sum less one spacing. The game's four fonts (0x458b50):
   main, menu (menu_big), tooltip (main again) and cutscene. */
import { text } from '../archive.ts'
import { quad, texture, type Tex } from './gfx.ts'

type Glyph = { x: number; y: number; w: number }

export class Font {
  tex: Tex | null = null
  glyphs: (Glyph | undefined)[] = []
  height = 0 // +0x24
  spacing = 0 // +0x734
  /** the texture (kind 0) and the glyph file (kind 2) */
  async load(image: string, fnt: string) {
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
  width(s: string, scale: number) {
    let w = 0
    for (let i = 0; i < s.length; i++) w += ((this.glyphs[s.charCodeAt(i) & 0xff]?.w ?? 0) + this.spacing) * scale
    return w - this.spacing * scale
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
}

export const fonts = { main: new Font(), menu: new Font(), tooltip: new Font(), cutscene: new Font() }

/** 0x458b50 */
export function loadFonts() {
  return Promise.all([
    fonts.main.load('gfx/fonts/main.jpg', 'gfx/fonts/main.fnt'),
    fonts.menu.load('gfx/fonts/menu_big.jpg', 'gfx/fonts/menu_big.fnt'),
    fonts.tooltip.load('gfx/fonts/main.jpg', 'gfx/fonts/main.fnt'),
    fonts.cutscene.load('gfx/fonts/cutscene.jpg', 'gfx/fonts/cutscene.fnt'),
  ])
}
