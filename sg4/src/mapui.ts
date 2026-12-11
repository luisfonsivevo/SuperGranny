/* The maps' object classes: the overmap's zoom into a world (UIMapZoomFX) and its fly-ins of a world or a flair just
   won (UIFlyInFX); a world map's level dots (UILevelDot, UIBigLevelDot its template), the arrow that walks between them
   (UILevelArrow) and their fade-in (UIMapBlendFX). */
import { GameObject } from './engine/objects.ts'
import { parse, type SList } from './sexp.ts'
import { Emitter } from './engine/particles.ts'
import { PositionChunk, SpriteRenderChunk, frameQuad } from './engine/systems.ts'
import { Player, animSet } from './engine/anim.ts'
import { view, texture, type Tex } from './engine/gfx.ts'
import { fonts } from './engine/font.ts'
import { mouse } from './engine/input.ts'
import {
  play,
  play as playSound,
  rand,
  stop,
  isPlaying,
  ownEvent,
  addSample,
  playEvent,
  stopEvent,
  type SoundEvent,
} from './engine/sound.ts'
import { tr } from './engine/strings.ts'
import { UIObject, UIStatic, UIBitmapButton, UILabel, data, code4, frameRect, type UIReceiver } from './ui.ts'
import { adventures, adventure, advLevel, record, world } from './progress.ts'

const f = Math.fround

/** the manager (its message receiver) an object posts its events to */
const man = (o: GameObject) => o.man as unknown as UIReceiver

/** UIMapZoomFX (ctor 0x487cd0, LoadData 0x484c00, update 0x484220, message 0x47d300): its trigger zooms the view in
    on its target over a second (scale 1 to 4.25, the target drawn to the middle as t³) while its zoom object's sprite
    fades in, then sends its event; its outTrigger zooms back out and sends its zoomOutEvent */
export class UIMapZoomFX extends UIObject {
  override readonly cls: string = 'UIMapZoomFX'
  t = 0 // +0x48
  active = false // +0x4c
  trigger = '' // +0x50
  outTrigger = '' // +0x54
  event = '' // +0x58
  base: GameObject | null = null // +0x5c
  zoom: GameObject | null = null // +0x60
  tx = 0 // +0x64
  ty = 0 // +0x68
  out = false // +0x6c
  zoomOutEvent = '' // +0x70
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'trigger') this.trigger = code4(c.str())
      else if (k === 'outTrigger') this.outTrigger = code4(c.str())
      else if (k === 'target') {
        this.tx = c.num()
        this.ty = c.num()
      } else if (k === 'base') this.base = this.man.byId(code4(c.str())) ?? null
      else if (k === 'zoom') this.zoom = this.man.byId(code4(c.str())) ?? null
      else if (k === 'event') this.event = code4(c.str())
      else if (k === 'zoomOutEvent') this.zoomOutEvent = code4(c.str())
    }
  }
  override message(code: string) {
    if (code === this.trigger) {
      this.t = 0
      this.active = true
      this.out = false
      play('map_zoom')
    } else if (code === this.outTrigger) {
      this.t = 0
      this.active = true
      this.out = true
    }
  }
  override update(dt: number) {
    if (!this.active) return true
    this.t = f(dt + this.t)
    if (1 < this.t) {
      this.t = 1
      if (this.out) {
        this.post(man(this), this.zoomOutEvent)
        this.active = false
        return true
      }
      this.post(man(this), this.event)
    }
    const s = this.zoom?.chunk<SpriteRenderChunk>('SPRT')
    const scale = f(this.out ? 4.25 - this.t * 3.25 : this.t * 3.25 + 1)
    const u = this.out ? f(1 - this.t) : this.t
    const p = f(Math.pow(u, 3))
    // T(-target) S(scale) T(target) T((400 - tx) p, (300 - ty) p)
    const ex = f(f((400 - this.tx) * p) + f(this.tx - f(scale * this.tx)))
    const ey = f(f((300 - this.ty) * p) + f(this.ty - f(scale * this.ty)))
    view.m = [scale, 0, 0, scale, ex, ey]
    if (s) s.alpha = u
    return true
  }
}

/** UIFlyInFX (ctor 0x423550, LoadData 0x486a90, update 0x484520, message 0x47d420): ZOEn flies its object in, ZOFn its
    flair n: from its startPos, four times as big, unseen and over all (zOrder 50), each update a zoomSpeed * dt part
    of the way to where it is, its size and its alpha; within 0.1 of it, or after 5 seconds, it is there, and its
    event is sent (ENDW for an object, ENDF for a flair, without one) */
export class UIFlyInFX extends UIObject {
  override readonly cls: string = 'UIFlyInFX'
  t = -1 // +0x48
  objects: GameObject[] = [] // +0x4c
  flairs: GameObject[] = [] // +0x5c
  speed = 1.3 // +0x68
  prepared = false // +0x6c
  flair = -1 // +0x70
  sx = 400 // +0x74
  sy = 300 // +0x78
  event = '' // +0x7c
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'object') {
        const o = this.man.byId(code4(c.str()))
        if (o) this.objects.push(o)
      } else if (k === 'flair') {
        const o = this.man.byId(code4(c.str()))
        if (o) this.flairs.push(o)
      } else if (k === 'zoomSpeed') this.speed = c.num()
      else if (k === 'startPos') {
        this.sx = c.num()
        this.sy = c.num()
      } else if (k === 'event') this.event = code4(c.str())
    }
  }
  override message(code: string) {
    const n = /^ZOE([1-6])$/.exec(code)
    if (n) {
      this.flair = -1
      this.t = 0
      return
    }
    const fl = /^ZOF([1-4])$/.exec(code)
    if (fl) {
      this.t = 0
      this.flair = +fl[1] - 1
    }
  }
  private sprite1(o: GameObject) {
    return o.chunk<SpriteRenderChunk>('SPRT', '   1') ?? o.chunk<SpriteRenderChunk>('SPRT')!
  }
  override update(dt: number) {
    if (!(this.t >= 0)) return true
    if (this.flair >= 0) this.objects = this.flairs[this.flair] ? [this.flairs[this.flair]] : []
    if (!this.prepared) {
      for (const o of this.objects) {
        const p = o.chunk<PositionChunk>('POSI')!
        const s = this.sprite1(o)
        s.scale = 4
        s.z = 50
        s.alpha = 0
        const fr = s.anim.anim()?.frames[0]
        // 0x484520 takes the right and bottom of the frame's rectangle (0x476430) as its size
        const w = fr ? frameRect(fr).x1 : 0,
          h = fr ? frameRect(fr).y1 : 0
        p.x = f(this.sx - w * 0.5 * 4)
        p.y = f(this.sy - h * 0.5 * 4)
      }
      this.prepared = true
    }
    const first = this.objects[0]?.chunk<PositionChunk>('POSI')
    const dx = first ? f(first.x - first.x0) : 0,
      dy = first ? f(first.y - first.y0) : 0
    const d = first ? f(Math.sqrt(f(dx * dx + dy * dy))) : 0
    if (d < f(0.1) || 5 < this.t) {
      for (const o of this.objects) {
        const p = o.chunk<PositionChunk>('POSI')!
        const s = this.sprite1(o)
        s.alpha = 1
        s.scale = 1
        s.z = s.z0
        p.x = p.x0
        p.y = p.y0
      }
      this.post(man(this), this.event || (this.flair < 0 ? 'ENDW' : 'ENDF'))
      this.prepared = false
      this.t = -1
      return true
    }
    for (const o of this.objects) {
      const p = o.chunk<PositionChunk>('POSI')!
      const s = this.sprite1(o)
      const k = this.speed
      const ddx = f(p.x0 - p.x),
        ddy = f(p.y0 - p.y)
      p.x = f(f(f(ddx * k) * dt) + p.x)
      p.y = f(f(f(k * ddy) * dt) + p.y)
      s.scale = f((s.scale0 - s.scale) * k * dt + s.scale)
      s.alpha = f((1 - s.alpha) * k * dt + s.alpha)
    }
    this.t = f(dt + this.t)
    return true
  }
}

/** UILevelArrow (ctor 0x422a20, LoadData 0x481dd0, update 0x485390): the world map's pointer at a level. The level
    dots tell it where they are (+0x68) and who they are (+0x74); sent to a level it walks the levels' paths there
    (0x4889c0: the shortest by the levels each unlocks or is unlocked by), a second a level; pathFile is the path's
    texture, drawn by the dots */
export class UILevelArrow extends UIStatic {
  override readonly cls: string = 'UILevelArrow'
  level = 1 // +0x60: where it is going
  at = 1 // +0x64: the level it last set out for
  positions = new Map<number, { x: number; y: number }>() // +0x68
  dots = new Map<number, GameObject>() // +0x74
  path: number[] = [] // +0x80
  queue: number[] = [] // +0x8c
  timer = -1 // +0x98
  step = 1 // +0x9c
  fx = 0 // +0xa0
  fy = 0 // +0xa4
  tox = 0 // +0xa8
  toy = 0 // +0xac
  pathTex: Tex | null = null // +0xb0
  pending: Promise<unknown>[] = []
  override loadData(l: SList | null) {
    super.loadData(l)
    this.level = 1
    this.at = 1
    for (const [k, c] of data(l))
      if (k === 'pathFile') {
        const file = c.str()
        this.pending.push(texture(file).then(t => (this.pathTex = t)))
      }
  }
  /** 0x4849a0: a level's place, made (0, 0) when missing */
  place(n: number) {
    let p = this.positions.get(n)
    if (!p) this.positions.set(n, (p = { x: 0, y: 0 }))
    return p
  }
  /** 0x4852e0: at level `n` at once */
  setLevel(n: number) {
    this.level = n
    this.at = n
    const p = this.pos()!
    const q = this.place(n)
    p.x = q.x
    p.y = q.y
    this.tox = this.fx = q.x
    this.toy = this.fy = q.y
    this.timer = -1
    this.queue = []
  }
  /** 0x489330: off to level `n` when there is a way */
  walkTo(n: number) {
    if (!this.findPath(this.at, n)) return
    this.level = n
    this.queue = [...this.path]
  }
  /** 0x4889c0: breadth first from `from` (each level's unlocks, then the levels unlocking it) to `to`: the path
      (`to` last, `from` not in it) */
  findPath(from: number, to: number) {
    if (from === to) {
      this.path = []
      return true
    }
    const a = adventures[adventure]
    const came = new Map<number, number>()
    const q: [number, number][] = [[from, -1]]
    while (q.length) {
      const [n, by] = q.shift()!
      if (came.has(n)) continue
      came.set(n, by)
      if (n === to) {
        const path: number[] = []
        for (let k = to; k !== from; k = came.get(k)!) path.unshift(k)
        this.path = path
        return true
      }
      const l = advLevel(a, n)
      for (const u of l.unlocks) q.push([u, n])
      for (const u of l.unlockedBy) q.push([u, n])
    }
    return false
  }
  override update(dt: number) {
    const p = this.pos()!
    this.timer = f(this.timer - dt)
    if (this.timer < 0 && this.queue.length) {
      this.fx = p.x
      this.fy = p.y
      this.at = this.queue[0]
      const q = this.place(this.queue[0])
      this.tox = q.x
      this.toy = q.y
      this.queue.shift()
      this.timer = this.step
      return true
    }
    if (this.timer <= 0) stop('pathicon_move')
    else {
      const k = f(1 - this.timer / this.step)
      const dx = f(this.tox - this.fx),
        dy = f(this.toy - this.fy)
      p.x = f(f(dx * k) + this.fx)
      p.y = f(this.fy + f(k * dy))
      if (!isPlaying('pathicon_move')) play('pathicon_move')
    }
    return true
  }
}

/** UILevelDot (ctor 0x4227a0, LoadData 0x481c40, update 0x487e80, its paths 0x488620, its window 0x47e9f0, message
    0x489380): a level on the world map: (l n) its level, (start) the first (its level opened, the arrow there).
    Locked, unlocked or completed (its animations); with the mouse over it, a window of the level's name, state, best
    score and souvenirs. A click on an open level sends the arrow there, or, with the arrow there, STLV. */
export class UILevelDot extends UIBitmapButton {
  override readonly cls: string = 'UILevelDot'
  override drawsPre = true
  override drawsOwn = true
  level = 0 // +0x2ec
  start = false // +0x2f0
  over = false // +0x2f1
  lines: string[] = [] // +0x2f4
  stat = new Player() // +0x1ec: gfx/interface/maps/stat_window.ani
  icon = new Player() // +0x26c: gfx/interface/hud_ico.ani
  pending: Promise<unknown>[] = [
    animSet('gfx/interface/maps/stat_window.ani').then(s => this.stat.setFile(s)),
    animSet('gfx/interface/hud_ico.ani').then(s => this.icon.setFile(s)),
  ]
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) {
      if (k === 'l') this.level = Math.trunc(c.num())
      else if (k === 'start') {
        record(this.level).open = true
        this.start = true
      }
    }
  }
  private arrow() {
    return (this.man.byId('ARRW') as UILevelArrow | undefined) ?? null
  }
  override update(dt: number) {
    const arrow = this.arrow()
    const p = this.pos()!
    if (arrow) {
      const q = arrow.place(this.level)
      q.x = p.x
      q.y = p.y
      if (arrow.dots.get(this.level) !== this) {
        arrow.dots.set(this.level, this)
        if (this.start) arrow.setLevel(this.level)
      }
    }
    this.icon.play('colectible_' + world, true, true)
    const adv = advLevel(adventures[adventure], this.level)
    let fresh = false
    if (!this.coli()!.hit()) this.over = false
    else {
      if (!this.over) {
        this.lines = [adv.name]
        fresh = true
      }
      this.over = true
    }
    const s = this.sprite()!
    const r = record(this.level)
    const state = r.done ? 'completed' : r.open ? 'unlocked' : 'locked'
    s.anim.play(state, true, true)
    if (fresh) {
      this.lines.push(tr(r.done ? 'Completed' : r.open ? 'Unlocked' : 'Locked'))
      this.lines.push(tr('Best score: ') + (r.bonus + r.points))
      this.lines.push(tr('Souvenirs: ') + r.collectibles + '/' + adv.collectibles)
    }
    return super.update(dt)
  }
  /** 0x488620: the paths to the levels it unlocks, under the sprites (View.tsx: Paths) */
  override preDraw() {
    this.icon.play('colectible_0' + (world + 1), true, true)
    this.icon.update(0)
  }
  /** each path it draws: the path texture along the way to a level it unlocks, its middle at (x, y), `len` long,
      turned by `rot` radians, 32 high, a texture's width every 128 (0x412fb0) */
  paths() {
    const arrow = this.arrow()
    const out: { tex: Tex; x: number; y: number; len: number; rot: number; alpha: number }[] = []
    if (!arrow) return out
    const me = arrow.place(this.level)
    const alpha = this.sprite()!.alpha
    for (const u of advLevel(adventures[adventure], this.level).unlocks) {
      const o = arrow.positions.get(u)
      if (!o || !arrow.pathTex) continue
      const dx = f(o.x - me.x),
        dy = f(o.y - me.y)
      const len = f(Math.sqrt(f(dx * dx + dy * dy)))
      if (len === 0 || alpha <= 0) continue
      out.push({ tex: arrow.pathTex, x: f((o.x + me.x) * 0.5), y: f(0.5 * (o.y + me.y)), len, rot: Math.atan2(dy, dx), alpha })
    }
    return out
  }
  /** 0x47e9f0: the window while the mouse is over it, at the mouse (kept on the screen): its frame, its lines (each
      with its left and top) and the souvenir icon (View.tsx: LevelWindow) */
  window() {
    if (!this.over) return null
    let x = mouse.x,
      y = mouse.y
    if (800 < x + 200) x -= 200
    if (600 < y + 113) y -= 113
    const font = fonts.main
    return {
      frame: frameQuad(this.stat, x, y, 0, 1, 1, 1, 0, 0xffffff),
      lines: this.lines.map((t, i) => ({
        s: t,
        x: (i === this.lines.length - 1 ? 60 : Math.floor((166 - font.width(t, 1)) * 0.5 + 34)) + x,
        y: i * 20 + y + 32,
      })),
      icon: frameQuad(this.icon, x + 28, (this.lines.length - 1) * 16 + y + 35, 0, 1, 1, 1, 0, 0xffffff),
    }
  }
  override message(code: string, param: unknown) {
    if (code !== 'LMBD' || param !== 'PRES') return
    const arrow = this.arrow()
    if (!arrow) return
    if (!this.coli()!.hit() || !record(this.level).open) return
    if (arrow.level === this.level) this.post(man(this), 'STLV', this.level)
    else arrow.walkTo(this.level)
  }
}

/** UIMapBlendFX (ctor 0x487db0, update 0x4851d0): the arrow and the dots faded in over a quarter second, then gone */
export class UIMapBlendFX extends UIObject {
  override readonly cls: string = 'UIMapBlendFX'
  t = 0.25 // +0x48
  override update(dt: number) {
    this.t = f(this.t - dt)
    const arrow = this.man.byId('ARRW') as UILevelArrow | undefined
    const a = f(1 - this.t * 4)
    if (arrow) {
      const s = arrow.chunk<SpriteRenderChunk>('SPRT')!
      s.alpha = Math.min(a, 1)
      for (const d of arrow.dots.values()) d.chunk<SpriteRenderChunk>('SPRT')!.alpha = Math.min(a, 1)
    }
    return !(this.t <= 0)
  }
}

/** UIDecoredLabel (ctor 0x422130, LoadData 0x481710, update 0x47f8b0, draw 0x47cfa0; UITutorial and UICutscene its
    templates): a fading label in gfx/interface/cutscene_frame.jpg's frame (24 a side), drawn first. The frame comes
    0.3 seconds before the text, from a fifth of its width to all of it, and goes 0.3 seconds after it; its
    soundFile starts when the text has faded in. SKIP finishes it (its sound stopped, never to start). */
export class UIDecoredLabel extends UILabel {
  override readonly cls: string = 'UIDecoredLabel'
  frame: Tex | null = null // +0x68
  voice: SoundEvent = ownEvent() // +0x74
  done = false // +0x8c
  pending: Promise<unknown>[] = [texture('gfx/interface/cutscene_frame.jpg').then(t => (this.frame = t))]
  override drawsOwn = true
  constructor() {
    super()
    this.drawFirst = true
  }
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) if (k === 'soundFile') this.pending.push(addSample(this.voice, c.str(), 1))
  }
  override update(dt: number) {
    const before = this.t
    const r = super.update(dt)
    const shown = this.fadeInTime + this.fadeInStart
    if (before <= shown && shown < this.t && !this.done) playEvent(this.voice)
    return r
  }
  /** 0x422260: its voice stopped when it goes (a tutorial's next tip loaded over it, a cutscene left) */
  override destroyed() {
    stopEvent(this.voice)
  }
  /** 0x47d200 */
  finish() {
    stopEvent(this.voice)
    this.done = true
  }
  /** the frame's alpha: rising over the 0.3 seconds before the fade in, 1 through the fades, falling over the 0.3
      after the fade out, else the text's (`exact`: the second test's 0.3 as a double) */
  private frameAlpha(textAlpha: number, exact: boolean) {
    const t = this.t,
      fis = this.fadeInStart,
      fos = this.fadeOutStart
    const k = 0.30000001192092896
    const a = fis - k
    if (a < t && t < fis) return f((t - a) / k)
    if ((fis <= t && t <= this.fadeInTime + fis) || (fos <= t && t <= this.fadeOutTime + fos)) return 1
    const b = this.fadeOutTime + fos
    if (!(t < b) && t <= b + (exact ? 0.3 : k)) return f(1 - (t - b) / k)
    return textAlpha
  }
  /** 0x47cfa0: the frame round its text (gfx/interface/cutscene_frame.jpg's 24-pixel corners at their size, its edges
      and middle stretched round w x h, 0x413c40), its top left at (x, y) (View.tsx: DecoredFrame) */
  frameBox() {
    const tx = this.text()!,
      p = this.pos()!
    if (!this.frame) return null
    const a1 = this.frameAlpha(tx.alpha, false)
    const a2 = this.frameAlpha(tx.alpha, true)
    const w = tx.width
    const h = tx.lines().length * tx.scale * tx.font.height
    const x = f(f(p.x - 24) + f(f(w * 0.4) * f(1 - a1)))
    const y = f(p.y - 24)
    const cw = f(f(f(w * 0.2) + f(f(w * 0.8) * a1)) + 24)
    return { tex: this.frame, x, y, w: cw, h, alpha: a2 }
  }
}

/** UIBonusFX (ctor 0x4236d0, LoadData 0x486f60, update 0x47ef80): its objects pulse once over its time, their alpha
    4k(1 - k) and their size from minScale towards maxScale by it; then it is gone */
export class UIBonusFX extends UIObject {
  override readonly cls: string = 'UIBonusFX'
  started = false // +0x48
  t = 0 // +0x4c
  objects: GameObject[] = [] // +0x50
  minScale = 0.9 // +0x5c
  maxScale = 1.1 // +0x60
  time = 2 // +0x64
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'object') {
        const o = this.man.byId(code4(c.str()))
        if (o) this.objects.push(o)
      } else if (k === 'minScale') this.minScale = c.num()
      else if (k === 'maxScale') this.maxScale = c.num()
      else if (k === 'time') this.time = c.num()
    }
  }
  override update(dt: number) {
    if (this.time < this.t) return false
    if (!this.started) {
      for (const o of this.objects) {
        const s = o.chunk<SpriteRenderChunk>('SPRT')!
        s.scale = this.minScale
        s.alpha = 0
      }
      this.started = true
    }
    const k = f(this.t / this.time)
    const a = f((1 - k) * 4 * k)
    for (const o of this.objects) {
      const s = o.chunk<SpriteRenderChunk>('SPRT')!
      s.alpha = a
      s.scale = f((this.maxScale - this.minScale) * a + this.minScale)
    }
    this.t = f(dt + this.t)
    return true
  }
}

/** UIShiftBkgFX (LoadData 0x4866c0, update 0x47eef0): its backObj starts 800 to the right (its panelObj 500) and
    slides back, each update five times the time of the way; after 5 seconds it is gone */
const PANEL = 500
export class UIShiftBkgFX extends UIObject {
  override readonly cls: string = 'UIShiftBkgFX'
  t = 0 // +0x48
  objects: GameObject[] = [] // +0x4c
  override loadData(l: SList | null) {
    for (const [k, c] of data(l))
      if (k === 'backObj') {
        const o = this.man.byId(code4(c.str()))
        if (o) {
          this.objects.push(o)
          const p = o.chunk<PositionChunk>('POSI')!
          p.x = f(p.x + 800)
        }
      } else if (k === 'panelObj') {
        const o = this.man.byId(code4(c.str()))
        if (o) {
          this.objects.push(o)
          const p = o.chunk<PositionChunk>('POSI')!
          p.x = f(p.x + PANEL)
        }
      }
  }
  override update(dt: number) {
    if (5 < this.t) return false
    for (const o of this.objects) {
      const p = o.chunk<PositionChunk>('POSI')!
      p.x = f((p.x0 - p.x) * 5 * dt + p.x)
    }
    this.t = f(dt + this.t)
    return true
  }
}

/** the time added to the first firework's wait (DAT_0053a56c): none for the game's first fireworks, a second for
    all after */
let fireworksLag = 0
/** UIFireworksFX (ctor 0x423990, LoadData 0x47d8a0, update 0x47dd30, draw 0x47d460): twelve emitters: particles1,
    particles2, particles3 and the first of five particles4 the bursts (slots 0..3), the other four particles4 their
    second bursts, four particles5 the rockets. A firework, a second in and then every 0.3 to 0.5 seconds for the
    first four (after them timeGap times 0.75 to 1.25), at a random place (150..650, 150..450), in the slot of its
    number (after four, a random slot): its rocket rises 200 a second from 100 below for 0.25 seconds, then it bursts
    (its scales 0.4..0.9 and 0.3..0.9) till half a second in ("fireworks") */
export class UIFireworksFX extends UIObject {
  override readonly cls: string = 'UIFireworksFX'
  override drawsOwn = true
  em: Emitter[] = Array.from({ length: 12 }, () => new Emitter()) // +0x5c
  t = 0 // +0x48
  wait = 1 // +0x4c
  burst = 0 // +0x50
  rise = 0 // +0x58
  ys = [0, 0, 0, 0] // +0x4dcc
  n4 = 0 // +0x4ddc
  timeGap = 2 // +0x4de0
  slot = 0 // +0x4de4
  count = 0 // +0x4de8
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      const load = (i: number[]) => {
        const file = parse(c.str())
        for (const n of i) this.em[n].load(file)
      }
      if (k === 'particles1') load([0])
      else if (k === 'particles2') load([1])
      else if (k === 'particles3') load([2])
      else if (k === 'particles4') load([3, 4, 5, 6, 7])
      else if (k === 'particles5') load([8, 9, 10, 11])
      else if (k === 'timeGap') this.timeGap = c.num()
    }
    for (const e of this.em) e.active = false
  }
  override update(dt: number) {
    this.t = f(dt + this.t)
    if (0 < this.wait) {
      this.wait = f(this.wait - dt)
      if (this.wait < 0) {
        this.slot = 3 < this.count ? rand() & 3 : this.count
        const x = f((rand() % 500) + 150)
        const y = f((rand() % 300) + 150)
        let r = f((rand() % 10) * 0.10000000149011612)
        const a = this.em[this.slot]
        a.x = x
        a.y = y
        a.flag = true
        a.scale = r > 0.4000000059604645 ? r : 0.4000000059604645
        r = f((rand() % 10) * 0.10000000149011612)
        const b = this.em[this.slot + 4]
        b.y = y
        b.x = x
        b.flag = true
        b.scale = r > 0.30000001192092896 ? r : 0.30000001192092896
        const c = this.em[this.slot + 8]
        const ry = f(y + 100)
        c.x = x
        c.flag = true
        c.y = ry
        this.ys[this.slot] = ry
        c.active = true
        this.burst = 0.5
        this.n4 = 4
        this.rise = 0.25
        // one rounding: ((rand / 32767) * 0.5 + 0.75) times 0.4 (or timeGap), the lag added
        const k = (rand() / 32767) * 0.5 + 0.75
        this.wait = f((this.count < 4 ? k * 0.4 : k * this.timeGap) + fireworksLag)
        fireworksLag = 1
        playSound('fireworks')
        this.count++
      }
    }
    const s = this.slot
    if (this.burst <= 0) {
      this.em[s].active = false
      this.em[s + 4].active = false
      this.em[s + 8].active = false
    } else {
      this.burst = f(this.burst - dt)
      for (let i = 0; i < 4; i++) {
        const r = this.em[8 + i]
        r.active = s === i
        r.y = this.ys[i]
        r.flag = true
      }
      if (this.rise <= 0) for (let i = 0; i < 12; i++) this.em[i].active = s === i % 4
      else this.rise = f(this.rise - dt)
    }
    const up = f(200 * dt)
    for (let i = 0; i < 4; i++) this.ys[i] = f(this.ys[i] - up)
    for (const e of this.em) e.update(dt)
    return true
  }
  /* 0x47d460 draws its emitters in turn (View.tsx: Particles) */
}

export const MAP_CLASSES: Record<string, new () => GameObject> = {
  UIMapZoomFX,
  UIFlyInFX,
  UILevelArrow,
  UILevelDot,
  UIMapBlendFX,
  UIDecoredLabel,
  UIBonusFX,
  UIShiftBkgFX,
  UIFireworksFX,
}
