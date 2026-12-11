/* The systems a menu's objects use (0x45ce40 adds them in this order): KEYB, POSI, COLI, SPRT, TEXT, MSGS. A system
   updates each frame (its vtable +4) in that order, before the objects; it draws in the frame's phases: +8 before
   the frame (SPRT sorts its sprites, then draws those marked preRender), +0x10 the frame (SPRT the other sprites, then
   TEXT all texts) and +0xc after it (SPRT the postRender sprites: drawn after EndScene, so never seen). */
import { Chunk, System, type GameObject } from './objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { animSet, loadedSet, Player, type AnimSet } from './anim.ts'
import { fonts, type Font } from './font.ts'
import { quad, applyView, resetView, ctx, atDepth, type Blend, type Tex } from './gfx.ts'
import { down, keys, mouse, pointerOver, pressed } from './input.ts'
import { tr } from './strings.ts'
import { rand } from './sound.ts'
import { AIFlag, Blending, Facing, TextAlign } from '../game/codes.ts'

const fl = Math.fround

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
  facing = Facing.Left // +0x34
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

/* ---- COLI (CollisionChunk: ctor 0x433b80, init 0x431be0; CollisionsSystem: build 0x432f10, update 0x4333c0) ----
   A box about the object's position. A chunk that `collides` moves and is tested against those that `othersCollide`.
   The world is a 25 x 17 grid of 32-pixel cells (x 0..24, y 0..16; a cell is x * 17 + y), one grid of the colliding
   chunks and one of the others. Each update, before the tests: each chunk's touching flags move to their previous
   ones and are cleared; the chunks enabled are put in the cells their boxes cover. Then for each colliding chunk (in
   the order they were added): kept within the screen's width (a side past 0 or 800 is touching, the position set back,
   a Newton velocity into it stopped), then for each cell its box covers (x then y) and each other chunk there,
   overlapping boxes call the moving object's collide (+0xc) and the other's collided-by (+0x10) with the other's
   position less its own. A box over several cells is met once per cell. */
/** a collision chunk's <ai> words, to its AIFlag bits */
export const AI: Record<string, AIFlag> = {
  walkon: AIFlag.WalkOn,
  climb: AIFlag.Climb,
  monkey: AIFlag.Monkey,
  dangerous: AIFlag.Dangerous,
  walkonsmart: AIFlag.WalkOnSmart,
  climbdownonly: AIFlag.Climb | AIFlag.DownOnly,
}
export class CollisionChunk extends Chunk {
  pos!: PositionChunk // +0x24
  disabled = false // +0x20
  ai: number = AIFlag.None // +0x28: AIFlag bits
  collides = false // +0x2c
  othersCollide = false // +0x2d
  solid = false // +0x2e
  canDigUnder = true // +0x2f
  helper = false // +0x30
  canMonkeyWalk = true // +0x31
  canClimb = true // +0x32
  canStandOnLadder = true // +0x33
  canFall = true // +0x34
  canMonkeyWalkOn = false // +0x35
  canClimbOn = false // +0x36
  left = false // +0x37: touching on its left this update
  leftWas = false // +0x38
  right = false // +0x39
  rightWas = false // +0x3a
  top = false // +0x3b
  topWas = false // +0x3c
  bottom = false // +0x3d: standing
  bottomWas = false // +0x3e
  canDig1 = false // +0x3f
  canDig2 = false // +0x40
  x0 = 0 // +0x44 (and +0x54): the box
  x1 = 0 // +0x48
  y0 = 0 // +0x4c
  y1 = 0 // +0x50
  override init(l: SList) {
    for (const [k, c] of entries(l)) {
      const flag = () => Math.trunc(c.num()) !== 0
      if (k === 'collides') this.collides = flag()
      else if (k === 'othersCollide') this.othersCollide = flag()
      else if (k === 'left') this.x0 = c.num()
      else if (k === 'right') this.x1 = c.num()
      else if (k === 'top') this.y0 = c.num()
      else if (k === 'bottom') this.y1 = c.num()
      else if (k === 'canFall') this.canFall = flag()
      else if (k === 'canClimb') this.canClimb = flag()
      else if (k === 'canMonkeyWalk') this.canMonkeyWalk = flag()
      else if (k === 'canClimbOn') this.canClimbOn = flag()
      else if (k === 'canMonkeyWalkOn') this.canMonkeyWalkOn = flag()
      else if (k === 'solid') {
        this.solid = flag()
        this.canDigUnder = false
      } else if (k === 'canDigUnder') this.canDigUnder = flag()
      else if (k === 'canDig1') this.canDig1 = flag()
      else if (k === 'canDig2') this.canDig2 = flag()
      else if (k === 'helper') this.helper = flag()
      else if (k === 'ai') {
        this.ai = AIFlag.None
        while (c.nextIsWord()) {
          const w = c.str() as keyof typeof AI
          if (w in AI) this.ai |= AI[w]
        }
      }
    }
    this.disabled = false
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
  /** its box's element on the page (View.tsx: a button's or slider's) */
  el: Element | null = null
  /** 0x431ae0 at the mouse, for a box that is an element on the page: the pointer over that element (or under
      another's over it) */
  hit() {
    return !this.disabled && !!this.el && pointerOver(this.el)
  }
  /** 0x431ae0: the point in its box */
  contains(x: number, y: number) {
    if (this.disabled) return false
    const p = this.pos
    return this.x0 + p.x <= x && x <= this.x1 + p.x && this.y0 + p.y <= y && y <= this.y1 + p.y
  }
  /** 0x4319b0: the two boxes overlap, one colliding with the other */
  meets(o: CollisionChunk) {
    if (this.disabled || o.disabled) return false
    if (!((this.collides && o.othersCollide) || (o.collides && this.othersCollide))) return false
    const a = this.pos,
      b = o.pos
    return (
      this.y0 + a.y <= o.y1 + b.y && o.y0 + b.y <= this.y1 + a.y && this.x0 + a.x <= o.x1 + b.x && o.x0 + b.x <= this.x1 + a.x
    )
  }
  /** 0x4321d0: the cells its box covers (x 0..25, y 0..17) */
  cells(): [number, number, number, number] {
    const p = this.pos
    const cl = (v: number, hi: number) => (v < hi + 1 ? (v < 0 ? 0 : v) : hi)
    return [
      cl(Math.trunc(Math.floor(fl((this.x0 + p.x) / CELL))), 25),
      cl(Math.trunc(Math.floor(fl((this.x1 + p.x) / CELL))), 25),
      cl(Math.trunc(Math.floor(fl((this.y0 + p.y) / CELL))), 17),
      cl(Math.trunc(Math.floor(fl((this.y1 + p.y) / CELL))), 17),
    ]
  }
}
/** the grid's cell size (DAT_005245e0/e4) */
export const CELL = 32
/** a collision callback's other-less-own position */
export type Vec = { x: number; y: number }

export class CollisionsSystem extends System {
  /** the two grids, 425 cells each: the others' (0..424), then the colliding ones' (425..849); a cell index past the
      others' grid reads into the colliding grid, as the game's does */
  grid: CollisionChunk[][] = Array.from({ length: 850 }, () => [])
  moving: CollisionChunk[] = [] // +0x24
  constructor() {
    super('COLI', ['POSI'])
  }
  make() {
    return new CollisionChunk()
  }
  /** 0x431bc0: a cell of the others' grid */
  cell(x: number, y: number) {
    return this.grid[x * 17 + y] ?? []
  }
  /** 0x432f10 */
  private build() {
    for (const g of this.grid) g.length = 0
    this.moving.length = 0
    const clampTo = (v: number, hi: number) => Math.min(hi, Math.max(0, v))
    for (const c of this.chunks as CollisionChunk[]) {
      c.leftWas = c.left
      c.rightWas = c.right
      c.topWas = c.top
      c.bottomWas = c.bottom
      c.left = c.right = c.top = c.bottom = false
      if (c.disabled) continue
      const add = (base: number) => {
        let [x0, x1, y0, y1] = c.cells()
        x0 = clampTo(x0, 24)
        x1 = clampTo(x1, 24)
        y0 = clampTo(y0, 16)
        y1 = clampTo(y1, 16)
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) this.grid[base + x * 17 + y].push(c)
      }
      if (c.collides) {
        this.moving.push(c)
        add(425)
      }
      if (c.othersCollide) add(0)
    }
  }
  /** 0x4333c0 */
  override update() {
    this.build()
    for (const m of this.moving) {
      const p = m.pos
      const n = m.obj.chunk<Chunk & { vx: number; lastMoveX: number; lastVx: number; moveX: number }>('NEWT')
      if (fl(p.x + m.x0) < 0) {
        m.left = true
        p.x = -m.x0
        if (n && n.lastMoveX + n.lastVx < 0) {
          if (n.vx < 0) n.vx = 0
          n.moveX = 0
        }
      }
      if (fl(p.x + m.x1) > 800) {
        m.right = true
        p.x = fl(800 - m.x1)
        if (n && n.lastMoveX + n.lastVx > 0) {
          if (n.vx > 0) n.vx = 0
          n.moveX = 0
        }
      }
      const [x0, x1, y0, y1] = m.cells()
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const list = this.grid[x * 17 + y] ?? []
          for (let i = 0; i < list.length; i++) {
            const s = list[i]
            if (s === m || s.disabled || !m.meets(s)) continue
            const v: Vec = { x: fl(s.pos.x - m.pos.x), y: fl(s.pos.y - m.pos.y) }
            m.obj.collide(s.obj, v, s, m)
            s.obj.collidedBy(m.obj, v, m, s)
          }
        }
    }
  }
  /** 0x432c40: the others' chunks (and with `moving` the colliding ones') whose boxes hold the point */
  at(x: number, y: number, moving = false): CollisionChunk[] {
    const cl = (v: number, hi: number) => (v < hi + 1 ? (v < 0 ? 0 : v) : hi)
    const cx = cl(Math.trunc(Math.floor(x / CELL)), 25),
      cy = cl(Math.trunc(Math.floor(y / CELL)), 17)
    const out: CollisionChunk[] = []
    const scan = (list: CollisionChunk[] | undefined) => {
      for (const c of list ?? []) if (!c.disabled && c.contains(x, y)) out.push(c)
    }
    scan(this.grid[cx * 17 + cy])
    if (moving) scan(this.grid[cx * 17 + cy + 425])
    return out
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
  /** 0x4617f0: an object removed: the messages to it are dropped */
  override objectRemoved(o: GameObject) {
    this.queue = this.queue.filter(m => m.to !== (o as unknown as Receiver))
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
  variant = '' // +0xd4: a character's animations' prefix (a powerup's)
  anim = new Player() // +0x4c
  shiftX = 0 // +0xcc
  shiftY = 0 // +0xd0
  cropScale = 1 // +0xf4
  cropStart = 0 // +0xf8
  blending = Blending.Normal // +0xfc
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
  /** 0x470590: its sprite at its place (`quad` none when nothing shows) */
  draw() {
    const q = this.quad()
    // at its zOrder: depth tested and written (gfx.ts)
    if (q) atDepth(this.z, () => drawQuad(q))
  }
  /** what 0x470590 draws: the frame of its animation where it is */
  quad(): SpriteQuad | null {
    if (this.visualName) {
      // 0x470590: the visual's file in the skin (0x4703c0); 0x47b880 reads a file only when one is named and it is
      // not the one there is
      const file = (this.sys as SpriteRenderSystem).skin?.sprites.get(this.visualName) ?? ''
      if (file && file.toLowerCase() !== this.anim.set?.file.toLowerCase()) {
        const set = loadedSet(file)
        if (set) this.anim.set = set
      }
    }
    let x = fl(this.pos.x + this.shiftX),
      y = fl(this.pos.y + this.shiftY)
    if (this.scale === 1) {
      x = Math.floor(x)
      y = Math.floor(y)
    }
    return frameQuad(this.anim, x, y, this.pos.rot, this.alpha, this.scale, this.cropScale, this.cropStart, this.color, {
      blend: !this.alphaBlend
        ? 'opaque'
        : this.blending === Blending.Additive
          ? 'add'
          : this.blending === Blending.Subtract
            ? 'sub'
            : 'normal',
    })
  }
}

/** a texture region as a sprite quad (quad, engine/gfx.ts) */
export type SpriteQuad = {
  tex: Tex
  sx: number
  sy: number
  sw: number
  sh: number
  x: number
  y: number
  px: number
  py: number
  scale: number
  rot: number
  alpha: number
  rgb: number
  blend: Blend
  /** its width drawn (the crop's) */
  dw: number
}
export const drawQuad = (q: SpriteQuad) =>
  quad(q.tex, q.sx, q.sy, q.sw, q.sh, q.x, q.y, q.px, q.py, q.scale, q.rot, q.alpha, q.rgb, q.blend, q.dw)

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
  o: { blend: Blend } = { blend: 'normal' },
) {
  const q = frameQuad(a, x, y, rot, alpha, scale, cropScale, cropStart, color, o)
  if (q) drawQuad(q)
}
/** the quad drawFrame draws, none when it draws nothing (no frame or texture; nothing wide or high, no scale, or unseen
    but opaque) */
export function frameQuad(
  a: Player,
  x: number,
  y: number,
  rot: number,
  alpha: number,
  scale: number,
  cropScale: number,
  cropStart: number,
  color: number,
  o: { blend: Blend } = { blend: 'normal' },
): SpriteQuad | null {
  const f = a.current()
  if (!f || !f.tex) return null
  const sx0 = f.sx + cropStart * f.w,
    sx1 = (f.sx + f.w) * cropScale
  const q: SpriteQuad = {
    tex: f.tex,
    sx: sx0,
    sy: f.sy,
    sw: sx1 - sx0,
    sh: f.h,
    x: fl(cropStart * f.w + x),
    y,
    px: f.px,
    py: f.py,
    scale,
    rot,
    alpha,
    rgb: color & 0xffffff,
    blend: o.blend,
    dw: fl(f.w * cropScale * (1 - cropStart)),
  }
  if (q.sw <= 0 || q.sh === 0 || q.dw <= 0 || scale === 0 || (alpha <= 0 && o.blend !== 'opaque')) return null
  return q
}

/** a skin's sprite files, by visual code (a level's skin, for the level's and the level background's sprites) */
export type SpriteSkin = { sprites: Map<string, string> }
export class SpriteRenderSystem extends System {
  skin: SpriteSkin | null = null // +0x24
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
    applyView()
    for (const c of this.chunks as SpriteRenderChunk[]) if (c.visible && c.preRender) c.draw()
    ctx().setTransform(1, 0, 0, 1, 0, 0)
  }
  /** +0x10 (0x470440): then the view transform back to the identity */
  override draw() {
    applyView()
    for (const c of this.chunks as SpriteRenderChunk[]) if (c.visible && !c.preRender && !c.postRender) c.draw()
    resetView()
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
  align = TextAlign.Left // +0x2894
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
  /** what 0x474560 draws: its lines, each with its top left, and its alpha */
  layout(): { a: number; lines: { s: string; x: number; y: number }[] } {
    const t = this.text
    const w = this.font.width(t, this.scale),
      lh = this.scale * this.font.height
    let off = 0
    if (this.align === TextAlign.Centre) off = fl((this.extra + w) * -0.5)
    else if (this.align === TextAlign.Right) off = -w
    if (this.scale === 1) off = Math.floor(off)
    const a = this.alpha >= 1 ? 1 : this.alpha > 0 ? Math.trunc(this.alpha * 255 + 0.5) / 255 : 0
    const x = this.pos.x + off + this.shiftX
    if (this.width >= 0)
      return {
        a,
        lines: this.lines().map(([s, e], k) => ({ s: t.slice(s, e + 1), x, y: k * lh + this.pos.y + this.shiftY })),
      }
    return { a, lines: [{ s: t, x, y: this.pos.y + this.shiftY + this.shiftY2 }] }
  }
  /** its glyphs' quads are at its zOrder (0x474560 passes +0x4c to 0x40bae0), tested and written as a sprite's are */
  draw() {
    const { a, lines } = this.layout()
    atDepth(this.z, () => {
      for (const l of lines) this.font.draw(l.s, l.x, l.y, this.scale, this.color, a)
    })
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

/** 0x4327d0: the others' chunks (not disabled) in the cells a rectangle covers (x, y its top left), each once, as the
    cells list them; what is in a cell is taken whatever its box (the callers test boxes themselves, or not) */
export function inRect(coli: CollisionsSystem, x: number, y: number, w: number, h: number) {
  const cl = (v: number, hi: number) => Math.min(hi, Math.max(0, v))
  const x0 = cl(Math.trunc(Math.floor(fl(x / CELL))), 24),
    x1 = cl(Math.trunc(Math.floor(fl((x + w) / CELL))), 24),
    y0 = cl(Math.trunc(Math.floor(fl(y / CELL))), 16),
    y1 = cl(Math.trunc(Math.floor(fl((y + h) / CELL))), 16)
  // each chunk's mark (+0x41) cleared over the cells, then set as it is taken
  const seen = new Set<CollisionChunk>()
  const out: CollisionChunk[] = []
  for (let cx = x0; cx <= x1; cx++)
    for (let cy = y0; cy <= y1; cy++)
      for (const c of coli.cell(cx, cy))
        if (!c.disabled && !seen.has(c)) {
          seen.add(c)
          out.push(c)
        }
  return out
}
