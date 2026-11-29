/* The screen shown while a level's skin loads (0x4142e0): a LoadScreen (class 0x42a720, vtable 0x48786c) of
   game.txt <upsell/loadscreen>, set as the app's screen (0x455570) and drawn each time the loader lets the window draw
   (0x456ce0: slot 1, 0x42ab60), taken away (0x455590) and deleted once the skin is in. Its draw (0x42ab80): the
   <background> tiled from (-w, -h), the <image> centred 20 above the middle, then its <text> items (0x42a490: the
   text's <font> at x, y). Its <autocontinue> and <voice> only matter to a screen that stays up, which this one does not. */
import { image, type Img } from '../archive.ts'
import { node, val } from '../db.ts'
import type { Text } from '../menu.ts'
import { fontOf } from '../ui.ts'
import { child, type XNode } from '../xml.ts'

const art = (n: XNode | null) => {
  const b = val(n ?? undefined, 'bitmap')
  if (!b) return Promise.resolve(null)
  const a = val(n ?? undefined, 'alphamap')
  return image(a ? { b, a } : { b })
}

export class UpsellScreen {
  private constructor(
    private im: Img | null, // +8
    private bg: Img | null, // +0xc
    private texts: Text[], // +0x28
  ) {}
  static async make() {
    const n = node('game/upsell/loadscreen')
    const [im, bg] = await Promise.all([art(child(n, 'image')), art(child(n, 'background'))])
    const texts: Text[] = []
    for (const k of n?.kids ?? []) {
      if (k.tag !== 'text') continue
      const f = fontOf(child(k, 'font'))
      if (f) texts.push({ font: f, text: val(k, 'text') ?? '', x: parseInt(k.attrs.x, 10) || 0, y: parseInt(k.attrs.y, 10) || 0 })
    }
    return new UpsellScreen(im, bg, texts)
  }
  /** 0x42ab80 */
  draw(g: CanvasRenderingContext2D): Text[] {
    const W = 640,
      H = 480
    if (this.bg) {
      const w = this.bg.w,
        h = this.bg.h
      for (let i = -1, x = -w; i < Math.trunc(W / w); i++, x += w)
        for (let j = -1; j < Math.trunc(H / h) + 1; j++) g.drawImage(this.bg.el, x, h * j)
    }
    if (this.im) g.drawImage(this.im.el, (W >> 1) - (this.im.w >> 1), (H >> 1) - (this.im.h >> 1) - 20)
    return this.texts
  }
}
