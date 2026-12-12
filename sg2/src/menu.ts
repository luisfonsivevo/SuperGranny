/* MenuDialog (DAT_004a116c; init 0x43ba90, draw 0x43bf30, page switch 0x43c350, keys 0x43c4b0) and its widgets' draw,
   show, hide and key code. The dialog is immediate mode, like the original: each frame draw() switches to the page asked
   for, dims the screen under the page (a 50% black box) and draws every widget of the page (and of the page leaving),
   each testing the mouse as it draws. SG1's background splats and the page's reveal are gone: the page is there at once.
   Pictures go on the canvas; the text is returned as a list for the page's DOM text. */
import { node } from './db.ts'
import { child, type XNode } from './xml.ts'
import { ART } from './assetmap.ts'
import { has } from './archive.ts'
import { advance } from './cells.ts'
import { menuSound, music, checkSound, play, volumes, type Channel } from './audio.ts'
import { GAME } from '../../sg2.5/src/ww.ts'
import {
  artOf,
  pages,
  type Art,
  type Font,
  type Widget,
  type TextWidget,
  type LinkWidget,
  type InputWidget,
  type SliderWidget,
} from './ui.ts'

/** the app as the dialog calls it (the callback object at +0x6c: slots 0 command, 4 usertext, 8 toggle, 0xc get,
    0x10 set) */
export type MenuApp = {
  command(target: string, from: Widget): void
  usertext(name: string): string
  toggle(name: string): boolean
  getSetting(name: string): number
  setSetting(name: string, v: number): void
  /** a UILevelPreviewPane's level: the adventure's name and the selector's level (0x43fe60) */
  preview(): { adventure: string; level: number } | null
}
/** the mouse as the frame sees it: position and button 1 held; a press is on a box's button (pointer) */
export const mouse = { x: -1, y: -1, held: false }
/** a box the game tests the mouse in (a link's text, a bitmap link, a slider, the HUD's menu button): a button element
    on the page over the pixels it takes (inside its edges), whose own events say whether the pointer is over it and
    whether it was pressed on it. `key` is what it belongs to. */
export type Hit = { key: object; x: number; y: number; w: number; h: number }
/** the boxes the frame tests, in the order tested (the page puts the later ones on top) */
let hits: Hit[] = []
export const takeHits = () => {
  const h = hits
  hits = []
  return h
}
/** the box the pointer is over (its button's pointerenter / pointerleave), and the one pressed since the last frame (its
    pointerdown) */
export const pointer = { over: null as object | null, pressed: null as object | null }
/** a box tested this frame: the pointer over its button. (x, y) its corner, the pixels inside it from x + 1, y + 1 to
    x + w - 1, y + h - 1 (the game's 0 < mx < w, 0 < my < h) */
export function overBox(key: object, x: number, y: number, w: number, h: number) {
  hits.push({ key, x: x + 1, y: y + 1, w: w - 1, h: h - 1 })
  return pointer.over === key
}
/** the cursor the frame draws, true = the hand (0x41c240) */
export const cursor = { hand: false }

export type Text = { font: Font; text: string; x: number; y: number; alpha?: number }
/** a picture the menus draw: a region of an image at a place and size, at an opacity; or a box of a colour */
export type Pic =
  | {
      el: HTMLCanvasElement
      sx: number
      sy: number
      sw: number
      sh: number
      x: number
      y: number
      w: number
      h: number
      alpha: number
    }
  | { fill: string; x: number; y: number; w: number; h: number; alpha: number }
/** what the menus draw on: the pictures recorded in order, for the page to show as its elements (the menus are never
    drawn on a canvas); the part of a 2D context's drawing they use */
export class Paint {
  pics: Pic[] = []
  fillStyle = '#000'
  globalAlpha = 1
  fillRect(x: number, y: number, w: number, h: number) {
    this.pics.push({ fill: this.fillStyle, x, y, w, h, alpha: this.globalAlpha })
  }
  drawImage(el: HTMLCanvasElement, ...a: number[]) {
    const [sx, sy, sw, sh, x, y, w, h] =
      a.length === 2
        ? [0, 0, el.width, el.height, a[0], a[1], el.width, el.height]
        : (a as [number, number, number, number, number, number, number, number])
    this.pics.push({ el, sx, sy, sw, sh, x, y, w, h, alpha: this.globalAlpha })
  }
}
/** the frame's drawing surfaces, bottom to top: the level, the HUD, the tips (canvases, the level's) and the menus */
export type Layers = {
  world: CanvasRenderingContext2D
  hud: CanvasRenderingContext2D
  over: CanvasRenderingContext2D
  menu: Paint
}
/** the background tile the menus show with no level: its art and its offset (0x41c380) */
export type Backdrop = { key: string; w: number; h: number; o: number }
/** a frame's words, by layer (the level's, the HUD's, the menus'), and the box the level's are cut to (the dark's hole);
    whether the level was drawn (its canvases shown), the menus' pictures and the background tile */
export type FrameTexts = {
  layers: Text[][]
  clip: { x: number; y: number; w: number; h: number } | null
  level: boolean
  pics: Pic[]
  backdrop: Backdrop | null
}

/** the pictures' URLs for the page's elements, made once a picture (again when it changed) */
const urls = new WeakMap<HTMLCanvasElement, string>()
export function urlOf(c: HTMLCanvasElement) {
  let u = urls.get(c)
  if (u === undefined) urls.set(c, (u = c.toDataURL('image/png')))
  return u
}
const changed = (c: HTMLCanvasElement) => urls.delete(c)
/** a picture with every pixel opaque (worked out once) */
const solid = new WeakMap<HTMLCanvasElement, boolean>()
export function opaque(c: HTMLCanvasElement) {
  let o = solid.get(c)
  if (o === undefined) {
    o = true
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data
    for (let i = 3; i < d.length; i += 4)
      if (d[i] !== 255) {
        o = false
        break
      }
    solid.set(c, o)
  }
  return o
}

const textWidth = (f: Font, s: string) => advance(f.w, s)
const ftol = Math.trunc
const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })

export class MenuDialog {
  x = 0 // +0x28
  y = 0 // +0x2c
  w = 640 // +0x30
  h = 480 // +0x34
  private cur: Widget[] | null = null // +0x8c
  private old: Widget[] | null = null // +0x90
  private oldT = 0 // +0x7c
  /** +0x74: set to 1 when the pages are built and only ever counting down (its counting up, under +0x80, never runs) */
  private fade = 1
  private sel: Widget | null = null // +0x88
  private pressed: Widget | null = null // +0x94
  private pending = '' // +0x54: the page to switch to on the next draw
  name = '' // +0x5c
  last = '' // +0x64: the page before the one asked for (0x43c330)
  row = 0 // +0x4c: the y of the widget being drawn
  private helpRow = -1 // +0x50: the row the last UIHelpLine started
  private flower: Art
  constructor(private app: MenuApp) {
    const ui = node('ui')
    this.x = parseInt(child(ui, 'x')?.text ?? '0', 10) || 0
    this.y = parseInt(child(ui, 'y')?.text ?? '0', 10) || 0
    this.flower = artOf(child(ui, 'flower'))!
  }
  async load() {}
  /** 0x43c330: the page to switch to at the next draw ("none" closes the menu) */
  open(page: string) {
    this.last = this.name
    this.pending = page
  }
  /** 0x43be50: a page is up (or the dialog's fade is not down yet) */
  busy() {
    return this.cur !== null || 0 < this.fade
  }
  /** 0x43be80: every widget of the page re-reads what it shows (slot 6) */
  refresh() {
    for (const w of this.cur ?? []) refreshWidget(w, this.app)
  }
  /** 0x43bf10: the menu gone at once */
  clear() {
    this.old = null
    this.pressed = null
    this.fade = 0
  }
  /** 0x43c350 now, not at the next draw (Winter Wonderland's commands, ww.ts) */
  switchNow(name: string) {
    this.switchTo(name)
  }
  /* 0x43c350: the page's widgets hide and leave for 30 ticks; the new page's widgets show, the first selectable one
     selected; with no page before, the fade goes to 0 */
  private switchTo(name: string) {
    this.old = this.cur
    if (this.old) this.oldT = 30
    this.pressed = null
    if (!this.old) this.fade = 0
    else for (const w of this.old) hideWidget(w)
    this.cur = pages.get(name) ?? null
    this.sel = null
    for (const w of this.cur ?? []) {
      showWidget(w, this)
      if (!this.sel && selectable(w, this.app)) this.sel = w
    }
    this.name = name
  }
  /** 0x43c4b0: Enter/Space press the selection, Up/Down move it to the previous/next selectable widget */
  key(code: string) {
    const list = this.cur,
      s = this.sel
    if (s && list) {
      if (code === 'Enter' || code === 'Space') {
        if (selectable(s, this.app)) {
          menuSound('activate')
          activate(s, this)
        }
        this.pressed = s
      } else if (code === 'ArrowUp' || code === 'ArrowDown') {
        const d = code === 'ArrowDown' ? 1 : -1
        for (let i = list.indexOf(s) + d; i >= 0 && i < list.length; i += d)
          if (selectable(list[i], this.app)) {
            menuSound('mouseover')
            this.sel = list[i]
            break
          }
      } else if ((code === 'ArrowLeft' || code === 'ArrowRight') && s.cls === 'UISlider' && s.on) {
        // the slider's key listener (0x43f710): Left/Right while it is the selection, sent at its next draw
        if (code === 'ArrowLeft') s.goLeft = true
        else s.goRight = true
      }
    }
    /* a link or image button with a key (0x43e510) listens for it while shown; every listener gets every key */
    for (const w of list ?? [])
      if (((w.cls === 'UILink' && w.key > 0) || (w.cls === 'UIBitmapLink' && w.key !== -1)) && w.on && keyCodes[w.key] === code) {
        activate(w, this)
        return
      }
  }
  /** a UIInputText is shown: its keyboard listener is then the first of the app's, an exclusive one (0x42a290 ->
      0x454520), and the key dispatch (0x456690, 0x456730, 0x4565f0) stops at an exclusive listener. So the page's keys
      (0x43c4b0: Enter/Space on the selection, the arrows), the links' keys and the app's (0x41a780: Escape, F, H, P,
      Q) do not run while a name is typed; only the field gets the keys, and it types the chars (Enter does nothing:
      its key handler 0x441320 is empty) */
  typingNow() {
    return (this.cur ?? []).some(w => w.cls === 'UIInputText' && w.on)
  }
  /** a typed character, for the page's UIInputText (its listener 0x42a1c0) */
  char(c: string) {
    for (const w of this.cur ?? []) if (w.cls === 'UIInputText' && w.on) typeInto(w, c)
  }
  /** 0x4267b0: the text of the last UIInputText shown (DAT_004a96d0) */
  input() {
    return this.typing?.text ?? ''
  }
  setInput(t: string) {
    if (this.typing) this.typing.text = t
  }
  /** DAT_004a96d0: the last UIInputText shown */
  typing: InputWidget | null = null
  select(w: Widget) {
    this.sel = w
  }
  /** 0x43bf30 */
  draw(g: Paint, dt: number): Text[] {
    const texts: Text[] = []
    if (this.pending) {
      const p = this.pending
      this.pending = ''
      this.switchTo(p)
    }
    if (!this.cur && this.fade <= 0) return texts
    this.fade = Math.fround(this.fade - dt * 20)
    if (this.fade < 0) this.fade = 0
    // 0x452c80: the screen dimmed (black at opacity 0x80)
    g.fillStyle = `rgba(0, 0, 0, ${0x80 / 255})`
    g.fillRect(0, 0, 640, 480)
    this.helpRow = -1
    if (this.cur) {
      this.row = 0
      let last = 0
      for (const w of this.cur) {
        if (0 <= this.helpRow && w.help) this.row = this.helpRow
        if ((w.cls === 'UIText' || w.cls === 'UILink') && w.sameRow) this.row -= last
        last = heightOf(w)
        if (visible(w, this.app)) drawWidget(w, this, g, dt, texts)
        if (w === this.sel) {
          // the flower each side of it, 10 px out, at its xoff (y from the row alone)
          const f = ART[this.flower.key]
          const y = ((heightOf(w) / 2) | 0) - (this.flower.h >> 1) + this.row
          const ww = (widthOf(w, this) / 2) | 0
          g.drawImage(f.el, (640 >> 1) - ww - this.flower.w - 10 + w.xoff, y)
          g.drawImage(f.el, (640 >> 1) + ww + 10 + w.xoff, y)
        }
        this.row += heightOf(w)
        if (w.cls === 'UIHelpLine') this.helpRow = this.row
      }
    }
    if (this.old) {
      this.row = 0
      let last = 0
      for (const w of this.old) {
        if ((w.cls === 'UIText' || w.cls === 'UILink') && w.sameRow) this.row -= last
        last = heightOf(w)
        drawWidget(w, this, g, dt, texts)
        this.row += heightOf(w)
      }
      this.oldT = Math.fround(this.oldT - dt)
      if (this.oldT < 0) this.old = null
    }
    return texts
  }
  /** the y of the widget being drawn (dialog y + +0x4c) */
  get top() {
    return this.y + this.row
  }
  textOf(w: TextWidget | LinkWidget | InputWidget) {
    return w.user ? this.app.usertext(w.text) : w.text
  }
  get api() {
    return this.app
  }
}

/** the key codes the pages' key="n" attributes name (Windows virtual keys) */
const keyCodes: Record<number, string> = { 13: 'Enter', 27: 'Escape', 32: 'Space' }

/* ---- the widgets' slots ---- */
/** slot 12 (0x43c600): drawn while the toggle its visible attribute names is true */
const visible = (w: Widget, app: MenuApp) => w.visible === null || app.toggle(w.visible)
/** slot 8: can be the selection (UILink while visible, 0x433ab0; UISlider) */
const selectable = (w: Widget, app: MenuApp) => (w.cls === 'UILink' && visible(w, app)) || w.cls === 'UISlider'
/** slot 3 */
function heightOf(w: Widget): number {
  switch (w.cls) {
    case 'UIBuffer':
      return w.height
    case 'UIText':
    case 'UILink':
    case 'UIInputText':
      return w.font.h
    case 'UIBitmap':
    case 'UIBitmapLink':
      return w.h
    case 'UISlider':
      return w.under.h
    case 'UIMusic':
    case 'UIVoice':
    case 'UIHelpLine':
      return 0
    case 'UILevelPreviewPane':
      return 0x9a
  }
}
/** slot 7: the width the flower is put beside (UILink 0x43dd70: its text's; UISlider 0x43f6f0: the underlay's + 50) */
function widthOf(w: Widget, d: MenuDialog): number {
  if (w.cls === 'UILink') return textWidth(w.font, d.textOf(w))
  if (w.cls === 'UISlider') return w.under.w + 0x32
  if (w.cls === 'UILevelPreviewPane') return 0xd5
  return 0
}
/** the voice a UIVoice plays while its page is up */
const voices = new WeakMap<Widget, Channel>()
/** slot 5 */
function showWidget(w: Widget, d: MenuDialog) {
  switch (w.cls) {
    case 'UIInputText':
      // 0x440bf0: emptied, then as UIText; its listener takes the keys, and it is the input the app reads
      w.text = ''
      d.typing = w
    // falls through
    case 'UIText':
    case 'UILink': {
      // 0x43c800: in from the side x names (its text width past the middle), or at its xoff
      w.on = true
      const tw = textWidth(w.font, d.textOf(w))
      w.off = w.dir === 0 ? w.xoff : Math.fround((((d.w / 2) | 0) + tw) * -w.dir)
      if (w.cls === 'UILink') w.down = false
      return
    }
    case 'UIBitmap':
    case 'UIBitmapLink':
      w.on = true
      return
    case 'UISlider':
      // 0x43f680: re-reads its setting, without the check sound for that
      w.on = true
      w.reread = true
      w.mute = true
      w.drag = false
      return
    case 'UIMusic':
      music(w.file, w.loop, w.loop ? 5 : 100000) // 0x43f7b0: a looped track fades in, another starts at once
      return
    case 'UIVoice': {
      // 0x43f820: its sound at the voice volume
      const f = w.sound?.attrs.file
      if (f && has(f)) voices.set(w, play(f, volumes.voice))
      return
    }
    case 'UILevelPreviewPane':
      w.on = true
      refreshWidget(w, d.api)
      return
  }
}
/** slot 4 */
function hideWidget(w: Widget) {
  switch (w.cls) {
    case 'UIText':
    case 'UILink':
    case 'UIInputText':
    case 'UIBitmap':
    case 'UIBitmapLink':
    case 'UISlider':
      w.on = false
      return
    case 'UIVoice':
      voices.get(w)?.stop() // 0x43f850
      voices.delete(w)
      return
    case 'UILevelPreviewPane':
      // 0x43fd80: and it forgets the level it showed
      w.on = false
      w.map = null
      w.level = -1
      return
  }
}
/** slot 6 */
function refreshWidget(w: Widget, app: MenuApp) {
  if (w.cls === 'UISlider') w.reread = true
  else if (w.cls === 'UILevelPreviewPane' && w.on) {
    // 0x43fe60: the selector's level of the adventure (none: a black 213 x 154)
    const p = app.preview()
    w.map = p ? `${p.adventure}/${p.level + 1}` : null
  }
}
/** slot 9: a link or image button pressed (0x43dc60 / 0x43e580): the activate sound (an image button's only with
    usesounds), then a "/page" target opens it, any other goes to the app */
function activate(w: Widget, d: MenuDialog) {
  if (w.cls !== 'UILink' && w.cls !== 'UIBitmapLink') return
  if (w.cls === 'UILink' || w.sounds) menuSound('activate')
  if (w.target.startsWith('/')) d.open(w.target.slice(1))
  else d.api.command(w.target, w)
}
/** the slide (slot 14, 0x43c8f0): x moves dir * 20 a tick; while shown it stops on reaching its xoff */
function slide(w: TextWidget | LinkWidget | InputWidget, dt: number) {
  const v = Math.fround(Math.fround(w.dir * dt) * 20 + w.off)
  w.off = v
  if (w.on && (w.dir < 0 ? v < w.xoff : w.xoff < v)) w.off = w.xoff
}
/** 0x42a1c0: backspace takes the last char; Enter is ignored; any other char is added while there is room */
function typeInto(w: InputWidget, c: string) {
  if (c === '\b') w.text = w.text.slice(0, -1)
  else if (c !== '\r' && w.text.length < w.length) w.text += c
}

/** the preview pictures (0x43fac0: <previews>/<adventure>/<level + 1>.png; none, or no level: a black 213 x 154). The game
    saves one each time a level starts; here those are kept in the browser's storage, by "<adventure>/<n>". */
const previews = new Map<string, HTMLCanvasElement>()
const STORE = `${GAME}-preview-`
const black = canvas(0xd5, 0x9a)
black.getContext('2d')!.fillRect(0, 0, 0xd5, 0x9a)
function previewOf(id: string | null) {
  if (id === null) return black
  let c = previews.get(id)
  if (!c) {
    c = canvas(0xd5, 0x9a)
    c.getContext('2d')!.fillRect(0, 0, 0xd5, 0x9a)
    previews.set(id, c)
    let saved: string | null = null
    try {
      saved = localStorage.getItem(STORE + id)
    } catch {
      /* no storage */
    }
    // (the port's, as SG1 ships pictures for the levels a new player can pick) none saved yet: Granny's Quest's first
    // level has one beside the game's files (previews/1.png, made by the game's own routine), so the first look at the
    // selector is not a black box
    const src = saved ?? (id === '/1' ? 'previews/1.png' : null)
    if (src) {
      const im = new Image()
      im.onload = () => {
        const p = previews.get(id)!
        p.width = im.width
        p.height = im.height
        p.getContext('2d')!.drawImage(im, 0, 0)
        changed(p)
      }
      im.src = src
    }
  }
  return c
}
/** a level's preview, made from its first frame */
export function savePreview(id: string, pic: HTMLCanvasElement) {
  try {
    localStorage.setItem(STORE + id, pic.toDataURL('image/png'))
  } catch {
    /* no storage */
  }
  previews.delete(id)
}

/** slot 2 */
function drawWidget(w: Widget, d: MenuDialog, g: Paint, dt: number, out: Text[]) {
  switch (w.cls) {
    case 'UIText':
    case 'UIInputText': {
      // 0x43cb30 / 0x440c30 (the input's text with a "|" after it): drawn while shown or sliding
      if (w.dir === 0 && !w.on) return
      const s = w.cls === 'UIInputText' ? w.text + '|' : d.textOf(w)
      if (w.dir !== 0) slide(w, dt)
      const x = d.x + (((d.w - textWidth(w.font, s)) / 2) | 0)
      out.push({ font: w.font, text: s, x: ftol(w.off) + x, y: d.top + w.yoff })
      return
    }
    case 'UILink':
      return drawLink(w, d, dt, out)
    case 'UIBitmap': {
      // 0x43e330: fadeintime counts down while drawn (shown or not); once past, fadeduration fades it in
      w.fade = Math.fround(w.fade - dt)
      if (!w.on || 0 <= w.fade) return
      w.left = Math.fround(w.left - dt)
      const x = (((d.w - w.w) / 2) | 0) + d.x + w.xoff,
        y = d.top + w.yoff
      if (0 < w.dur && 0 < w.left) {
        g.globalAlpha = ftol(((w.dur - w.left) / w.dur) * 255) / 255
        g.drawImage(ART[w.art.key].el, x, y)
        g.globalAlpha = 1
      } else g.drawImage(ART[w.art.key].el, x, y)
      return
    }
    case 'UIBitmapLink': {
      // 0x43e690: the hilight while the mouse is over its bitmap's box; a press there presses it
      if (!w.on) return
      const x = (((d.w - w.w) / 2) | 0) + d.x + w.xoff,
        y = d.top + w.yoff
      if (overBox(w, x, y, w.art.w, w.art.h)) {
        cursor.hand = true
        if (pointer.pressed === w) activate(w, d)
        if (!w.over && w.sounds) menuSound('mouseover')
        w.over = true
        g.drawImage(ART[w.hilight.key].el, x, y)
        return
      }
      g.drawImage(ART[w.art.key].el, x, y)
      w.over = false
      return
    }
    case 'UISlider':
      return drawSlider(w, d, g)
    case 'UILevelPreviewPane': {
      // 0x43fde0: its picture centred at its xoff
      if (!w.on) return
      const p = previewOf(w.map)
      g.drawImage(p, w.xoff - (p.width >> 1) + (640 >> 1), d.top + w.yoff)
      return
    }
  }
}

/* 0x43dfb0 (hit test 0x43de50: only once it has come to rest at its xoff, the mouse inside its text's box) */
function drawLink(w: LinkWidget, d: MenuDialog, dt: number, out: Text[]) {
  if (!w.on && w.dir === 0) return
  let font = w.font
  const s = d.textOf(w)
  const tw = textWidth(w.font, s)
  const over = overBox(w, (((d.w - tw) / 2) | 0) + w.xoff + d.x, d.top + w.yoff, tw, w.font.h)
  if (w.off === w.xoff && over) {
    font = w.hilight
    cursor.hand = true
    if (!w.over) {
      d.select(w)
      menuSound('mouseover')
    }
    w.over = true
    // a click is a press and a release over it
    if (w.down && !mouse.held) activate(w, d)
    w.down = mouse.held
    if (w.down) font = w.pushed
  } else {
    w.over = false
    w.down = false
  }
  if (w.dir !== 0) slide(w, dt)
  const x = d.x + (((d.w - textWidth(font, s)) / 2) | 0)
  out.push({ font, text: s, x: ftol(w.off) + x, y: d.top + w.yoff })
}

/* 0x43f3e0: a Left/Right press sends its target; the underlay centred at its xoff, the overlay cut to its value; the
   mouse held over it sets the value from its x */
function drawSlider(w: SliderWidget, d: MenuDialog, g: Paint) {
  if (!w.on) return
  const app = d.api
  if (w.goRight) {
    app.command(w.right, w)
    w.goRight = false
  } else if (w.goLeft) {
    app.command(w.left, w)
    w.goLeft = false
  }
  if (w.reread) {
    w.v = app.getSetting(w.setting)
    w.reread = false
  }
  const x = (((d.w - w.under.w) / 2) | 0) + w.xoff + d.x
  if (overBox(w, x, d.row + d.y + w.yoff, w.under.w, w.under.h)) {
    // where in it the pointer is: its value
    const mx = mouse.x - x
    cursor.hand = true
    if (mouse.held) {
      w.v = Math.fround(mx / w.under.w)
      app.setSetting(w.setting, w.v)
      w.v = app.getSetting(w.setting)
      w.drag = true
    }
    if (!w.hover) {
      d.select(w)
      menuSound('mouseover')
    }
    w.hover = true
  } else w.hover = false
  if (w.drag && !mouse.held) w.drag = false
  const y = d.top + w.yoff
  g.drawImage(ART[w.under.key].el, x, y)
  const ow = ftol(w.over.w * w.v)
  if (ow > 0) g.drawImage(ART[w.over.key].el, 0, 0, ow, w.over.h, x, y, ow, w.over.h)
  if (w.v !== w.last && w.check) {
    w.last = w.v
    if (!w.mute) checkSound(w.check, w.v) // on its own channel, at the slider's value (ftol(v * 255) / 255)
    w.mute = false
  }
}

export function sliderArt(n: XNode) {
  return artOf(n)
}
