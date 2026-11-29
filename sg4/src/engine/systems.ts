/* The systems a menu's objects use (0x45ce40 adds them in this order): KEYB, POSI, COLI, SPRT, TEXT, MSGS. A system
   updates each frame (its vtable +4) in that order, before the objects; it draws in the frame's phases: +8 before
   the frame (SPRT sorts its sprites, then draws those marked preRender), +0x10 the frame (SPRT the other sprites, then
   TEXT all texts) and +0xc after it (SPRT the postRender sprites: drawn after EndScene, so never seen). */
import { Chunk, System, type GameObject } from './objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { animSet, Player, type AnimSet } from './anim.ts'
import { fonts, type Font } from './font.ts'
import { quad } from './gfx.ts'
import { down, keys, mouse, pressed } from './input.ts'
import { tr } from './strings.ts'
import { rand } from './sound.ts'

/** a message receiver (MessageReceiver: its vtable 0) */
export type Receiver = { message(code: string, param: unknown, from?: unknown): void | Promise<void> }

/** each entry of a chunk's list after its name (and id word): its sub-lists, as the game walks them */
function* entries(l: SList): Generator<[string, Cur]> {
  for (let i = 1; i < l.length; i++) {
    const e = l[i]
    if (Array.isArray(e) && e.length && typeof e[0] === 'string') yield [e[0], new Cur(e)]
  }
}

/* ---- POSI (PositionChunk, init 0x4618c0) ---- */
export class PositionChunk extends Chunk {
  x0 = 0 // +0x20: where the last init put it
  y0 = 0 // +0x24
  x = 0 // +0x28
  y = 0 // +0x2c
  rot = 0 // +0x30, degrees
  override init(l: SList) {
    for (const [k, c] of entries(l)) {
      if (k === 'position') {
        this.x = c.num()
        this.y = c.num()
      } else if (k === 'rotation') this.rot = c.num()
    }
    this.x0 = this.x
    this.y0 = this.y
  }
}
export class PositionSystem extends System {
  constructor() {
    super('POSI')
  }
  make() {
    return new PositionChunk()
  }
}

/* ---- COLI (CollisionChunk, init 0x431be0). The menus use its box: left, right, top, bottom about the position. ---- */
export class CollisionChunk extends Chunk {
  pos!: PositionChunk // +0x24
  disabled = false // +0x20
  collides = false // +0x2c
  othersCollide = false // +0x2d
  left = 0 // +0x44 (and +0x54)
  right = 0 // +0x48
  top = 0 // +0x4c
  bottom = 0 // +0x50
  flags: Record<string, boolean> = {}
  override init(l: SList) {
    for (const [k, c] of entries(l)) {
      if (k === 'collides') this.collides = Math.trunc(c.num()) !== 0
      else if (k === 'othersCollide') this.othersCollide = Math.trunc(c.num()) !== 0
      else if (k === 'left') this.left = c.num()
      else if (k === 'right') this.right = c.num()
      else if (k === 'top') this.top = c.num()
      else if (k === 'bottom') this.bottom = c.num()
      else if (
        ['canFall', 'canClimb', 'canMonkeyWalk', 'canClimbOn', 'canMonkeyWalkOn', 'solid', 'canDigUnder', 'helper'].includes(k)
      )
        this.flags[k] = Math.trunc(c.num()) !== 0
    }
    this.disabled = false
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
  /** 0x431ae0: the point in its box */
  contains(x: number, y: number) {
    if (this.disabled) return false
    const p = this.pos
    return this.left + p.x <= x && x <= this.right + p.x && this.top + p.y <= y && y <= this.bottom + p.y
  }
}
export class CollisionsSystem extends System {
  constructor() {
    super('COLI', ['POSI'])
  }
  make() {
    return new CollisionChunk()
  }
}

/* ---- KEYB (KeyboardChunk; the system 0x44ae20, its update 0x44aad0). Each update the system sends its receivers
   (the menu, then each KEYB chunk's object) the mouse buttons and keys: LMBD while the left button is down (the
   parameter PRES the step it went down), RMBD the same for the right; LMBU and RMBU the step one comes up; and each key
   that is down, by its virtual-key code, PRES the step it went down. A chunk passes a key on (0x44ad90) translated by
   its key map, and only LMBD unless it is enabled (its init enables it). ---- */
export class KeyboardChunk extends Chunk {
  enabled = false // +0x30
  map = new Map<string, string>()
  override init() {
    this.enabled = true
  }
}
export class KeyboardSystem extends System {
  receivers: Receiver[] = [] // +0x24
  constructor() {
    super('KEYB')
  }
  make() {
    return new KeyboardChunk()
  }
  override add(c: Chunk) {
    super.add(c)
    const k = c as KeyboardChunk
    this.receivers.push({
      message: (code, param, from) => {
        if (!k.enabled && code !== 'LMBD') return
        return k.obj.message(k.map.get(code) ?? code, param, from)
      },
    })
    ;(k as unknown as { rcv: Receiver }).rcv = this.receivers[this.receivers.length - 1]
  }
  override remove(c: Chunk) {
    super.remove(c)
    const r = (c as unknown as { rcv?: Receiver }).rcv
    const i = r ? this.receivers.indexOf(r) : -1
    if (i >= 0) this.receivers.splice(i, 1)
  }
  override async update() {
    const send = async (code: string, param: string) => {
      for (const r of [...this.receivers]) await r.message(code, param, this)
    }
    if (mouse.lDown) await send('LMBD', mouse.lPressed ? 'PRES' : '')
    if (mouse.rDown) await send('RMBD', mouse.rPressed ? 'PRES' : '')
    if (mouse.lUp) await send('LMBU', '')
    if (mouse.rUp) await send('RMBU', '')
    for (let k = 0; k < 256; k++) if (down(k)) await send(String(k), pressed(k) ? 'PRES' : '')
  }
}
/** a key's message code (the game's codes are ints: a key is its virtual-key number) */
export const keyCode = (vk: number) => String(vk)
export { keys }

/* ---- MSGS (MessageSystem; post 0x42f660, update 0x434e00): messages queued, sent at its update in order. ---- */
export class MessageSystem extends System {
  queue: { to: Receiver; code: string; param: unknown }[] = []
  constructor() {
    super('MSGS')
  }
  make(): Chunk {
    throw new Error('MessageSystem has no chunks')
  }
  post(to: Receiver, code: string, param: unknown = 0) {
    this.queue.push({ to, code, param })
  }
  override async update() {
    while (this.queue.length) {
      const m = this.queue.shift()!
      await m.to.message(m.code, m.param, this)
    }
  }
}

/* ---- render chunks (RenderChunk: ctor 0x472ff0, init 0x46fbb0) ---- */
abstract class RenderChunk extends Chunk {
  pos!: PositionChunk // +0x20
  preRender = false // +0x24
  postRender = false // +0x25
  alpha = 1 // +0x28
  alpha0 = 1 // +0x2c: as the file set it
  z = 0 // +0x30
  z0 = 0 // +0x34
  scale = 1 // +0x38
  scale0 = 1 // +0x3c
  visible = true // +0x40
  delay = -1 // +0x44
  initBase(l: SList) {
    for (const [k, c] of entries(l)) {
      if (k === 'alpha') this.alpha = this.alpha0 = c.num()
      else if (k === 'zOrder') this.z = this.z0 = c.num()
      else if (k === 'scale') this.scale = this.scale0 = c.num()
      else if (k === 'preRender') this.preRender = Math.trunc(c.num()) !== 0
      else if (k === 'postRender') this.postRender = Math.trunc(c.num()) !== 0
    }
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
}

/* SPRT (SpriteRenderChunk: ctor 0x473060, init 0x473f50, update 0x46f5e0, draw 0x470590 then 0x475510) */
export class SpriteRenderChunk extends RenderChunk {
  visualName = '' // +0x48: a level's visual (the system's table) in place of a file
  anim = new Player() // +0x4c
  shiftX = 0 // +0xcc
  shiftY = 0 // +0xd0
  cropScale = 1 // +0xf4
  cropStart = 0 // +0xf8
  blending = 0 // +0xfc: 1 additive
  color = 0xffffff // +0x100
  alphaBlend = true // +0x104
  pending: Promise<unknown>[] = []
  override init(l: SList) {
    this.initBase(l)
    const rfiles: string[] = []
    for (let i = 1; i < l.length; i++) {
      const e = l[i]
      if (!Array.isArray(e) || !e.length) continue
      if (typeof e[0] !== 'string') continue
      const c = new Cur(e)
      const k = e[0]
      if (k === 'visualName') this.visualName = c.str().slice(0, 4)
      else if (k === 'file') this.setFile(c.str())
      else if (k === 'rfile') rfiles.push(c.str())
      else if (k === 'animName') {
        const n = c.str()
        this.when(() => this.anim.play(n, true, false))
      } else if (k === 'shift') {
        this.shiftX = c.num()
        this.shiftY = c.num()
      } else if (k === 'blending') this.blending = Math.trunc(c.num())
      else if (k === 'alphaBlend') this.alphaBlend = Math.trunc(c.num()) !== 0
    }
    if (rfiles.length) this.setFile(rfiles[rand() % rfiles.length])
  }
  /* an .ani is read when named (0x47b880); here its textures load first, so what is done to its animation waits for it */
  private chain: Promise<unknown> = Promise.resolve()
  setFile(f: string) {
    const p = animSet(f)
    this.chain = this.chain.then(() => p).then(s => this.anim.setFile(s as AnimSet))
    this.pending.push(this.chain)
  }
  when(f: () => void) {
    this.chain = this.chain.then(f)
    this.pending.push(this.chain)
  }
  override update(dt: number) {
    if (this.delay > 0) {
      this.visible = false
      this.delay -= dt
      if (this.delay <= 0) {
        this.visible = true
        this.anim.update(dt)
      }
    }
    this.anim.update(dt)
  }
  draw() {
    let x = this.pos.x + this.shiftX,
      y = this.pos.y + this.shiftY
    if (this.scale === 1) {
      x = Math.floor(x)
      y = Math.floor(y)
    }
    drawFrame(this.anim, x, y, this.pos.rot, this.alpha, this.scale, this.cropScale, this.cropStart, this.color, {
      blend: !this.alphaBlend ? 'opaque' : this.blending === 1 ? 'add' : 'normal',
    })
  }
}

/** 0x475510: an animation's current frame at (x, y). The crop: the frame's texture coordinates from its left plus
    `start` of its width to its right edge times `scale`, drawn `scale` (1 - `start`) of its width wide from `start` of
    its width right of where it would be (with the frames of the game's files, which start at their texture's left,
    that is its part from `start` to `scale` of its width) */
export function drawFrame(
  a: Player,
  x: number,
  y: number,
  rot: number,
  alpha: number,
  scale: number,
  cropScale: number,
  cropStart: number,
  color: number,
  o: { blend: 'normal' | 'add' | 'opaque' } = { blend: 'normal' },
) {
  const f = a.current()
  if (!f || !f.tex) return
  const sx0 = f.sx + cropStart * f.w,
    sx1 = (f.sx + f.w) * cropScale
  quad(
    f.tex,
    sx0,
    f.sy,
    sx1 - sx0,
    f.h,
    x + cropStart * f.w,
    y,
    f.px,
    f.py,
    scale,
    rot,
    alpha,
    color & 0xffffff,
    o.blend,
    cropScale * f.w * (1 - cropStart),
  )
}

export class SpriteRenderSystem extends System {
  constructor() {
    super('SPRT', ['POSI'])
  }
  make() {
    return new SpriteRenderChunk()
  }
  override update(dt: number) {
    for (const c of this.chunks) c.update(dt)
  }
  /** +8 (0x473ed0): the sprites sorted by zOrder (a stable merge sort), then the preRender ones drawn */
  preDraw() {
    sortZ(this.chunks as SpriteRenderChunk[], c => c.z)
    for (const c of this.chunks as SpriteRenderChunk[]) if (c.visible && c.preRender) c.draw()
  }
  /** +0x10 (0x470440) */
  override draw() {
    for (const c of this.chunks as SpriteRenderChunk[]) if (c.visible && !c.preRender && !c.postRender) c.draw()
  }
}

/** std::list::sort: stable, ascending */
export function sortZ<T>(l: T[], z: (t: T) => number) {
  const s = l.map((c, i) => ({ c, i })).sort((a, b) => z(a.c) - z(b.c) || a.i - b.i)
  for (let i = 0; i < s.length; i++) l[i] = s[i].c
}

/* TEXT (TextRenderChunk: ctor 0x473600, init 0x4719b0, the system's draw 0x474560) */
export class TextRenderChunk extends Chunk {
  pos!: PositionChunk // +0x20
  width = -1 // +0x40: wrapped at this width when not negative
  shiftX = 0 // +0x44
  shiftY = 0 // +0x48
  z = 0 // +0x4c
  font: Font = fonts.main // +0x50
  text = '' // +0x54
  visible = true // +0x287c
  extra = 0 // +0x2880: added to the width a centred text is centred by
  shiftY2 = 0 // +0x2884: an unwrapped text's further y shift
  alpha = 1 // +0x2888
  scale = 1 // +0x288c
  scale0 = 1 // +0x2890
  align = 0 // +0x2894: 1 centred, 2 right
  color = 0xffffff // +0x2898
  override init(l: SList) {
    for (const [k, c] of entries(l)) {
      if (k === 'text') this.text = tr(c.str())
      else if (k === 'alpha') this.alpha = c.num()
      else if (k === 'zOrder') this.z = c.num()
      else if (k === 'align') this.align = Math.trunc(c.num())
      else if (k === 'scale') this.scale = this.scale0 = c.num()
      else if (k === 'shift') {
        this.shiftX = c.num()
        this.shiftY = c.num()
      } else if (k === 'color') {
        const r = Math.trunc(c.num()),
          g = Math.trunc(c.num()),
          b = Math.trunc(c.num())
        this.color = ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)
      } else if (k === 'fontName') {
        const n = c.str()
        if (n === 'menu') this.font = fonts.menu
        else if (n === 'main') this.font = fonts.main
        else if (n === 'tooltip') this.font = fonts.tooltip
        else if (n === 'cutscene') this.font = fonts.cutscene
      } else if (k === 'width') this.width = c.num()
    }
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
  /** 0x4701b0: the text's lines, [start, end] (an end past the text runs to its end) */
  lines(): [number, number][] {
    const t = this.text
    const out: [number, number][] = []
    let i = 0,
      start = 0,
      last = 0
    const n = t.length
    while (i < n) {
      if (t[i] === ' ') {
        const w = this.font.width(t.slice(start, i), this.scale)
        if (w <= this.width) last = i - 1
        else {
          out.push([start, last])
          start = last + 2
          i = start
          last = start
        }
      }
      if (t[i] === '|') {
        out.push([start, i - 1])
        start = i + 1
        last = start
      }
      i++
    }
    out.push([start, i])
    return out
  }
  draw() {
    const t = this.text
    const w = this.font.width(t, this.scale),
      lh = this.scale * this.font.height
    let off = 0
    if (this.align === 1) off = (this.extra + w) * -0.5
    else if (this.align === 2) off = -w
    if (this.scale === 1) off = Math.floor(off)
    const a = this.alpha >= 1 ? 1 : this.alpha > 0 ? Math.round(this.alpha * 255 + 0.5) / 255 : 0
    const x = this.pos.x + off + this.shiftX
    if (this.width >= 0) {
      const ls = this.lines()
      for (let k = 0; k < ls.length; k++) {
        const [s, e] = ls[k]
        this.font.draw(t.slice(s, e + 1), x, k * lh + this.pos.y + this.shiftY, this.scale, this.color, a)
      }
    } else this.font.draw(t, x, this.pos.y + this.shiftY + this.shiftY2, this.scale, this.color, a)
  }
}
export class TextRenderSystem extends System {
  constructor() {
    super('TEXT', ['POSI'])
  }
  make() {
    return new TextRenderChunk()
  }
  override draw() {
    sortZ(this.chunks as TextRenderChunk[], c => c.z)
    for (const c of this.chunks as TextRenderChunk[]) if (c.visible) c.draw()
  }
}

export type { GameObject }
