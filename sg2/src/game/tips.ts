/* The tutorial's tips (tips.txt /tips/tutorial): windows that pop open over the level, say a few lines (and Granny's voice
   says them), point arrows at things, and set what the player may do. The app keeps them (app+0x130) and the path of the
   tip that comes next (app+0x10c): a tip's <codenext> sets it, and the game's events (the triggers 0x425340 .. 0x425690)
   open it when they are the one it waits for; a <tilenext> opens its next tip itself once Granny stands on that cell.
   A tip window (0x448c30, init 0x448db0, update 0x4498f0, its picture painted by 0x449770) grows open from its middle,
   the height at 1% a tick and the width at 2%, and shrinks the same way once another tip opens. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child, textOf } from '../xml.ts'
import { node } from '../db.ts'
import { fontOf, type Font } from '../ui.ts'
import { play, volumes } from '../audio.ts'
import { voice } from './anim.ts'
import { pic, picNow } from './skin.ts'
import { widthOf } from './hud.ts'
import { ftol, single } from './float.ts'
import { Item } from './codes.ts'

const num = (n: XNode | null, k: string) => parseInt(n?.attrs[k] ?? '0', 10) | 0

/** what the tips set and read in the game */
export type TipGame = {
  /** Game+0x494, +0x495, +0x497, +0x498 */
  cantMove: boolean
  cantDig: boolean
  timers: boolean
  frozen: boolean
  granny: { x: number; y: number; keys: number } | null
  /** the current map's file (Game+0x520) */
  mapName: string
  /** app+0x104: Granny's Quest is being played (the triggers fire only then) */
  readonly main: boolean
}

/** 0x450f80: a node's path from the root */
function pathOf(n: XNode) {
  const parts: string[] = []
  for (let m: XNode | null = n; m && m.parent; m = m.parent) parts.unshift(m.tag)
  return '/' + parts.join('/')
}

class TipWindow {
  name = '' // +0x38: its node's path
  private lines: string[] = [] // +8
  private arrows: { x: number; y: number; im: Img }[] = [] // +0x14
  private pic!: HTMLCanvasElement // +0x20
  private x = 0 // +0x58
  private y = 0
  private ox = 0 // +0x6c
  private oy = 0
  next = '' // +0x40
  private tx = -1 // +0x48
  private ty = -1
  open = true // +0x50
  killed = false // +0x51: closed at once (no shrinking)
  private scale = -200 // +0x54
  private voiceFile = '' // +0x60
  private spoke = false // +0x68
  /** its pictures loaded, so make can open it during play */
  static async load(n: XNode) {
    await Promise.all([
      pic(child(n, 'bitmap')),
      pic(child(n, 'alpha')),
      ...n.kids.filter(k => k.tag === 'arrow').map(k => pic(child(k, 'bitmap'))),
    ])
  }
  /** 0x448db0 */
  static make(n: XNode, tips: Tips, game: TipGame) {
    const w = new TipWindow()
    for (const s of child(n, 'strings')?.kids ?? []) w.lines.push(s.text)
    w.name = pathOf(n)
    const bitmap = picNow(child(n, 'bitmap'))
    const alpha = picNow(child(n, 'alpha'))
    const font = fontOf(child(n, 'font'))
    if (!bitmap || !alpha || !font) return null
    w.x = num(n, 'x')
    w.y = num(n, 'y')
    w.ox = num(child(n, 'offset'), 'x')
    w.oy = num(child(n, 'offset'), 'y')
    const r = child(n, 'rect')
    const rect = { x: num(r, 'x'), y: num(r, 'y'), w: num(r, 'w'), h: num(r, 'h') }
    const is = (k: string) => textOf(child(n, k)) === 'true'
    if (child(n, 'canmove')) {
      game.cantMove = !is('canmove')
      if (game.cantMove && game.granny) game.granny.keys = 0
    }
    if (child(n, 'candig')) game.cantDig = !is('candig')
    if (child(n, 'candirtrespawn')) game.timers = is('candirtrespawn')
    if (child(n, 'enemiesmove')) game.frozen = !is('enemiesmove')
    w.pic = paint(bitmap, alpha, font, rect, w.lines)
    if (child(n, 'next')) w.next = textOf(child(n, 'next'))
    if (child(n, 'codenext')) tips.pending = textOf(child(n, 'codenext'))
    for (const k of n.kids) {
      if (k.tag !== 'arrow') continue
      const im = picNow(child(k, 'bitmap'))
      if (im) w.arrows.push({ x: num(k, 'x'), y: num(k, 'y'), im })
    }
    const tn = child(n, 'tilenext')
    if (tn) {
      w.next = tn.attrs.next ?? ''
      w.tx = num(tn, 'x')
      w.ty = num(tn, 'y')
    }
    w.open = true
    w.scale = -200
    const fx = child(n, 'soundfx')?.attrs.file
    if (fx) play(fx, volumes.sfx)
    w.voiceFile = child(n, 'voiceover')?.attrs.file ?? ''
    w.spoke = false
    return w
  }
  /** 0x4498f0: false (not drawn) once it has shrunk away */
  update(g: CanvasRenderingContext2D, dt: number, tips: Tips, game: TipGame): boolean {
    if (this.killed) return false
    if (!this.open) {
      this.scale = single(this.scale - dt * 20)
      if (this.scale < 0) return false
    } else {
      this.scale = single(dt * 20 + this.scale)
      if (100 < this.scale) this.scale = 100
      if (0 < this.scale && this.voiceFile && !this.spoke) {
        if (voice.tutorial?.playing) voice.tutorial.stop()
        voice.tutorial = play(this.voiceFile, volumes.voice)
        this.spoke = true
      }
    }
    const gr = game.granny
    if (gr && this.open && this.tx !== -1 && ftol(gr.x * 0.03125) === this.tx && ftol((gr.y - 16) * 0.03125) === this.ty) {
      tips.open(this.next)
      this.open = false
      this.tx = -1
    }
    if (0 < this.scale) {
      const W = this.pic.width,
        H = this.pic.height
      const h = ftol(H * this.scale * single(0.01))
      const w = W * this.scale * single(0.02) <= W ? ftol(W * this.scale * single(0.02)) : W
      const sx = (W >> 1) - Math.trunc(w / 2),
        sy = (H >> 1) - Math.trunc(h / 2)
      if (0 < w && 0 < h) g.drawImage(this.pic, sx, sy, w, h, this.x - this.ox + sx, this.y - this.oy + sy, w, h)
    }
    for (const a of this.arrows) g.drawImage(a.im.el, a.x, a.y)
    return true
  }
}

/** 0x449770: the tip's picture: its bitmap, the lines centred in its rect, then its alpha picture as the alpha */
function paint(bitmap: Img, alpha: Img, font: Font, rect: { x: number; y: number; w: number; h: number }, lines: string[]) {
  const c = document.createElement('canvas')
  c.width = bitmap.w
  c.height = bitmap.h
  const g = c.getContext('2d')!
  g.drawImage(bitmap.el, 0, 0)
  g.font = `${font.h}px "${font.family}"`
  g.textBaseline = 'alphabetic'
  let y = rect.y + ((rect.h >> 1) - Math.trunc((font.h * lines.length) / 2))
  for (const s of lines) {
    g.fillText(s, (rect.w >> 1) - Math.trunc(widthOf(font, s) / 2) + rect.x, y + font.h)
    y += font.h
  }
  // the alpha picture's luminance becomes the alpha
  const a = document.createElement('canvas')
  a.width = c.width
  a.height = c.height
  const ag = a.getContext('2d')!
  ag.drawImage(alpha.el, 0, 0)
  const ad = ag.getImageData(0, 0, a.width, a.height).data
  const img = g.getImageData(0, 0, c.width, c.height)
  for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = ad[i]
  g.putImageData(img, 0, 0)
  return c
}

export class Tips {
  private windows: TipWindow[] = [] // app+0x130
  pending = '' // app+0x10c
  private afterTimeout = '' // app+0x118
  private timedOut = false // app+0x114
  constructor(private game: TipGame) {}
  /** 0x424840: every tip closes (`now`: at once, without shrinking) */
  closeAll(now = false) {
    for (const w of this.windows)
      if (now) w.killed = true
      else w.open = false
  }
  /** 0x4248d0 (a level's own tips) and 0x424750 (by path): the others close, the pending tip is forgotten, and it opens */
  openNode(n: XNode | null) {
    this.closeAll()
    this.pending = ''
    if (!n) return null
    const w = TipWindow.make(n, this, this.game)
    if (w) this.windows.push(w)
    return w
  }
  open(path: string) {
    return this.openNode(node(path))
  }
  /** a level of Granny's Quest starts (0x413150): its own tips, /tips/tutorial/<level number> */
  level(n: number) {
    const own = node('tips/tutorial/' + n)
    for (const k of own?.kids ?? []) this.openNode(k)
  }
  /** every tip's pictures loaded with the game, so a tip opens within the event that opens it, as in the original */
  static async preload() {
    const all: XNode[] = []
    const walk = (k: XNode) => {
      if (child(k, 'bitmap')) all.push(k)
      k.kids.forEach(walk)
    }
    const root = node('tips')
    if (root) walk(root)
    await Promise.all(all.map(k => TipWindow.load(k)))
  }
  /** the app's frame (0x41c380): each tip, at most a tick at a time; one that is done is thrown away */
  update(g: CanvasRenderingContext2D, dt: number) {
    const t = dt <= 1 ? dt : 1
    for (const w of [...this.windows]) if (!w.update(g, t, this, this.game)) this.windows.splice(this.windows.indexOf(w), 1)
  }
  private when(path: string) {
    if (this.game.main && this.pending === path) this.open(this.pending)
  }
  /* ---- the triggers ---- */
  /** 0x425340: a cat was found (`lost`: cats still to find) */
  catFound(lost: number) {
    this.when('/tips/tutorial/1_3')
    if (this.game.main && this.pending === '/tips/tutorial/1_11' && lost === 0) this.open(this.pending)
  }
  /** 0x4253c0 */
  catSaved() {
    this.when('/tips/tutorial/1_4')
  }
  /** 0x425400: the last cat was saved */
  allSaved() {
    if (this.game.main && (this.pending === '/tips/tutorial/1_12' || this.pending === '/tips/tutorial/2_6'))
      this.open(this.pending)
  }
  /** 0x425450: something fell in a hole */
  fell() {
    this.when('/tips/tutorial/2_4')
  }
  /** 0x425490: a hole closed on something */
  squished() {
    this.when('/tips/tutorial/2_5')
  }
  /** 0x425530: the super bonus flower woke */
  superBonus() {
    this.when('/tips/tutorial/1_6')
  }
  /** 0x425570: a hole was dug */
  dug() {
    const p = this.pending
    if (this.game.main && (p === '/tips/tutorial/1_9' || p === '/tips/tutorial/2_3' || p === '/tips/tutorial/2_1')) this.open(p)
  }
  /** 0x4255d0: an item was picked up (after its timing out in the third tutorial, the tip that was up comes back) */
  pickedUp(item: Item) {
    if (this.timedOut) {
      this.timedOut = false
      this.open(this.afterTimeout)
    }
    if (item === Item.WateringCan) this.when('/tips/tutorial/3_2')
  }
  /** 0x425650: a vine grew */
  vine() {
    this.when('/tips/tutorial/3_3')
  }
  /** 0x425690: an item timed out: on the map tutorial3.map (SG1's name: no map of SG2's is called that, so this never
      happens), a tip says so, and the first tip window still there is kept to open again once an item is picked up */
  itemTimedOut() {
    if (this.game.mapName.toLowerCase() !== 'tutorial3.map') return
    const first = this.windows[0]
    const keep = first ? first.name : ''
    const w = this.open('/tips/tutorial/item_timeout')
    if (w && 0 < keep.length) {
      this.afterTimeout = keep
      this.timedOut = true
    }
  }
}
