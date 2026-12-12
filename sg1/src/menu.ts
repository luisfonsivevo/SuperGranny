/* MenuDialog (DAT_0043fa5c; init 0x418830, draw 0x418f00, page switch 0x4196c0, keys 0x419810) and its widgets' draw, show,
   hide and key code. The dialog is immediate mode, like the original: each frame draw() moves the page's reveal
   (+0x9c), paints or wipes the background splats, then draws every widget of the page (and of the page leaving), each
   testing the mouse as it draws. Pictures go on the canvas; the text is returned as a list for the page's DOM text. */
import { node } from './db.ts'
import { child, type XNode } from './xml.ts'
import { ART } from './assetmap.ts'
import { image, has } from './archive.ts'
import { advance } from './cells.ts'
import { menuSound, music, checkSound } from './audio.ts'
import { rand } from './game/float.ts'
import { artOf, pages, type Art, type Font, type Widget, type TextWidget, type LinkWidget, type SliderWidget } from './ui.ts'

/** the app as the dialog calls it (the callback object at +0x94: slots 0 command, 4 usertext, 0xc get, 0x10 set) */
export type MenuApp = {
  command(target: string, from: Widget): void
  usertext(name: string): string
  getSetting(name: string): number
  setSetting(name: string, v: number): void
  /** a UILevelPreviewPane's <callback> (app+0xe0 slot 4): the map file it shows */
  callback(name: string): string
}
/** the mouse as the frame sees it: position, button 1 held (app+0x2e0), and pressed since the last frame (app+0x2e8) */
export const mouse = { x: -1, y: -1, held: false, pressed: false }
/** app+0x16c: the cursor the frame draws, 1 = the hand (FUN_0040de40) */
export const cursor = { hand: false }

export type Text = { font: Font; text: string; x: number; y: number; alpha?: number }
/** the frame's drawing surfaces, bottom to top: the level, the HUD, the tips and the menus */
/** the splats behind the pages as the page shows them: the colours' picture (A: black, then each splat's colour through
    its shape, last on top) seen through where they show (B: each painted splat's shape white, each wiped one's black,
    in order, from nothing). Each part starts from a picture of the canvas it stands for (none: A's black, B empty) once
    its splats grow many. */
export type SplatOp = { url: string; x: number; y: number; w: number; h: number }
export type Splats = { a0: string | null; a: SplatOp[]; b0: string | null; b: SplatOp[] }
/** a picture the menus draw: a region of an image at a place and size, at an opacity; a box of a colour; the splats */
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
  | { splats: Splats; x: number; y: number; w: number; h: number; alpha: number }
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
  splats(s: Splats) {
    this.pics.push({ splats: s, x: 0, y: 0, w: 640, h: 480, alpha: this.globalAlpha })
  }
}
/** the frame's drawing surfaces, bottom to top: the level, the HUD, the tips (canvases, the level's) and the menus */
export type Layers = {
  world: CanvasRenderingContext2D
  hud: CanvasRenderingContext2D
  over: CanvasRenderingContext2D
  menu: Paint
}
/** the background tile the menus show with no level: its art and its offset (0x40dec0) */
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
/** past this many splats a part of the splats starts again from a picture of its canvas */
const MANY = 48

const textWidth = (f: Font, s: string) => advance(f.w, s)
const ftol = Math.trunc
const RAND_K = Math.fround(3.05185094e-5)

/* ---- the background splats (0x4181d0 / 0x4183c0) ---- */
type Splat = { shape: HTMLCanvasElement; r: number; g: number; b: number }
const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })

export class MenuDialog {
  x = 0 // +0x5c
  y = 0 // +0x60
  w = 640 // +0x64
  h = 480 // +0x68
  private cur: Widget[] | null = null // +0xb0
  private old: Widget[] | null = null // +0xb4
  private oldT = 0 // +0xa4
  pos = 0 // +0x9c: how far the page has come in, 0..y + h
  private acc = 0 // +0xa0: splat ticks owed
  private sel: Widget | null = null // +0xac
  private pressed: Widget | null = null // +0xb8
  private pending = '' // +0x84: the page to switch to on the next draw
  name = '' // +0x8c
  private row = 0 // +0x80: the y of the widget being drawn
  private splats: Splat[] = [] // +0x48
  private A = canvas(640, 480) // +0x10: the splats' colours
  private B = canvas(640, 480) // +0x2c: where they show (its alpha)
  /** A and B as the page shows them (A and B, kept as the game keeps them, are their pictures when they grow many) */
  private view: Splats = { a0: null, a: [], b0: null, b: [] }
  private flower: Art
  constructor(private app: MenuApp) {
    const ui = node('ui')
    this.x = parseInt(child(ui, 'x')?.text ?? '0', 10) || 0
    this.y = parseInt(child(ui, 'y')?.text ?? '0', 10) || 0
    this.A.getContext('2d')!.fillRect(0, 0, 640, 480)
    this.flower = artOf(child(ui, 'flower'))!
  }
  /** the splats' shapes (each a grey picture used as the alpha of a colour), loaded before the menus show */
  async load() {
    for (const s of child(node('ui'), 'splats')?.kids ?? []) {
      const bm = s.attrs.bitmap
      if (!bm || !has(bm)) continue
      const im = await image({ b: bm })
      const shape = canvas(im.w, im.h)
      shape.getContext('2d')!.drawImage(im.el, 0, 0)
      const c = (k: string) => Math.max(0, (parseInt(s.attrs[k] ?? '0', 10) || 0) - 8)
      this.splats.push({ shape, r: c('r'), g: c('g'), b: c('b') })
    }
  }
  private pick() {
    return this.splats[ftol(Math.fround(rand() * RAND_K) * this.splats.length)] ?? null
  }
  /* 0x4183c0: the shape turned a random 0..359 degrees in place (corners it leaves keep their old pixels), a colour within
     +0..15 of r-8, g-8, b-8 painted through it into A, and white through it into B */
  private paint(s: Splat, x: number, y: number) {
    const w = s.shape.width,
      h = s.shape.height
    const turn = ftol(Math.fround(rand() * RAND_K) * 360)
    const copy = canvas(w, h)
    copy.getContext('2d')!.drawImage(s.shape, 0, 0)
    const sg = s.shape.getContext('2d')!
    sg.save()
    sg.translate(w >> 1, h >> 1)
    sg.rotate((turn * Math.PI) / 180)
    sg.drawImage(copy, -(w >> 1), -(h >> 1))
    sg.restore()
    const add = () => ftol(Math.fround(rand() * RAND_K) * -16)
    const col = `rgb(${(s.r - add()) & 255}, ${(s.g - add()) & 255}, ${(s.b - add()) & 255})`
    const a = alphaOf(s.shape)
    const tint = canvas(w, h),
      tg = tint.getContext('2d')!
    tg.fillStyle = col
    tg.fillRect(0, 0, w, h)
    tg.globalCompositeOperation = 'destination-in'
    tg.drawImage(a, 0, 0)
    // (both offsets are half the width)
    this.A.getContext('2d')!.drawImage(tint, x - (w >> 1), y - (w >> 1))
    this.B.getContext('2d')!.drawImage(a, x - (w >> 1), y - (w >> 1))
    const v = this.view
    v.a = [...v.a, { url: tint.toDataURL(), x: x - (w >> 1), y: y - (w >> 1), w, h }]
    v.b = [...v.b, { url: a.toDataURL(), x: x - (w >> 1), y: y - (w >> 1), w, h }]
    if (v.a.length > MANY) {
      v.a0 = this.A.toDataURL()
      v.a = []
    }
    this.manyB()
  }
  /** B's splats many: B's picture (its colour white, as the shapes are, so its alpha is where they show) */
  private manyB() {
    const v = this.view
    if (v.b.length <= MANY) return
    v.b0 = this.B.toDataURL()
    v.b = []
  }
  /** B emptied */
  private clearB() {
    this.B.getContext('2d')!.clearRect(0, 0, 640, 480)
    this.view.b0 = null
    this.view.b = []
  }
  /* closing: black through the shape into B, hiding the colours there */
  private wipe(s: Splat, x: number, y: number) {
    const bg = this.B.getContext('2d')!
    const a = alphaOf(s.shape)
    bg.globalCompositeOperation = 'destination-out'
    bg.drawImage(a, x, y)
    bg.globalCompositeOperation = 'source-over'
    // on the page: the shape black over B's white
    const k = canvas(a.width, a.height),
      kg = k.getContext('2d')!
    kg.drawImage(a, 0, 0)
    kg.globalCompositeOperation = 'source-in'
    kg.fillRect(0, 0, k.width, k.height)
    this.view.b = [...this.view.b, { url: k.toDataURL(), x, y, w: a.width, h: a.height }]
    this.manyB()
  }
  /** 0x4196a0: the page to switch to at the next draw ("none" closes the menu) */
  open(page: string) {
    this.pending = page
  }
  /** 0x418df0: a page is up, or the last one is still going */
  busy() {
    return this.cur !== null || this.pos > 0
  }
  /** 0x418e20: every widget of the page re-reads what it shows (slot 6) */
  refresh() {
    for (const w of this.cur ?? []) refreshWidget(w, this.app)
  }
  /** 0x418ec0: the menu gone at once, its splats too */
  clear() {
    this.clearB()
    this.old = null
    this.pressed = null
    this.pos = 0
    this.acc = 0
  }
  /* 0x4196c0: the page's widgets hide and leave for 30 ticks; the new page's widgets show, the first selectable one
     selected; with no page before, the reveal starts from 0 */
  private switchTo(name: string) {
    this.old = this.cur
    if (this.old) this.oldT = 30
    this.pressed = null
    if (!this.old) this.pos = 0
    else for (const w of this.old) hideWidget(w)
    this.cur = pages.get(name) ?? null
    this.sel = null
    for (const w of this.cur ?? []) {
      showWidget(w, this)
      if (!this.sel && selectable(w)) this.sel = w
    }
    this.name = name
  }
  /** 0x419810: Enter/Space press the selection, Up/Down move it to the previous/next selectable widget */
  key(code: string) {
    const list = this.cur,
      s = this.sel
    if (!s || !list) return
    if (code === 'Enter' || code === 'Space') {
      if (this.pressed !== s) {
        menuSound('activate')
        activate(s, this)
      }
      this.pressed = s
    } else if (code === 'ArrowUp' || code === 'ArrowDown') {
      const d = code === 'ArrowDown' ? 1 : -1
      for (let i = list.indexOf(s) + d; i >= 0 && i < list.length; i += d)
        if (selectable(list[i])) {
          menuSound('mouseover')
          this.sel = list[i]
          return
        }
    } else if (code === 'ArrowLeft' || code === 'ArrowRight') {
      // UISlider's key listener (0x41b260): Left/Right while it is the selection send its left/right target
      if (s.cls === 'UISlider' && s.on) {
        this.app.command(code === 'ArrowLeft' ? s.left : s.right, s)
        s.reread = true
      }
    }
    /* a link or image button with a key (0x419dd0 / 0x41a5d0) listens for it while shown; every listener gets every key
       (0x428390), so a selected link with key 13 is pressed twice by Enter, by the dialog and by itself */
    for (const w of list)
      if (((w.cls === 'UILink' && w.key > 0) || (w.cls === 'UIBitmapLink' && w.key !== -1)) && w.on && keyCodes[w.key] === code) {
        activate(w, this)
        return
      }
  }
  select(w: Widget) {
    this.sel = w
  }
  get mouseover() {
    return () => menuSound('mouseover')
  }
  /** 0x418f00 */
  draw(g: Paint, dt: number): Text[] {
    const texts: Text[] = []
    if (this.pending) {
      const p = this.pending
      this.pending = ''
      this.switchTo(p)
    }
    const full = this.y + this.h
    if (!this.cur) {
      if (this.pos <= 0) return texts
      this.pos = Math.fround(this.pos - dt * 20)
    } else this.pos = Math.fround(dt * 20 + this.pos)
    if (0 <= this.pos) {
      if (!this.cur) {
        this.acc = Math.fround(this.acc + dt)
        while (0 < ftol(this.acc)) {
          const s = this.pick()
          if (s) {
            const y = 40 - ftol(Math.fround(rand() * RAND_K) * -400)
            const x = 160 - ftol(Math.fround(rand() * RAND_K) * -320)
            this.wipe(s, x - (s.shape.width >> 1), y - (s.shape.width >> 1))
          }
          this.acc = Math.fround(this.acc - 1)
        }
      }
    } else {
      this.pos = 0
      if (!this.cur) this.clearB()
    }
    if (this.pos <= full) {
      if (this.cur) {
        this.acc = Math.fround(this.acc + dt)
        while (0 < ftol(this.acc)) {
          const s = this.pick()
          if (s) {
            const y = 40 - ftol(Math.fround(rand() * RAND_K) * -400)
            const x = 160 - ftol(Math.fround(rand() * RAND_K) * -320)
            this.paint(s, x, y)
          }
          this.acc = Math.fround(this.acc - 1)
        }
      }
    } else this.pos = full
    // A through B's alpha, onto the screen
    g.splats({ ...this.view })
    if (this.cur) {
      this.row = 0
      for (const w of this.cur) {
        drawWidget(w, this, g, dt, texts)
        if (w === this.sel && this.pos === full) {
          const f = ART[this.flower.key],
            fh = this.flower.h >> 1
          const y = ((heightOf(w) / 2) | 0) - fh + this.row
          const ww = widthOf(w, this)
          g.drawImage(f.el, (640 >> 1) - ((ww / 2) | 0) - this.flower.w - 10, y)
          g.drawImage(f.el, ((ww / 2) | 0) + 10 + (640 >> 1), y)
        }
        this.row += heightOf(w)
      }
    }
    if (this.old) {
      this.row = 0
      for (const w of this.old) {
        drawWidget(w, this, g, dt, texts)
        this.row += heightOf(w)
      }
      this.oldT = Math.fround(this.oldT - dt)
      if (this.oldT < 0) this.old = null
    }
    return texts
  }
  /** the y of the widget being drawn (dialog y + +0x80) */
  get top() {
    return this.y + this.row
  }
  textOf(w: TextWidget | LinkWidget) {
    return w.user ? this.app.usertext(w.text) : w.text
  }
  get api() {
    return this.app
  }
}

/** the key codes the pages' key="n" attributes name (Windows virtual keys) */
const keyCodes: Record<number, string> = { 13: 'Enter', 27: 'Escape', 32: 'Space' }

const shapeAlpha = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>()
/** a grey shape as an alpha mask (white, its luminance as alpha) */
function alphaOf(shape: HTMLCanvasElement) {
  const w = shape.width,
    h = shape.height
  let a = shapeAlpha.get(shape)
  if (!a) shapeAlpha.set(shape, (a = canvas(w, h)))
  const sd = shape.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h),
    ag = a.getContext('2d')!
  const out = ag.createImageData(w, h),
    s = sd.data,
    o = out.data
  for (let i = 0; i < s.length; i += 4) {
    o[i] = o[i + 1] = o[i + 2] = 255
    o[i + 3] = Math.round((s[i] * 299 + s[i + 1] * 587 + s[i + 2] * 114) / 1000)
  }
  ag.putImageData(out, 0, 0)
  return a
}

/* ---- the widgets' slots ---- */
/** slot 8: can be the selection (UILink, UISlider) */
const selectable = (w: Widget) => w.cls === 'UILink' || w.cls === 'UISlider'
/** slot 3 */
function heightOf(w: Widget): number {
  switch (w.cls) {
    case 'UIBuffer':
      return w.height
    case 'UIText':
    case 'UILink':
      return w.font.h
    case 'UIBitmap':
    case 'UIBitmapLink':
      return w.h
    case 'UISlider':
      return w.under.h
    case 'UIMusic':
      return 0
    case 'UILevelPreviewPane':
      return 0x9a
  }
}
/** slot 7: the width the flower is put beside (UILink 0x419f60: its text's; UISlider 0x41b240: the underlay's + 50) */
function widthOf(w: Widget, d: MenuDialog): number {
  if (w.cls === 'UILink') return textWidth(w.font, d.textOf(w))
  if (w.cls === 'UISlider') return w.under.w + 0x32
  if (w.cls === 'UILevelPreviewPane') return 0xd5
  return 0
}
/** slot 5 */
function showWidget(w: Widget, d: MenuDialog) {
  switch (w.cls) {
    case 'UIText':
    case 'UILink':
      // 0x419a40: in from the side x names, its text width past the middle
      w.on = true
      w.off = Math.fround((((d.w / 2) | 0) + textWidth(w.font, d.textOf(w))) * -w.dir)
      if (w.cls === 'UILink') w.down = false
      return
    case 'UIBitmap':
    case 'UIBitmapLink':
      w.on = true
      return
    case 'UISlider':
      // 0x41b1e0: re-reads its setting, without the check sound for that
      w.on = true
      w.reread = true
      w.mute = true
      return
    case 'UIMusic':
      music(w.file, w.loop, w.loop ? 5 : 100000) // 0x41b320: a looped track fades in, another starts at once
      return
    case 'UILevelPreviewPane':
      w.on = true
      refreshWidget(w, d.api)
      return
  }
}
/** slot 4 */
function hideWidget(w: Widget) {
  if (w.cls === 'UIText' || w.cls === 'UILink' || w.cls === 'UIBitmap' || w.cls === 'UIBitmapLink') w.on = false
  else if (w.cls === 'UISlider') w.on = false
  else if (w.cls === 'UILevelPreviewPane') w.on = false
}
/** slot 6 */
function refreshWidget(w: Widget, app: MenuApp) {
  if (w.cls === 'UISlider') w.reread = true
  else if (w.cls === 'UILevelPreviewPane' && w.on) w.map = app.callback(w.callback) // 0x41b780
}
/** slot 9: a link or image button pressed (0x419e20 / 0x41a650): a "/page" target opens it, any other goes to the app */
function activate(w: Widget, d: MenuDialog) {
  if (w.cls !== 'UILink' && w.cls !== 'UIBitmapLink') return
  if (w.cls === 'UILink' || w.sounds) menuSound('activate')
  if (w.target.startsWith('/')) d.open(w.target.slice(1))
  else d.api.command(w.target, w)
}
/** UIText's slide (slot 10, 0x41ab60): x moves dir * 20 a tick; while shown it stops on reaching 0 */
function slide(w: TextWidget | LinkWidget, dt: number) {
  const v = Math.fround(Math.fround(w.dir * dt) * 20 + w.off)
  w.off = v
  if (w.on && (w.dir < 0 ? v < 0 : 0 < v)) w.off = 0
}

/** the preview pictures (0x41b480: previews\<map, . as _>.png; none: a black 213 x 154). The game saves one the first time
    a level is played (0x409870); here those are kept in the browser's storage. */
const previews = new Map<string, HTMLCanvasElement>()
const STORE = 'sg1-preview-'
function previewOf(map: string) {
  let c = previews.get(map)
  if (!c) {
    c = canvas(0xd5, 0x9a)
    c.getContext('2d')!.fillRect(0, 0, 0xd5, 0x9a)
    previews.set(map, c)
    const name = map.replace(/\./g, '_')
    const path = 'previews/' + name + '.png'
    let saved: string | null = null
    try {
      saved = localStorage.getItem(STORE + name)
    } catch {
      /* no storage */
    }
    const show = (el: CanvasImageSource, w: number, h: number) => {
      const p = previews.get(map)!
      p.width = w
      p.height = h
      p.getContext('2d')!.drawImage(el, 0, 0)
      changed(p)
    }
    if (has(path)) image({ b: path }).then(im => show(im.el, im.w, im.h))
    else if (saved) {
      const im = new Image()
      im.onload = () => show(im, im.width, im.height)
      im.src = saved
    }
  }
  return c
}
/** whether a level (its map file) has a preview */
export function hasPreview(map: string) {
  const name = map.replace(/\./g, '_')
  if (has('previews/' + name + '.png')) return true
  try {
    return localStorage.getItem(STORE + name) !== null
  } catch {
    return false
  }
}
/** 0x409870's file: a level's preview, made from its first frame */
export function savePreview(map: string, pic: HTMLCanvasElement) {
  const name = map.replace(/\./g, '_')
  try {
    localStorage.setItem(STORE + name, pic.toDataURL('image/png'))
  } catch {
    /* no storage */
  }
  previews.delete(map)
}

/** slot 2 */
function drawWidget(w: Widget, d: MenuDialog, g: Paint, dt: number, out: Text[]) {
  switch (w.cls) {
    case 'UIText': {
      // 0x419b60
      slide(w, dt)
      const s = d.textOf(w)
      const x = d.x + (((d.w - textWidth(w.font, s)) / 2) | 0)
      out.push({ font: w.font, text: s, x: ftol(w.off) + x, y: d.top })
      return
    }
    case 'UILink':
      return drawLink(w, d, dt, out)
    case 'UIBitmap': {
      // 0x41a470
      if (!w.on) return
      g.drawImage(ART[w.art.key].el, (((d.w - w.w) / 2) | 0) + d.x + w.xoff, d.top + w.yoff)
      return
    }
    case 'UIBitmapLink': {
      // 0x41a780: the hilight while the mouse is over its bitmap's box; a press there presses it
      if (!w.on) return
      const x = (((d.w - w.w) / 2) | 0) + d.x + w.xoff,
        y = d.top + w.yoff
      const mx = mouse.x - x,
        my = mouse.y - y
      if (0 < mx && 0 < my && mx < w.art.w && my < w.art.h) {
        cursor.hand = true
        if (mouse.pressed) activate(w, d)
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
      // 0x41b700: its picture centred
      if (!w.on || w.map === null) return
      const p = previewOf(w.map)
      g.drawImage(p, (640 >> 1) - (p.width >> 1), d.top)
      return
    }
  }
}

/* 0x41a1a0 (hit test 0x41a050: only once it has come to rest, the mouse inside its text's box) */
function drawLink(w: LinkWidget, d: MenuDialog, dt: number, out: Text[]) {
  let font = w.font
  const s = d.textOf(w)
  const tw = textWidth(w.font, s)
  const mx = mouse.x - ((((d.w - tw) / 2) | 0) + d.x),
    my = mouse.y - d.top
  if (w.off === 0 && 0 < mx && 0 < my && mx < tw && my < w.font.h) {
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
  slide(w, dt)
  const x = d.x + (((d.w - textWidth(font, s)) / 2) | 0)
  out.push({ font, text: s, x: ftol(w.off) + x, y: d.top })
}

/* 0x41aef0: the underlay centred, the overlay cut to its value; the mouse held over it sets the value from its x */
function drawSlider(w: SliderWidget, d: MenuDialog, g: Paint) {
  if (!w.on) return
  const app = d.api
  if (w.reread) {
    w.v = app.getSetting(w.setting)
    w.reread = false
  }
  const x = (((d.w - w.under.w) / 2) | 0) + d.x
  const mx = mouse.x - x,
    my = mouse.y - d.top
  if (mx < 1 || my < 1 || w.under.w <= mx || w.under.h <= my) w.hover = false
  else {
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
  }
  if (w.drag && !mouse.held) w.drag = false
  g.drawImage(ART[w.under.key].el, x, d.top)
  const ow = ftol(w.over.w * w.v) // fild * fmul on the x87, truncated (no rounding to a float between)
  if (ow > 0) g.drawImage(ART[w.over.key].el, 0, 0, ow, w.over.h, x, d.top, ow, w.over.h)
  if (w.v !== w.last && w.check) {
    w.last = w.v
    if (!w.mute) checkSound(w.check, w.v) // on its own channel, at the slider's value (ftol(v * 255) / 255)
    w.mute = false
  }
}

export function sliderArt(n: XNode) {
  return artOf(n)
}
