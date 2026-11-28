/* In-game text as ordinary HTML elements over the canvas (no bitmap font).
   Each frame the game calls draw() for every string the original would blit with /skin/text/font (gill-sans-mt-11),
   at the same top-left and with the same advance width: the box is the .fm width and 22 px (the font's cell height),
   and the browser font is stretched horizontally to that width, the way the menus do it. end() hides what was not drawn.
   Elements are pooled, so a steady frame creates nothing. */
import { cssFont, textWidth, fonts } from '../layout.ts'

const measure = document.createElement('canvas').getContext('2d')!
type FontName = Parameters<typeof cssFont>[0]
const natural = new Map<string, number>()
function naturalWidth(s: string, font: FontName) {
  const k = font + '\u0000' + s
  let w = natural.get(k)
  if (w === undefined) { measure.font = cssFont(font); w = measure.measureText(s).width; natural.set(k, w) }
  return w
}

/** A transform applied to a group of strings: they are laid out in local coordinates, then scaled about (ox, oy) and moved there. */
export type TextGroup = { ox: number; oy: number; s: number }

type Slot = { el: HTMLDivElement; span: HTMLSpanElement; key: string; font: FontName }

export class TextLayer {
  private slots: Slot[] = []
  private used = 0
  constructor(readonly root: HTMLElement) {}
  static get H() { return fonts.gill.h }
  width(s: string, font: FontName = 'gill') { return textWidth(font, s) }
  begin() { this.used = 0 }
  draw(s: string, x: number, y: number, alpha = 1, grp?: TextGroup, font: FontName = 'gill') {
    if (!s || alpha <= 0) return
    let slot = this.slots[this.used]
    if (!slot) {
      const el = document.createElement('div'), span = document.createElement('span')
      el.className = 'gt'
      el.appendChild(span)
      this.root.appendChild(el)
      slot = { el, span, key: '', font: 'gill' }
      this.slots.push(slot)
    }
    this.used++
    const w = this.width(s, font), n = naturalWidth(s, font)
    const key = `${font}\u0000${s}\u0000${x}\u0000${y}\u0000${alpha}\u0000${grp ? `${grp.ox},${grp.oy},${grp.s}` : ''}`
    if (slot.key === key) return
    slot.key = key
    if (slot.span.textContent !== s) slot.span.textContent = s
    if (slot.font !== font) { slot.font = font; slot.el.style.font = font === 'gill' ? '' : cssFont(font) }
    slot.span.style.transform = `scaleX(${n > 0 ? w / n : 1})`
    const st = slot.el.style
    st.display = ''
    st.width = w + 'px'
    st.height = fonts[font].h + 'px'
    st.opacity = alpha >= 1 ? '' : String(alpha)
    st.transform = grp ? `translate(${grp.ox}px,${grp.oy}px) scale(${grp.s}) translate(${x}px,${y}px)` : `translate(${x}px,${y}px)`
  }
  end() {
    for (let i = this.used; i < this.slots.length; i++) {
      const sl = this.slots[i]
      if (sl.key !== '') { sl.key = ''; sl.el.style.display = 'none' }
    }
  }
  clear() { this.begin(); this.end() }
}
