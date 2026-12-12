/* In-game text as HTML elements over the canvas, in the game's own fonts (the web fonts made of their bitmaps while the game loads, bitmapFonts.ts).
   Each frame the game calls draw() for every string the original would blit, at the same top-left (the pen's start and the
   line's top); end() hides what was not drawn. Elements are pooled, so a steady frame creates nothing. */
import { face, textWidth, fonts } from '../layout.ts'
import { textFont } from '../ui.ts'
import type { FontName } from '../types.ts'

/** A transform applied to a group of strings: they are laid out in local coordinates, then scaled about (ox, oy) and moved there. */
export type TextGroup = { ox: number; oy: number; s: number }

type Slot = { el: HTMLDivElement; span: HTMLSpanElement; key: string; font: FontName }

export class TextLayer {
  private slots: Slot[] = []
  private used = 0
  constructor(readonly root: HTMLElement) {}
  static get H() {
    return fonts[textFont()].h
  }
  width(s: string, font: FontName = textFont()) {
    return textWidth(font, s)
  }
  begin() {
    this.used = 0
  }
  draw(s: string, x: number, y: number, alpha = 1, grp?: TextGroup, font: FontName = textFont()) {
    if (!s || alpha <= 0) return
    let slot = this.slots[this.used]
    if (!slot) {
      const el = document.createElement('div'),
        span = document.createElement('span')
      el.className = 'gt'
      el.appendChild(span)
      this.root.appendChild(el)
      slot = { el, span, key: '', font: '' }
      this.slots.push(slot)
    }
    this.used++
    const w = this.width(s, font)
    const key = `${font}\u0000${s}\u0000${x}\u0000${y}\u0000${alpha}\u0000${grp ? `${grp.ox},${grp.oy},${grp.s}` : ''}`
    if (slot.key === key) return
    slot.key = key
    if (slot.span.textContent !== s) slot.span.textContent = s
    const st = slot.el.style
    if (slot.font !== font || !st.fontFamily) {
      slot.font = font
      Object.assign(st, face(font))
    }
    st.display = ''
    st.width = w + 'px'
    st.height = fonts[font].h + 'px'
    st.opacity = alpha >= 1 ? '' : String(alpha)
    st.transform = grp
      ? `translate(${grp.ox}px,${grp.oy}px) scale(${grp.s}) translate(${x}px,${y}px)`
      : `translate(${x}px,${y}px)`
  }
  end() {
    for (let i = this.used; i < this.slots.length; i++) {
      const sl = this.slots[i]
      if (sl.key !== '') {
        sl.key = ''
        sl.el.style.display = 'none'
      }
    }
  }
  clear() {
    this.begin()
    this.end()
  }
}
