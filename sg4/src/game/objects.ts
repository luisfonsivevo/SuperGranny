/* The level's object classes. Collisions are double-dispatched: an object's collide (+0xc) and collided-by (+0x10)
   call the other object's visit for their kind, and a visit not handled goes on to a more general one, as the game's
   defaults do (0x404620...0x404670):
     v7 (+0x1c) -> v12, v8 (+0x20) -> v11, v9 (+0x24) -> v11, v10 (+0x28, by Grandma) -> v11,
     v11 (+0x2c, by a character) -> v12, v12 (+0x30, by a movable) -> v13, v13 (+0x34, by anything): nothing;
     v19 (+0x4c) -> v28, v23 (+0x5c), v24 (+0x60) -> v25 (+0x64): nothing; v27 (+0x6c, by land) -> v28,
     v28 (+0x70, by a collidable): nothing; the others nothing.
   Who calls which: BaseCollidable collide v13, collided-by v28; Land collided-by v27; Ladder collided-by v16;
   CatExit collided-by v22; GrandmaExit collided-by v17; BaseMovable collide v12; BaseCharacter collide v11;
   Grandma collide v10; Cat collide v8, collided-by v23. */
import { GameObject } from '../engine/objects.ts'
import type { Chunk } from '../engine/objects.ts'
import {
  CollisionChunk,
  PositionChunk,
  MessageSystem,
  SpriteRenderChunk,
  drawFrame,
  type Vec,
  type Receiver,
} from '../engine/systems.ts'
import { Player, animSet } from '../engine/anim.ts'
import { NewtonChunk } from './physics.ts'
import { LandRenderChunk } from './land.ts'
import { catIn, LevelSystem } from './levelsystem.ts'
import { play as playSound } from '../engine/sound.ts'
import { data, int } from '../ui.ts'
import type { SList } from '../sexp.ts'

const f = Math.fround
type V = (o: GameObj, v: Vec, theirs: CollisionChunk, mine: CollisionChunk) => void

export class GameObj extends GameObject {
  override readonly cls: string = 'Object'
  /* the visits (vtable slots 7..29), each given the visitor, its position less ours, its chunk, ours */
  v7: V = (o, v, t, m) => this.v12(o, v, t, m)
  v8: V = (o, v, t, m) => this.v11(o, v, t, m)
  v9: V = (o, v, t, m) => this.v11(o, v, t, m)
  v10: V = (o, v, t, m) => this.v11(o, v, t, m)
  v11: V = (o, v, t, m) => this.v12(o, v, t, m)
  v12: V = (o, v, t, m) => this.v13(o, v, t, m)
  v13: V = () => {}
  v14: V = () => {}
  v15: V = () => {}
  v16: V = () => {}
  v17: V = () => {}
  v18: V = () => {}
  v19: V = (o, v, t, m) => this.v28(o, v, t, m)
  v20: V = () => {}
  v21: V = () => {}
  v22: V = () => {}
  v23: V = (o, v, t, m) => this.v25(o, v, t, m)
  v24: V = (o, v, t, m) => this.v25(o, v, t, m)
  v25: V = () => {}
  v26: V = () => {}
  v27: V = (o, v, t, m) => this.v28(o, v, t, m)
  v28: V = () => {}
  v29: V = () => {}
  pos() {
    return this.chunk<PositionChunk>('POSI')
  }
  coli(id = '') {
    return this.chunk<CollisionChunk>('COLI', id)
  }
  newt() {
    return this.chunk<NewtonChunk>('NEWT')
  }
}
/** the visit of the other object an object's collide or collided-by calls (other.vN(this, v, mine, theirs)) */
const visit = (n: keyof GameObj) => (self: GameObj, other: GameObject, v: Vec, theirs: Chunk, mine: Chunk) =>
  typeof (other as GameObj)[n] === 'function'
    ? ((other as GameObj)[n] as V)(self, v, mine as CollisionChunk, theirs as CollisionChunk)
    : undefined

/** BaseCollidable (0x429820): tiles and things; its friction (+0x40) is what a character on it gets */
export class BaseCollidable extends GameObj {
  override readonly cls: string = 'BaseCollidable'
  friction = 9 // +0x40
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v13')(this, o, v, t, m)
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v28')(this, o, v, t, m)
  }
}

/** Land (dirt), Rock, SuperRock */
export class Land extends BaseCollidable {
  override readonly cls: string = 'Land'
  dig = 0 // +0x48: how far it is dug (32: a hole)
  timer = -1 // +0x4c: while a hole, the time until it grows back
  digging = false // +0x50: being dug this update
  breaks = false // +0x51: gone once dug
  hard = false // +0x52
  digSpeed = 0 // +0x54
  hold = false // +0x58
  regrown = false // +0x59
  digger: GameObject | null = null // +0x5c
  /** 0x43c6b0 */
  override message(code: string) {
    if (code === 'DIG1') {
      this.digSpeed = 44
      this.digging = true
      this.breaks = false
      this.hard = false
    } else if (code === 'DIG2') {
      this.digSpeed = 96
      this.digging = true
      this.hard = true
    } else if (code === 'BLOW') {
      this.land()?.hide()
      this.timer = 10
    }
  }
  /** 0x43c720: the hole's look: past 32 gone, past 24 DIG3, past 12 DIG2, past 0 DIG1 */
  setDig(v: number) {
    this.dig = v
    const l = this.land()
    if (!l) return
    if (v > 32) l.hide()
    else if (v > 24) l.dig = 'DIG3'
    else if (v > 12) l.dig = 'DIG2'
    else if (v > 0) l.dig = 'DIG1'
    else if (v === 0) l.dig = ''
  }
  /** 0x43e170: dug while asked each update; a hole for 10 seconds, then back; a partial dig fills back at 64 a second */
  override update(dt: number) {
    const c = this.coli()!
    const levs = this.man.system<LevelSystem>('LEVS')!
    this.regrown = false
    if (this.timer > 0 && levs.started) {
      this.timer = f(this.timer - dt)
      if (this.timer < 0) {
        this.land()?.show()
        c.disabled = false
        c.helper = false
        this.setDig(this.dig)
        this.hold = false
        this.regrown = true
      }
    }
    if (this.timer < 0 && this.digging) {
      const v = f(this.digSpeed * dt + this.dig)
      this.setDig(v)
      if (v > 32) {
        this.dig = 0
        this.timer = 10
        c.helper = true
        if (this.breaks) this.dead = true
      }
    }
    if (!(this.timer > 0) && this.dig > 0 && !this.digging) {
      const v = f(this.dig - dt * 64)
      this.setDig(v > 0 ? v : 0)
    }
    this.digging = false
    return true
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v27')(this, o, v, t, m)
  }
  /** 0x43c690: a movable's push out of it, unless it is a hole */
  override v12: V = (o, v, t, m) => {
    if (0 <= this.timer && !this.hold) return
    solid(this, o, v, t, m)
  }
  land() {
    return this.chunk<LandRenderChunk>('LRND')
  }
}
export class Rock extends Land {
  override readonly cls: string = 'Rock'
}
export class SuperRock extends Land {
  override readonly cls: string = 'SuperRock'
}

/** 0x43c380: `o` pushed out of the solid `self` along the axis it is less into (its box's half-sizes against the
    distance, the x ratio less 0.1); standing on it, its Newton friction at least the tile's and its move the tile's */
export function solid(self: BaseCollidable, o: GameObj, v: Vec, t: CollisionChunk, m: CollisionChunk) {
  const oc = o.coli()!,
    op = o.pos()!
  if (helperTop(m, oc)) {
    op.y = m.pos.y + m.y0 - oc.y1
    return
  }
  const hy = v.y >= 0 ? f(Math.abs(m.y0) + Math.abs(oc.y1)) : -f(Math.abs(m.y1) + Math.abs(oc.y0))
  const hx = v.x >= 0 ? f(Math.abs(m.x0) + Math.abs(oc.x1)) : -f(Math.abs(m.x1) + Math.abs(oc.x0))
  let rx = v.x / hx
  rx = rx >= 0 ? rx - 0.1 : rx + 0.1
  const on = o.newt(),
    mine = self.newt()
  let dx = 0,
    dy = 0
  if (Math.abs(rx) <= Math.abs(v.y / hy)) {
    if (Math.abs(hx - v.x) <= 1) return
    dy = hy - v.y
    if (on) on.vy = 0
    if (v.y > 0) {
      ;(o as { landed?: boolean }).landed = true
      if (on) {
        if (on.friction < self.friction) on.friction = self.friction
        if (mine) {
          on.moveX = mine.vx + mine.lastMoveX
          on.moveY = mine.vy + mine.lastMoveY
        }
      }
    }
    if (v.y >= 0) oc.bottom = true
    else oc.top = true
  } else {
    dx = hx - v.x
    if (on && v.x * on.vx > 0) on.vx = 0
    if (v.x >= 0) oc.right = true
    else oc.left = true
  }
  void t
  op.x = f(op.x - dx)
  op.y = f(op.y - dy)
}

/** 0x431a50: `mine` is a helper box the other stands on the top of (TODO: the helper test) */
function helperTop(mine: CollisionChunk, _o: CollisionChunk) {
  return mine.helper && false
}

/** Ladder, HiddenLadder (0x429990) */
export class Ladder extends BaseCollidable {
  override readonly cls: string = 'Ladder'
  override v12: V = (o, v, t, m) => ladderVisit(this, o, v, m, t)
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v16')(this, o, v, t, m)
  }
}
export class HiddenLadder extends Ladder {
  override readonly cls: string = 'HiddenLadder'
}

export class CatExit extends GameObj {
  override readonly cls: string = 'CatExit'
  count = 0 // +0x48
  /** 0x43cc30 */
  catIn(g: GameObject | null) {
    this.count++
    catIn(this.man.system<LevelSystem>('LEVS')!, g, this.count)
  }
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v13')(this, o, v, t, m)
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v22')(this, o, v, t, m)
  }
}
export class GrandmaExit extends GameObj {
  override readonly cls: string = 'GrandmaExit'
  open = false // +0x44
  /** 0x4402a0: open, it grows into its "active" animation and its second sprite points at it; shut, "idle" */
  setOpen(b: boolean) {
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    this.open = b
    if (!b) s.anim.play('idle', true, true)
    else {
      s.anim.setBack('active')
      s.anim.play('growing', false, true)
      this.chunk<SpriteRenderChunk>('SPRT', '   2')?.anim.play('map_pointer', true, false)
    }
  }
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v13')(this, o, v, t, m)
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v17')(this, o, v, t, m)
  }
}
export class Collectible extends GameObj {
  override readonly cls: string = 'Collectible'
  /** 0x43fa00: Granny takes it (TODO: its particles, gfx/fx/collectible.prt) */
  override v10: V = o => {
    if (this.dead) return
    this.man.system<LevelSystem>('LEVS')!.collectibleGained(o)
    this.dead = true
    playSound('collectible_gained')
  }
}
/** Tutorial (LoadData 0x4446d0, update 0x43df50, draw 0x43ef40, show 0x443430, hide 0x43df70): a level's tutorial
    step, by its number. Shown (0x450250: the level's first one when it is made, then by the level's events), its file
    is loaded into the top manager, its event sent the level with its next step (number - 1 then: the step the event
    is to show), its oevents sent too, and its arrows drawn (gfx/interface/ui_arrows.ani's "tutorial"). A shown one
    with no event that Granny meets (v10, 0x43df80) shows its next step and, with (stop 1), stops her. */
export class Tutorial extends GameObj {
  override readonly cls: string = 'Tutorial'
  shown = false // +0x44
  stop = false // +0x47
  trueTutorial = false // +0x48: the level is a tutorial (its first Tutorial's: dying costs no life, RSTR skips it)
  event = '' // +0x4c
  oevents: string[] = [] // +0x50
  arrows: { x: number; y: number }[] = [] // +0x70
  file = '' // +0x9c
  number = 0 // +0x138
  next = 0 // +0x13c
  arrow = new Player() // +0xb8
  pending: Promise<unknown>[] = []
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'file') this.file = c.str()
      else if (k === 'number') this.number = int(c)
      else if (k === 'next') this.next = int(c)
      else if (k === 'event') this.event = c.str().slice(0, 4)
      else if (k === 'stop') this.stop = int(c) !== 0
      else if (k === 'oevent') this.oevents.push(c.str().slice(0, 4))
      else if (k === 'arrow') {
        const x = c.num()
        this.arrows.push({ x, y: c.num() })
      } else if (k === 'trueTutorial') this.trueTutorial = int(c) !== 0
    }
    this.pending.push(
      animSet('gfx/interface/ui_arrows.ani').then(s => {
        this.arrow.setFile(s)
        this.arrow.play('tutorial', true, true)
      }),
    )
  }
  /** 0x443430 */
  show() {
    this.shown = true
    const msgs = this.man.system<MessageSystem>('MSGS')!
    const level = this.man as unknown as Receiver
    if (this.file) {
      const file = this.file
      this.man.waits.push(async () => {
        await import('./level.ts').then(m => m.topLoad(file))
      })
    }
    if (this.event) msgs.post(level, this.event, this.next - 1)
    for (const e of this.oevents) msgs.post(level, e, 0)
  }
  /** 0x43df70 */
  hide() {
    this.shown = false
  }
  override update(dt: number) {
    this.arrow.update(dt)
    return true
  }
  override v10: V = o => {
    if (!this.shown) return
    if (!this.event) {
      this.man.system<LevelSystem>('LEVS')!.showTutorial(this.next - 1)
      if (this.stop) {
        const n = o.newt()
        if (n) n.vx = 0
      }
    }
    this.shown = false
  }
  override draw() {
    if (!this.shown) return
    for (const a of this.arrows) drawFrame(this.arrow, a.x, a.y, 0, 1, 1, 1, 0, 0xffffff)
  }
}

export class BaseMovable extends GameObj {
  override readonly cls: string = 'BaseMovable'
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v12')(this, o, v, t, m)
  }
}

/** 0x43e310: a character over a ladder: within 18 of its middle it may stand on its top (+0x48) when its box can
    (+0x33); its box's edge at the ladder's (within its fall this update, at least 4) it stands on the top, else, within
    18, it is on the ladder (+0x44) when it can climb (+0x32). Either way its gravity is off for the update and its
    friction at least the ladder's. (The test of its height against the top always passes.) */
export function ladderVisit(self: BaseCollidable, o: GameObj, v: Vec, mine: CollisionChunk, oc: CollisionChunk) {
  const ch = o as GameObj & { top: GameObj | null; ladder: GameObj | null }
  const c = o.coli()!
  const edge = v.y >= 0 ? Math.abs(c.y1) + Math.abs(mine.y0) : Math.abs(c.y0) + Math.abs(mine.y1)
  const n = o.newt()
  const d = n ? Math.max(4, f(n.vy * f(1 / 30))) : 1
  let b = false
  if (Math.abs(v.x) < 18 && oc.canStandOnLadder) {
    ch.top = self
    b = true
  }
  if (Math.abs(Math.abs(v.y) - edge) > d) {
    if (Math.abs(v.x) < 18 && oc.canClimb) {
      ch.ladder = self
      b = true
    }
  } else if (oc.canStandOnLadder) {
    ch.top = self
    b = true
  }
  if (n && b && (oc.canClimb || oc.canStandOnLadder)) {
    n.gravity = false
    if (n.friction < self.friction) n.friction = self.friction
  }
}

/** Background (its sprite the skin's BACK) */
export class Background extends GameObj {
  override readonly cls: string = 'Background'
}
