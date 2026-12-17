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
import { atDepth } from '../engine/gfx.ts'
import {
  CollisionsSystem,
  CollisionChunk,
  inRect,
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
import { catIn, LevelSystem, lights, type ParticleChunk } from './levelsystem.ts'
import { loadEmitter } from '../engine/particles.ts'
import { currentLevel } from './current.ts'
import { play as playSound, stop as stopSound, isPlaying } from '../engine/sound.ts'
import { data, int } from '../ui.ts'
import { fonts } from '../engine/font.ts'
import { showText } from '../scene.ts'
import type { SList } from '../sexp.ts'
import { AIFlag, CounterGroup, Facing } from './codes.ts'

const f = Math.fround
type V = (o: GameObj, v: Vec, theirs: CollisionChunk, mine: CollisionChunk) => void

export class GameObj extends GameObject {
  override readonly cls: string = 'Object'
  /** +0x3c: a switch can reach it: the level keeps those (0x4543e0 as it is added, 0x450720 as it goes), and a switch's
      message to a class goes to those of them of it (0x4510a0). Set by Bridge, Cage, Conveyour, CounterBalance and
      LightSwitch's ctors, and a Door's switchId (0 or more: 0x43e8b0) */
  switchable = false
  /* the visits (vtable slots 7..29), each given the visitor, its position less ours, its chunk, ours */
  v6: V = () => {}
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
  /** 0x43c380: a movable is pushed out */
  override v12: V = (o, v, t, m) => solid(this, o, v, t, m)
  /** 0x43c600: a throwable hitting it is gone */
  override v6: V = o => {
    o.dead = true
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
    const deeper = (code: string) => {
      // dug deeper: its particles (its "dig.prt") of its tile's texture, at the hole's depth, for 0.1 seconds
      if (l.dig < code) {
        const p = this.chunk<ParticleChunk>('PART')
        if (p) {
          p.emit = 0.10000000149011612
          const tex = currentLevel()?.skin.tiles.get(l.code())
          p.em.tex = tex ?? null
          p.offY = v
        }
      }
      l.dig = code
    }
    if (v > 32) l.hide()
    else if (v > 24) deeper('DIG3')
    else if (v > 12) deeper('DIG2')
    else if (v > 0) deeper('DIG1')
    else if (v === 0) l.dig = ''
  }
  /** 0x43e170: dug while asked each update; a hole for 10 seconds, then back; a partial dig fills back at 64 a second */
  override update(dt: number) {
    const c = this.coli()!
    const levs = this.man.system<LevelSystem>('LEVS')!
    this.regrown = false
    if (this.timer > 0 && levs.f185) {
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
        levs.dugThrough()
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
  /** v9 0x443190 (every land's, Rock's to RockWater's): an enemy meeting it. Grown back over it this update, the enemy
      is buried (BURY, its attacker the one who dug the hole); within the hole (by 3 up and down, by 13 across) it is held
      there, put at the tile's position (HOLD); else as a movable (v12) */
  override v9: V = (o, v, t, m) => {
    const theirs = o.coli()!
    const msgs = this.man.system<MessageSystem>('MSGS')!
    if (this.regrown && inside(m, theirs)) {
      ;(o as GameObj & { attacker: GameObject | null }).attacker = this.digger
      msgs.post(o as unknown as Receiver, 'BURY', 0)
    }
    const within =
      m.y0 + m.pos.y <= theirs.y0 + theirs.pos.y + 3 &&
      theirs.y1 + theirs.pos.y - 3 <= m.y1 + m.pos.y &&
      m.x0 + m.pos.x <= theirs.x0 + theirs.pos.x + 13 &&
      theirs.x1 + theirs.pos.x - 13 <= m.x1 + m.pos.x
    if (0 < this.timer && within) {
      const mp = this.pos()!,
        op = o.pos()!
      op.x = mp.x
      op.y = mp.y
      this.hold = true
      msgs.post(o as unknown as Receiver, 'HOLD', 0)
      return
    }
    this.v12(o, v, t, m)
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
/** Rock (message 0x43c9a0, Ice's and RockWater's too): only a DIG2 digs it (at 96, and it is gone after); BLOW
    destroys it */
export class Rock extends Land {
  override readonly cls: string = 'Rock'
  override message(code: string) {
    if (code === 'DIG2') {
      this.digSpeed = 96
      this.digging = true
      this.breaks = true
      this.hard = true
    } else if (code === 'BLOW') this.dead = true
  }
}
/** Ice (0x444ef0): a Rock with friction 1, not 9, so what stands on it alone slides */
export class Ice extends Rock {
  override readonly cls: string = 'Ice'
  override friction = 1
}
/** SuperRock (message 0x47d350: none): nothing digs or blows it */
export class SuperRock extends Land {
  override readonly cls: string = 'SuperRock'
  override message() {}
}
/** the water tiles' visit by a granny (0x43c9d0): "water_slosh" while she moves; solid while not dug; her walking
    along it (standing, faster than 0.2) sprays its "   2" particles behind her */
function waterVisit(self: Land, o: GameObj, v: Vec, t: CollisionChunk, m: CollisionChunk) {
  const n = o.newt()!
  if (0.10000000149011612 < Math.abs(n.vx) && !isPlaying('water_slosh')) playSound('water_slosh')
  if (self.timer < 0 || self.hold) solid(self, o, v, t, m)
  if (t.bottom && 0 < v.y && 0.20000000298023224 < Math.abs(n.vx)) {
    const p = self.chunk<import('./levelsystem.ts').ParticleChunk>('PART', '   2')
    if (p) {
      p.flip = 0 <= n.vx
      p.emit = 0.10000000149011612
      p.offY = -16
      p.offX = -v.x
    }
  }
}
/** LandWater (LoadData 0x445160: friction 18) */
export class LandWater extends Land {
  override readonly cls: string = 'LandWater'
  override loadData() {
    this.friction = 18
  }
  override v10: V = (o, v, t, m) => waterVisit(this, o, v, t, m)
}
/** RockWater (Rock; LoadData 0x445160) */
export class RockWater extends Rock {
  override readonly cls: string = 'RockWater'
  override loadData() {
    this.friction = 18
  }
  override v10: V = (o, v, t, m) => waterVisit(this, o, v, t, m)
}

/** 0x43c380: `o` (within it: put on its top) pushed out of the solid `self` along the axis it is less into (its box's half-sizes against the
    distance, the x ratio less 0.1); standing on it, its Newton friction at least the tile's and its move the tile's */
export function solid(self: BaseCollidable, o: GameObj, v: Vec, t: CollisionChunk, m: CollisionChunk) {
  const oc = o.coli()!,
    op = o.pos()!
  if (inside(m, oc)) {
    // within it: put on its top
    op.y = f(f(m.pos.y + m.y0) - oc.y1)
    return
  }
  const hy = v.y >= 0 ? f(Math.abs(m.y0) + Math.abs(oc.y1)) : -f(Math.abs(m.y1) + Math.abs(oc.y0))
  const hx = v.x >= 0 ? f(Math.abs(m.x0) + Math.abs(oc.x1)) : -f(Math.abs(m.x1) + Math.abs(oc.x0))
  // the ratio a float, less (or plus) 0.1 as a float (0x4f49f0)
  let rx = f(v.x / hx)
  rx = f(rx >= 0 ? rx - 0.10000000149011612 : rx + 0.10000000149011612)
  const on = o.newt(),
    mine = self.newt()
  let dx = 0,
    dy = 0
  if (Math.abs(rx) <= Math.abs(f(v.y / hy))) {
    if (Math.abs(f(hx - v.x)) <= 1) return
    dy = f(hy - v.y)
    if (on) on.vy = 0
    if (v.y > 0) {
      ;(o as { landed?: boolean }).landed = true
      if (on) {
        if (on.friction < self.friction) on.friction = self.friction
        if (mine) {
          on.moveX = f(mine.vx + mine.lastMoveX)
          on.moveY = f(mine.vy + mine.lastMoveY)
        }
      }
    }
    if (v.y >= 0) oc.bottom = true
    else oc.top = true
  } else {
    dx = f(hx - v.x)
    if (on && v.x * on.vx > 0) on.vx = 0
    if (v.x >= 0) oc.right = true
    else oc.left = true
  }
  void t
  op.x = f(op.x - dx)
  op.y = f(op.y - dy)
}

/** 0x431a50: box `b` (nearly: by 3) inside box `a` */
export function inside(a: CollisionChunk, b: CollisionChunk) {
  const k = 3
  return (
    a.y0 + a.pos.y <= b.y0 + b.pos.y + k &&
    b.y1 + b.pos.y - k <= a.y1 + a.pos.y &&
    a.x0 + a.pos.x <= b.x0 + b.pos.x + k &&
    b.x1 + b.pos.x - k <= a.x1 + a.pos.x
  )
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
/** Slide (v12 0x440030, update 0x43cb10): a ladder whose climbers, their feet 2 or more below its top (or already
    falling), slide: their top touching, no climbing up, gravity on; "<name>_slide" when one starts moving */
export class Slide extends Ladder {
  override readonly cls: string = 'Slide'
  stillWas = false // +0x4c
  still = false // +0x4d
  override v12: V = (o, v, t, m) => {
    ladderVisit(this, o, v, m, t)
    const n = o.newt()!
    const top = f(m.pos.y + m.y0)
    if (2 <= f(t.pos.y + t.y1) - top || n.gravityWas) {
      t.top = true
      if (n.vy < 0) n.vy = 0
      if (f(0.1) <= Math.abs(n.vy)) {
        if (this.stillWas) playSound(o.name.charAt(0).toLowerCase() + o.name.slice(1) + '_slide')
        n.gravity = true
        this.stillWas = false
      }
      this.still = !(f(0.1) <= Math.abs(n.vy))
    }
  }
  override update() {
    this.stillWas = this.still
    this.still = false
    return !this.dead
  }
}

/** MonkeyBars: a character that can monkey-walk, its box's top within 3 of the bars', hangs from them (+0x4c): its
    top half a pixel under theirs, its gravity off, its fall stopped, its friction at least theirs (v11, 0x43cb30).
    What collides with them visits its v26 (0x429cf0). A throwable (v6) and a crate (v7)
    pass through them: both slots are 0x429a50, which does nothing, where BaseCollidable's are 0x43c600 and 0x404630. */
export class MonkeyBars extends BaseCollidable {
  override readonly cls: string = 'MonkeyBars'
  override v6: V = () => {}
  override v7: V = () => {}
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v26')(this, o, v, t, m)
  }
  override v11: V = (o, _v, t, m) => {
    const p = o.pos()!,
      n = o.newt()
    if (!t.canMonkeyWalk) return
    const d = f(f(m.pos.y + m.y0) - f(t.pos.y + t.y0))
    if (!(-3 < d && d < 3)) return
    ;(o as GameObj & { bars: boolean }).bars = true
    p.y = f(f(m.pos.y + m.y0) + 0.5 - t.y0)
    if (n) {
      n.gravity = false
      n.vy = 0
      if (n.friction < this.friction) n.friction = this.friction
    }
  }
}

/** Conveyour (LoadData 0x43e740, message 0x440760, v12 0x43d420): solid (pushes as 0x43c380 does, but sets no
    touching flags, stops any sideways push, and its standers move at its rollSpeed); SWCH with its switchId turns it
    round ("left" / "right") */
export class Conveyour extends BaseCollidable {
  override readonly cls: string = 'Conveyour'
  override switchable = true
  rollSpeed = 0 // +0x48
  switchId = 1 // +0x4c
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'rollSpeed') this.rollSpeed = c.num()
      else if (k === 'switchId') this.switchId = int(c)
    }
  }
  override message(code: string, param: unknown) {
    if (code !== 'SWCH' || param !== this.switchId) return
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    this.rollSpeed = f(this.rollSpeed * -1)
    s.anim.play(this.rollSpeed <= 0 ? 'left' : 'right', true, false)
  }
  override v12: V = (o, v, _t, m) => {
    const oc = o.coli()!,
      op = o.pos()!
    if (inside(m, oc)) {
      op.y = f(f(m.pos.y + m.y0) - oc.y1)
      return
    }
    let hy = v.y >= 0 ? f(Math.abs(m.y0) + Math.abs(oc.y1)) : -f(Math.abs(m.y1) + Math.abs(oc.y0))
    let hx = v.x <= 0 ? -f(Math.abs(m.x0) + Math.abs(oc.x1)) : f(Math.abs(m.x1) + Math.abs(oc.x0))
    // as solid's (0x43c380): the ratios floats, less (or plus) 0.1 as a float
    let rx = f(v.x / hx)
    rx = f(rx >= 0 ? rx - 0.10000000149011612 : rx + 0.10000000149011612)
    const on = o.newt()
    if (Math.abs(rx) <= Math.abs(f(v.y / hy))) {
      if (Math.abs(f(hx - v.x)) <= 1) return
      hy = f(hy - v.y)
      hx = 0
      if (on) on.vy = 0
      if (0 < v.y) {
        ;(o as BaseMovable).landed = true
        if (on) {
          if (on.friction < this.friction) on.friction = this.friction
          on.moveX = this.rollSpeed
        }
      }
    } else {
      hx = f(hx - v.x)
      hy = 0
      if (on) on.vx = 0
    }
    op.x = f(op.x - hx)
    op.y = f(op.y - hy)
  }
}

/** Cage (LoadData 0x43e9e0, message 0x443020, v12 0x43d850, update 0x43d900): solid, and what is inside it (a cat)
    held at its place; SWCH with its switchId opens it ("opening", once), and then it is gone */
export class Cage extends BaseCollidable {
  override readonly cls: string = 'Cage'
  override switchable = true
  opened = false // +0x48
  opening = false // +0x49
  switchId = 1 // +0x4c
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) if (k === 'switchId') this.switchId = int(c)
  }
  override message(code: string, param: unknown) {
    if (code === 'SWCH' && param === this.switchId) this.open()
  }
  /** 0x440db0 */
  open() {
    if (this.opening || this.opened) return
    this.opening = true
    this.chunk<SpriteRenderChunk>('SPRT')!.anim.play('opening', false, false)
  }
  override v12: V = (o, v, t, m) => {
    if (this.opened) return
    const oc = o.coli()!
    if (!inside(m, oc)) {
      solid(this, o, v, t, m)
      return
    }
    ;(o as BaseMovable).landed = true
    const p = o.pos()!,
      mp = this.pos()!
    p.x = mp.x
    p.y = mp.y
    const n = o.newt()
    if (n) {
      n.vx = 0
      n.vy = 0
    }
  }
  override update() {
    if (this.opening && this.chunk<SpriteRenderChunk>('SPRT')!.anim.ended()) {
      this.opened = true
      return false
    }
    return !this.dead
  }
}

/** Switch (LoadData 0x4410e0: id, className): what touches it visits its v29 (0x444bf0). LEVS 0x4510a0 sends SWCH
    with its id to the level's objects of its className. */
export class Switch extends GameObj {
  override readonly cls: string = 'Switch'
  switchNo = 1 // +0x40 (its id)
  className = '' // +0x44
  pressed = false // +0x64
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'id') this.switchNo = int(c)
      else if (k === 'className') this.className = c.str()
    }
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v29')(this, o, v, t, m)
  }
  /** 0x4510a0 */
  send() {
    sendTo(this, this.className, 'SWCH', this.switchNo)
  }
}
/** PressSwitch (v7 / v10 0x43d970, update 0x4415f0): pressed by a movable or a granny each update she is on it (SWCH
    each update), "push" while pressed, else "idle" */
export class PressSwitch extends Switch {
  override readonly cls: string = 'PressSwitch'
  override v7: V = () => this.press()
  override v10: V = () => this.press()
  press() {
    this.send()
    this.pressed = true
  }
  override update() {
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    s.anim.play(this.pressed ? 'push' : 'idle', true, true)
    this.pressed = false
    return true
  }
}
/** ToggleSwitch (LoadData 0x441270, message 0x441420, update 0x43d950): starts "on"; ACTV (a granny using it, her v15)
    sends SWCH once a press and turns it "off" (and, with (multi 1), back "on") */
export class ToggleSwitch extends Switch {
  override readonly cls: string = 'ToggleSwitch'
  pressedWas = false // +0x65
  multi = false // +0x66
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) if (k === 'multi') this.multi = int(c) !== 0
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    s.when(() => s.anim.play('on', true, false))
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v15')(this, o, v, t, m)
  }
  override message(code: string) {
    if (code !== 'ACTV') return
    if (!this.pressedWas) {
      const s = this.chunk<SpriteRenderChunk>('SPRT')!
      this.send()
      const cur = s.anim.anim()?.name ?? ''
      if (cur === 'on') s.anim.play('off', true, false)
      else if (cur === 'off' && this.multi) s.anim.play('on', true, false)
    }
    this.pressed = true
  }
  override update() {
    this.pressedWas = this.pressed
    this.pressed = false
    return !this.dead
  }
}

/** Door (LoadData 0x43e8b0, message 0x443040, v12 0x43d690): solid while shut; SWCH with its switchId opens it
    (0x440b20: "opening" then "open", it collides no more); one with no switch a granny with a key opens (her v19).
    Something inside it when it shuts is put out on a free side. */
export class Door extends BaseCollidable {
  override readonly cls: string = 'Door'
  open = false // +0x48
  switchId = 1 // +0x4c
  override loadData(l: SList | null) {
    for (const [k, c] of data(l))
      if (k === 'switchId') {
        this.switchId = int(c)
        this.switchable = this.switchId >= 0
      }
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v19')(this, o, v, t, m)
  }
  override message(code: string, param: unknown) {
    if (code === 'SWCH' && param === this.switchId) this.openIt()
  }
  /** 0x440b20: true when it opens now */
  openIt() {
    if (this.open) return false
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    s.anim.setBack('open')
    s.anim.play('opening', false, true)
    const c = this.coli()!
    c.ai = AIFlag.None
    c.othersCollide = false
    this.open = true
    return true
  }
  /** 0x440cb0 */
  shut() {
    if (!this.open) return
    this.chunk<SpriteRenderChunk>('SPRT')!.anim.play('idle', true, false)
    const c = this.coli()!
    c.ai = AIFlag.WalkOn
    c.othersCollide = true
    this.open = false
  }
  override v12: V = (o, v, t, m) => {
    if (this.open) return
    if (!inside(m, t)) {
      solid(this, o, v, t, m)
      return
    }
    const p = t.pos,
      w = f(t.x1 - t.x0),
      h = f(t.y1 - t.y0 - 2),
      y = f(p.y + t.y0)
    const coli = this.man.system<CollisionsSystem>('COLI')!
    if (0 < v.x && free(coli, f(f(f(m.pos.x + m.x1) + 1)), y, w, h)) {
      p.x = f(f(m.pos.x + m.x1) - t.x0)
      return
    }
    if (!free(coli, f(f(m.pos.x + m.x0) - (t.x1 - t.x0) - 1), y, w, h)) {
      solid(this, o, v, t, m)
      return
    }
    p.x = f(f(m.pos.x + m.x0) - t.x1)
  }
}
/** Gate (message 0x43d830, update 0x440d80): a door open while its press switch is held */
export class Gate extends Door {
  override readonly cls: string = 'Gate'
  held = false // +0x54
  override message(code: string, param: unknown) {
    if (code === 'SWCH' && param === this.switchId) this.held = true
  }
  override update() {
    if (!this.held) this.shut()
    else this.openIt()
    this.held = false
    return true
  }
}
/** 0x433cc0: nothing solid (not a helper) that others collide with meeting the rectangle (a box at x, y of w by h that
    collides: 0x4319b0) among the cells' chunks */
function free(coli: CollisionsSystem, x: number, y: number, w: number, h: number) {
  for (const c of inRect(coli, x, y, w, h)) {
    if (c.helper || !c.solid || !c.othersCollide) continue
    const p = c.pos
    if (c.y0 + p.y <= y + h && y <= c.y1 + p.y && c.x0 + p.x <= x + w && x <= c.x1 + p.x) return false
  }
  return true
}

/** TeleporterTarget (LoadData 0x43eb00: id): where a teleporter sends; Teleporter (LoadData 0x43ec20: targetId): what
    touches it visits its v18 (0x445a50) */
export class TeleporterTarget extends GameObj {
  override readonly cls: string = 'TeleporterTarget'
  targetNo = 0 // +0x44 (its id)
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) if (k === 'id') this.targetNo = int(c)
  }
}
export class Teleporter extends TeleporterTarget {
  override readonly cls: string = 'Teleporter'
  targetId = -1 // +0x4c
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) if (k === 'targetId') this.targetId = int(c)
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v18')(this, o, v, t, m)
  }
}

/** Spring (v8 0x43d640, v12 0x440860): what lands on it (a cat while its AI is on) is thrown up and on (vx -150 or 150 by
    its way or facing, vy -250, no friction, dropping), the spring playing "<granny>_jump_l/_r"; not what is dropping
    already (its throw goes on as it rises out of the spring, moved on) */
export class Spring extends GameObj {
  override readonly cls: string = 'Spring'
  override v8: V = (o, v, t, m) => {
    const ai = o.chunk<import('./physics.ts').AIChunk & { active?: boolean }>('AISY')
    if (ai && ai.active) this.v12(o, v, t, m)
  }
  override v12: V = o => {
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    const n = o.newt(),
      p = o.pos()!
    const mv = o as GameObj & { dropping: boolean; landed: boolean }
    // thrown once: not again while it is still in the air from it (+0x4d), nor what has no velocity
    if (!n || mv.dropping) return
    mv.dropping = true
    mv.landed = false
    p.x = this.pos()!.x
    p.y = f(p.y - 2)
    const who = o.name === 'Granny' ? 'granny_' : o.name === 'Kamila' ? 'kamila_' : o.name === 'Mavis' ? 'mavis_' : ''
    if (n.vx < 0 || (n.vx === 0 && p.facing === Facing.Left)) {
      n.vx = -150
      n.vy = -250
      s.anim.play(who + 'jump_l', false, true)
    } else if (0 < n.vx || (n.vx === 0 && p.facing !== Facing.Left)) {
      n.vx = 150
      n.vy = -250
      s.anim.play(who + 'jump_r', false, true)
    }
    n.friction = 0
  }
}

/** AirJet (collided-by 0x445230: the other's v20): a granny with an umbrella is blown up */
export class AirJet extends GameObj {
  override readonly cls: string = 'AirJet'
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v20')(this, o, v, t, m)
  }
}

/** Vine (LoadData 0x43de70, v12 0x43ef00, update 0x4416e0; start 0x441990): a ladder from its tile to the top, not
    climbable till watered (a granny with the watercan meeting its "   2" box, her v14): then it grows a tile a
    segment (its next SPRT chunk, n, 32 higher, "grow_top", the one below "grow"), up to its box's top; grown, all
    "grown" and the top "grown_top". Climbable as high as it has grown (1.1 a segment). */
export class Vine extends Ladder {
  override readonly cls: string = 'Vine'
  growing = false // +0x4c
  segments = 0 // +0x50
  top0 = 0 // the box's top as made (COLI +0x5c)
  override loadData() {
    // the box's top made a whole number of tiles above its tile's top (its init's top kept: +0x5c)
    const c = this.coli()!
    this.top0 = c.y0
    c.ai &= ~AIFlag.Climb
    c.y0 = f(-Math.abs(Math.trunc(Math.trunc(c.y0) / 32)) * 32 - 16)
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v14')(this, o, v, t, m)
  }
  /** 0x441990 */
  grow() {
    if (this.growing) return
    const c = this.coli()!
    this.segments = 0
    this.chunk<SpriteRenderChunk>('SPRT')!.anim.play('grow_top', false, false)
    this.growing = true
    c.ai |= AIFlag.WalkOn | AIFlag.Climb
    playSound('vine_grow')
  }
  override v12: V = (o, v, t, m) => {
    if (this.growing && v.y <= this.segments * 1.1 * 32) ladderVisit(this, o, v, m, t)
  }
  private segment(n: number) {
    return (this.chunks.get('SPRT') ?? [])[n] as SpriteRenderChunk | undefined
  }
  override update() {
    const s = this.segment(this.segments)
    const c = this.coli()!
    if (s && s.anim.ended()) {
      this.segments++
      const top = f(-this.segments * 32)
      if (top <= this.top0) {
        for (let i = 0; i < this.segments - 1; i++) this.segment(i)?.anim.play('grown', true, false)
        this.segment(this.segments - 1)?.anim.play('grown_top', true, false)
        c.y0 = this.top0
      } else {
        const n = this.man.addChunk<SpriteRenderChunk>(this, 'SPRT', '')
        this.man.resolve(this)
        n.shiftY = top
        c.y0 = top
        if (s.anim.set) n.anim.setFile(s.anim.set)
        n.anim.play('grow_top', false, false)
        s.anim.play('grow', true, false)
      }
    }
    return !this.dead
  }
}

/** FakeLand (LoadData 0x43c8e0, v12 0x43c900): solid till something lands on it within 15 of its middle; then its
    second look ("   1", hidden till then) shows, "fake_tile" sounds, and it is solid no more */
export class FakeLand extends BaseCollidable {
  override readonly cls: string = 'FakeLand'
  revealed = false // +0x48
  override loadData() {
    this.chunk<LandRenderChunk>('LRND', '   1')?.hide()
  }
  override v12: V = (o, v, t, m) => {
    if (this.revealed) return
    if (0 < v.y && Math.abs(v.x) < 15) {
      this.revealed = true
      this.chunk<LandRenderChunk>('LRND', '   1')?.show()
      playSound('fake_tile')
      return
    }
    solid(this, o, v, t, m)
  }
}

/** CrumblingTile (v12 0x440fb0, update 0x440e60): stood on, it crumbles ("crumbling", once); crumbled, it lets all
    through for 10 seconds ("crumbled"), then is back ("idle") */
export class CrumblingTile extends BaseCollidable {
  override readonly cls: string = 'CrumblingTile'
  timer = -1 // +0x48
  override v12: V = (o, v, t, m) => {
    if (this.timer > 0) return
    this.chunk<SpriteRenderChunk>('SPRT')!.anim.play('crumbling', false, false)
    solid(this, o, v, t, m)
  }
  override update(dt: number) {
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    if (this.timer <= 0) {
      if (s.anim.ended()) {
        this.timer = 10
        s.anim.play('crumbled', true, true)
      }
    } else {
      this.timer = f(this.timer - dt)
      if (this.timer <= 0) s.anim.play('idle', true, true)
    }
    return true
  }
}

/** Bog (v11 0x4432e0): a character in it is sent BOG\0 */
export class Bog extends GameObj {
  override readonly cls: string = 'Bog'
  override v11: V = o => {
    this.man.system<MessageSystem>('MSGS')!.post(o as unknown as Receiver, 'BOG\0', 0)
  }
}

/** Bonus (v10 0x43fba0, update 0x43def0): Granny takes it ("pop", once, it collides no more); when that ends it is
    gone and the level counts it (0x452e20) */
export class Bonus extends GameObj {
  override readonly cls: string = 'Bonus'
  override v10: V = () => {
    this.coli()!.othersCollide = false
    this.chunk<SpriteRenderChunk>('SPRT')!.anim.play('pop', false, false)
  }
  override update(): boolean | Promise<boolean> {
    if (!this.chunk<SpriteRenderChunk>('SPRT')!.anim.ended()) return true
    return this.man
      .system<LevelSystem>('LEVS')!
      .bonusGained()
      .then(() => false)
  }
}

/** CatExit (LoadData 0x43cc10, update 0x43cc70, draw 0x4439d0): a cat in is worth 10 more points than the one before
    it, if that one was less than 2 seconds before; for those 2 seconds the points of the run ("10", "20", ...) stand in
    a column over it, fading out */
export class CatExit extends GameObj {
  override readonly cls: string = 'CatExit'
  timer = 0 // +0x44: the time left to the run
  count = 0 // +0x48: the cats in the run
  override loadData() {
    this.count = 0
    this.timer = -1
  }
  /** 0x43cc30 */
  catIn(g: GameObject | null) {
    this.timer = 2
    this.count++
    catIn(this.man.system<LevelSystem>('LEVS')!, g, this.count)
  }
  override update(dt: number) {
    this.timer = f(this.timer - dt)
    if (this.timer < 0) this.count = 0
    return true
  }
  /** the run's points, in the tooltip font, centred on it, the column's bottom 16 above its middle; each line as
      tall as the font less 10; the alpha the time left * 127.5 (at most 255) */
  override draw() {
    if (!(0 < this.timer)) return
    const font = fonts.tooltip
    const p = this.pos()!
    const h = font.height
    let y = f(p.y - 16 - (h - 10) * this.count)
    const alpha = Math.min(255, Math.trunc(this.timer * 255 * 0.5))
    for (let i = 0; i < this.count; i++) {
      const s = String(10 * (i + 1))
      const x = f(p.x - font.width(s, 1) * 0.5)
      showText({ font, s, x, y, scale: 1, rgb: 0xffffff, alpha: alpha / 255 })
      y = f(h - 10 + y)
    }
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
  /** 0x440200 */
  override loadData() {
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    s.when(() => s.anim.play('idle', true, true))
  }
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
/** FxParticles (update 0x4048e0): gone when its time (+0x44) is up */
export class FxParticles extends GameObj {
  override readonly cls: string = 'FxParticles'
  life = 1 // +0x44
  override update(dt: number) {
    this.life = f(this.life - dt)
    return 0 < this.life
  }
}
export class Collectible extends GameObj {
  override readonly cls: string = 'Collectible'
  /** 0x43fa00: Granny takes it: an FxParticles of gfx/fx/collectible.prt where it was, giving off for 0.1 seconds,
      gone after 3 */
  override v10: V = o => {
    this.man.system<LevelSystem>('LEVS')!.collectibleGained(o)
    this.dead = true
    playSound('collectible_gained')
    const p = this.pos()!
    const fx = this.man.create('FxParticles') as FxParticles
    const fp = fx.pos()!
    fp.x = p.x
    fp.y = p.y
    const pc = fx.chunk<ParticleChunk>('PART')!
    loadEmitter(pc.em, 'gfx/fx/collectible.prt')
    pc.emit = 0.10000000149011612
    fx.life = 3
    this.man.resolve(fx)
    this.man.add(fx)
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
  trueTutorial = true // +0x48: the level is a tutorial (its first Tutorial's: dying costs no life, RSTR skips it)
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
    // at depth 50 (0x4f5610)
    for (const a of this.arrows) atDepth(50, () => drawFrame(this.arrow, a.x, a.y, 0, 1, 1, 1, 0, 0xffffff))
  }
}

/** BaseMovable (ctor 0x4315d0): what moves; its flags from the collisions, fresh each update (0x43c610 keeps them as
    the previous ones and clears them; below y 816 it is gone): landed (+0x40, standing on something solid), ladder
    (+0x44, the ladder it overlaps to climb), top (+0x48, the ladder it can stand on), bars (+0x4c) */
export class BaseMovable extends GameObj {
  override readonly cls: string = 'BaseMovable'
  landed = false // +0x40
  ladder: GameObj | null = null // +0x44
  top: GameObj | null = null // +0x48
  bars = false // +0x4c
  dropping = false // +0x4d
  landedWas = false // +0x4e
  ladderWas: GameObj | null = null // +0x50
  topWas = false // +0x54
  barsWas = false // +0x55
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v12')(this, o, v, t, m)
  }
  /** 0x43c610 */
  movableUpdate() {
    this.landedWas = this.landed
    this.ladderWas = this.ladder
    this.topWas = this.top !== null
    this.barsWas = this.bars
    this.landed = false
    this.ladder = null
    this.top = null
    this.bars = false
    return this.pos()!.y <= 816
  }
  override update(_dt: number): boolean | Promise<boolean> {
    return this.movableUpdate()
  }
}

/** Crate (ctor 0x445280, update 0x4404c0; what meets it visits it through v7 0x43e720, a granny v10 0x43e700, a movable
    v12 0x43e6e0, all 0x43cff0): pushed along the ground by what walks into it (its friction then at least the
    crate's pushing one, 20), stood on (that one's friction at least 9, its move the crate's), falls straight ("crate_drop"
    starting, "crate_crash" landing), "move" while it slides; on a ladder's top it rests on the tile grid; fallen out of
    the level, it is back where it was made */
export class Crate extends BaseMovable {
  override readonly cls: string = 'Crate'
  pushFriction = 20 // +0x5c
  standFriction = 9 // +0x60
  wasLandedU = true // +0x64
  constructor() {
    super()
    this.landed = true
  }
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    visit('v7')(this, o, v, t, m)
  }
  override v7: V = (o, v) => this.push(o, v, true, true)
  override v10: V = (o, v) => this.push(o, v, false, false)
  override v12: V = (o, v) => this.push(o, v, true, false)
  /** 0x43cff0: `o` against the crate */
  push(o: GameObj, v: Vec, notGranny: boolean, flags: boolean) {
    const oc = o.coli()!,
      op = o.pos()!,
      mp = this.pos()!,
      mc = this.coli()!
    if (inside(mc, oc)) {
      op.y = f(f(mc.pos.y + mc.y0) - oc.y1)
      return
    }
    let hy = v.y >= 0 ? f(Math.abs(mc.y0) + Math.abs(oc.y1)) : -f(Math.abs(mc.y1) + Math.abs(oc.y0))
    let hx = v.x <= 0 ? -f(Math.abs(mc.x0) + Math.abs(oc.x1)) : f(Math.abs(mc.x1) + Math.abs(oc.x0))
    // as solid's (0x43c380): the ratios floats, less (or plus) 0.1 as a float
    let rx = f(v.x / hx)
    rx = f(rx >= 0 ? rx - 0.10000000149011612 : rx + 0.10000000149011612)
    const on = o.newt()!,
      mine = this.newt()!
    if (Math.abs(rx) <= Math.abs(f(v.y / hy))) {
      if (Math.abs(f(hx - v.x)) <= Math.abs(on.vx) * 0.03333333507180214 + 1) return
      hy = f(hy - v.y)
      hx = 0
      if (0 < v.y * on.vy) on.vy = 0
      if (v.y <= 0) {
        if (flags) {
          mc.bottom = true
          mine.vy = 0
          return
        }
        if (f(mc.y1 + mc.pos.y) - f(oc.pos.y + oc.y0) <= 16) return
        op.y = f(f(mc.y0 + mc.pos.y) - oc.y1)
      } else {
        ;(o as BaseMovable).landed = true
        if (on.friction < this.standFriction) on.friction = this.standFriction
        on.moveX = mine.vx
        on.moveY = mine.vy
        if (flags) {
          mc.top = true
          mc.right = true
          mc.left = true
          on.vy = 0
        }
      }
    } else {
      const pushing = on.lastMoveX + on.lastVx
      if (this.wasLandedU && !notGranny && (pushing <= 0 || !mc.rightWas) && (0 <= pushing || !mc.leftWas)) {
        mp.x = v.x <= 0 ? f(f(oc.pos.x + oc.x0) - Math.abs(mc.x1)) : f(Math.abs(mc.x0) + f(oc.pos.x + oc.x1))
        if (on.friction < this.pushFriction && 0 <= pushing * v.x) on.friction = this.pushFriction
        if (Math.abs(on.vx) < Math.abs(mine.vx)) return
        mine.vx = on.vx
        return
      }
      hx = f(hx - v.x)
      hy = 0
      if (0 < on.lastVx * v.x) on.vx = 0
      if (flags) {
        if (v.x <= 0) {
          mc.right = true
          oc.left = true
        } else {
          mc.left = true
          oc.right = true
        }
      }
    }
    op.x = f(op.x - hx)
    op.y = f(op.y - hy)
  }
  override update(dt: number) {
    const n = this.newt()!,
      c = this.coli()!,
      p = this.pos()!,
      s = this.chunk<SpriteRenderChunk>('SPRT')!
    this.landed = this.landed || (this.top !== null && this.ladder === null) || this.bars
    if (!this.landed && this.wasLandedU && 0 < dt) playSound('crate_drop')
    if (this.landed) {
      if (!this.wasLandedU && 0 < dt) {
        playSound('crate_crash')
        stopSound('crate_drop')
      }
      this.dropping = false
    }
    if (this.dropping) n.airFriction = 0
    if (!this.landed && this.top === null && !this.dropping) n.vx = 0
    if (!this.landed || Math.abs(n.vx) <= f(0.1)) s.anim.play('idle', true, false)
    else s.anim.play('move', true, false)
    if (this.top !== null && this.ladder === null) {
      n.vy = 0
      p.y = f(Math.floor(f(p.y / 32)) * 32 + Math.abs(c.y1))
    }
    this.wasLandedU = this.landed
    if (!this.movableUpdate()) {
      p.x = p.x0
      p.y = p.y0
      this.landed = true
      this.wasLandedU = true
    }
    return true
  }
}

/** 0x43e310: a character over a ladder: within 18 of its middle it may stand on its top (+0x48) when its box can
    (+0x33); its box's edge at the ladder's (within its fall this update, at least 4) it stands on the top, else, within
    18, it is on the ladder (+0x44) when it can climb (+0x32). Either way its gravity is off for the update and its
    friction at least the ladder's. (The test of its height against the top always passes.) */
export function ladderVisit(self: BaseCollidable, o: GameObj, v: Vec, mine: CollisionChunk, oc: CollisionChunk) {
  const ch = o as GameObj & { top: GameObj | null; ladder: GameObj | null }
  const c = o.coli()!
  const edge = f(v.y >= 0 ? Math.abs(c.y1) + Math.abs(mine.y0) : Math.abs(c.y0) + Math.abs(mine.y1))
  const n = o.newt()
  const d = n ? Math.max(4, f(n.vy * f(1 / 30))) : 1
  let b = false
  // (0x43e310 also asks that its y's whole part less its y be at most d: always so)
  if (Math.abs(v.x) < 18 && oc.canStandOnLadder) {
    ch.top = self
    b = true
  }
  if (Math.abs(f(Math.abs(v.y) - edge)) > d) {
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

/** MovingTile (LoadData 0x43e4e0: extLow, extHigh, horizontal; update 0x43cca0; v12 0x43ce80): moves (its velocity,
    +x or -x by its facing) between its extents, there turning round after a 0.75 second stop. What it carries
    stands on its top (its "   2" box): put on it unless climbing or hanging, landed within 9; its own box only
    pushes out what is within 8 of its top */
export class MovingTile extends BaseCollidable {
  override readonly cls: string = 'MovingTile'
  horizontal = true // +0x48
  pause = 0.75 // +0x50
  lowX = -1 // +0x54
  lowY = -1 // +0x58
  highX = -1 // +0x5c
  highY = -1 // +0x60
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'extLow') {
        this.lowX = f(c.num())
        this.lowY = f(c.num())
      } else if (k === 'extHigh') {
        this.highX = f(c.num())
        this.highY = f(c.num())
      } else if (k === 'horizontal') this.horizontal = int(c) !== 0
    }
  }
  override v12: V = (o, v, t, m) => this.carry(o, v, t, m)
  /** 0x43ce80 */
  carry(o: GameObj, v: Vec, t: CollisionChunk, m: CollisionChunk) {
    const gap = f(f(t.pos.y + t.y1) - f(m.pos.y + m.y0))
    if (m.id === '   2') {
      if (!(Math.abs(gap) < 8)) return
      const mo = o as GameObj & { ladderWas: unknown; barsWas: boolean; landed: boolean }
      const c = this.coli()!
      if (mo.ladderWas === null && !mo.barsWas) o.pos()!.y = f(f(c.pos.y + c.y0) - t.y1 + 1.5)
      o.newt()!.vy = 0
      if (f(t.pos.y + t.y1) - f(m.pos.y + m.y0) < 9) mo.landed = true
    } else if (Math.abs(gap) < 8) solid(this, o, v, t, m)
  }
  override update(dt: number) {
    const p = this.pos()!,
      c = this.coli()!,
      n = this.newt()!
    n.airFriction = 0
    if (0 < this.pause) {
      this.pause = f(this.pause - dt)
      n.vx = 0
      n.vy = 0
      return !this.dead
    }
    if (!this.horizontal) {
      if (this.lowY <= f(c.pos.y + c.y0) && f(c.y1 + c.pos.y) <= this.highY) {
        n.vy = p.facing === Facing.Left ? -n.vy0 : n.vy0
        return !this.dead
      }
      this.pause = 0.75
      n.vy = 0
      p.facing = p.facing === Facing.Left ? Facing.Right : Facing.Left
      if (f(c.pos.y + c.y0) < this.lowY) p.y = f(this.lowY - c.y0)
      else p.y = f(this.highY - c.y1)
      return !this.dead
    }
    if (this.lowX <= f(c.pos.x + c.x0) && f(c.x1 + c.pos.x) <= this.highX) {
      n.vx = p.facing === Facing.Left ? -n.vx0 : n.vx0
      return !this.dead
    }
    this.pause = 0.75
    n.vx = 0
    p.facing = p.facing === Facing.Left ? Facing.Right : Facing.Left
    if (f(c.pos.x + c.x0) < this.lowX) p.x = f(this.lowX - c.x0)
    else p.x = f(this.highX - c.x1)
    return !this.dead
  }
}

/** Elevator (LoadData 0x43ed40, update 0x43da20, v10 0x43dcf0): carries the granny on it up or down (her last
    up/down press, 30 a second) between its extents, stopping at each cell's middle it passes; 3 seconds without her
    it goes back to where it was put. "elevator_start", "elevator_loop" while it moves */
export class Elevator extends MovingTile {
  override readonly cls: string = 'Elevator'
  up = false // +0x68
  down = false // +0x69
  ridden = false // +0x6a
  wasAbove = false // +0x6b
  speed = 30 // +0x6c
  homeY = 0 // +0x70
  idle = 3 // +0x74
  constructor() {
    super()
    this.horizontal = false
  }
  override loadData(l: SList | null) {
    super.loadData(l)
    this.horizontal = false
    const p = this.pos()
    if (p) this.homeY = p.y
  }
  override v10: V = (o, v, t, m) => {
    if (m.id === '   2') {
      this.ridden = true
      const g = o as GameObj & { lU: boolean; lD: boolean }
      this.up = g.lU
      this.down = g.lD
    }
    this.carry(o, v, t, m)
  }
  override update(dt: number) {
    const c = this.coli()!,
      n = this.newt()!,
      p = this.pos()!
    const r = f(p.y % 32)
    const above = r > 16
    const still = n.vy === 0
    if (0 < n.vy && !this.wasAbove && above) {
      p.y = f(Math.trunc(p.y / 32) * 32 + 16)
      n.vy = 0
    }
    if (n.vy < 0 && this.wasAbove && !above) {
      p.y = f(Math.trunc(p.y / 32) * 32 + 16)
      n.vy = 0
    }
    let home = false
    this.idle = this.ridden ? 3 : f(this.idle - dt)
    if (this.idle < 0) {
      home = true
      if (this.homeY < p.y) this.up = true
      else if (p.y < this.homeY) this.down = true
    }
    if (this.up && !this.down && (this.ridden || home)) n.vy = -this.speed
    if (this.down && !this.up && (this.ridden || home)) n.vy = this.speed
    this.up = this.down = this.ridden = false
    if (f(c.pos.y + c.y0) < this.lowY && n.vy < 0) n.vy = 0
    if (this.highY < f(c.pos.y + c.y1) && 0 < n.vy) n.vy = 0
    this.wasAbove = above
    if (still && 0.10000000149011612 < Math.abs(n.vy)) playSound('elevator_start')
    if (0.10000000149011612 < Math.abs(n.vy) && !isPlaying('elevator_start') && !isPlaying('elevator_loop'))
      playSound('elevator_loop')
    if (Math.abs(n.vy) < 0.10000000149011612) {
      stopSound('elevator_loop')
      stopSound('elevator_start')
    }
    return true
  }
}

/** CounterBalance (LoadData 0x43ed80: id, group; message 0x43dd30, update 0x43dd90, v10 0x43f110): a granny stepping
    onto one (its "   2" box) sends its group's SWCA (group 0) or SWCB to the level's counter balances of its id:
    those of that group go down, the others up (30 a second), each till its extent ("counterbalance") */
export class CounterBalance extends MovingTile {
  override readonly cls: string = 'CounterBalance'
  override switchable = true
  group = CounterGroup.A // +0x68
  no = 1 // +0x6c (its id)
  up = false // +0x70
  down = false // +0x71
  touched = false // +0x72
  touchedWas = false // +0x73
  speed = 30 // +0x74
  constructor() {
    super()
    this.horizontal = false
  }
  override loadData(l: SList | null) {
    super.loadData(l)
    this.horizontal = false
    for (const [k, c] of data(l)) {
      if (k === 'id') this.no = int(c)
      else if (k === 'group') this.group = int(c)
    }
  }
  override message(code: string, param?: unknown) {
    if (this.no !== param) return
    if (code === 'SWCA') {
      this.down = this.group === CounterGroup.A
      this.up = !this.down
    } else if (code === 'SWCB') {
      this.down = this.group === CounterGroup.B
      this.up = !this.down
    }
  }
  override v10: V = (o, v, t, m) => {
    if (m.id !== '   2') {
      this.carry(o, v, t, m)
      return
    }
    if (!this.touchedWas) {
      sendTo(this, this.creator, this.group === CounterGroup.A ? 'SWCA' : 'SWCB', this.no)
      playSound('counterbalance')
    }
    this.touched = true
  }
  override update() {
    const c = this.coli()!,
      n = this.newt()!
    if (this.up && !this.down) n.vy = -this.speed
    if (this.down && !this.up) n.vy = this.speed
    this.touchedWas = this.touched
    this.touched = false
    if (f(c.pos.y + c.y0) < this.lowY && n.vy < 0) {
      n.vy = 0
      this.up = false
    }
    if (this.highY < f(c.pos.y + c.y1) && 0 < n.vy) {
      n.vy = 0
      this.down = false
    }
    return true
  }
}

/** 0x4510a0: a message to the level's objects of a class */
export function sendTo(from: GameObject, cls: string, code: string, param: unknown) {
  for (const o of [...from.man.objects]) if ((o as GameObj).switchable && o.creator === cls) o.message(code, param)
}

/** LightSwitch (LoadData 0x43fc50, message 0x43fd40, update 0x43df40, v10 0x4427e0): a granny going through one (her
    side of it, or her being above or below its middle less 3, changing while she touches it) turns the level's lights
    off ("<her name>_light_off") or on again ("_light_on"): every LightSwitch gets " OFF" ("turn_off", then "off") or
    "  ON" ("turn_on", then "on") */
export class LightSwitch extends GameObj {
  override readonly cls: string = 'LightSwitch'
  override switchable = true
  touching = false // +0x44
  touchingWas = false // +0x45
  left = false // +0x46
  above = false // +0x47
  constructor() {
    super()
    lights.on = true
  }
  override loadData() {
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    s.when(() => {
      s.anim.setBack('on')
      s.anim.play('on', false, true)
    })
  }
  override message(code: string) {
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    if (code === '  ON') {
      s.anim.setBack('on')
      s.anim.play('turn_on', false, true)
    } else if (code === ' OFF') {
      s.anim.setBack('off')
      s.anim.play('turn_off', false, true)
    }
  }
  override v10: V = (o, v) => {
    const left = v.x < 0,
      above = v.y < 3
    if (this.touchingWas && (left !== this.left || above !== this.above)) {
      const who = o.name.charAt(0).toLowerCase() + o.name.slice(1)
      if (!lights.on) {
        lights.on = true
        playSound(who + '_light_on')
        sendTo(this, 'LightSwitch', '  ON', 0)
      } else {
        lights.on = false
        playSound(who + '_light_off')
        sendTo(this, 'LightSwitch', ' OFF', 0)
      }
    }
    this.touching = true
    this.left = left
    this.above = above
  }
  override update() {
    this.touchingWas = this.touching
    this.touching = false
    return true
  }
}

/** Bridge (LoadData 0x4425c0: switchId; message 0x442510, v12 0x43dec0, update 0x441a70): while its switch is held
    (SWCH with its id each update) it grows a piece (32) at a time towards its box's far side, left or right of it by
    which side its box reaches past (its sprite chunks -1, -2...: prefix "left_" or "right_", "base_grow_top",
    "grow_top", "grow_second", "grow", then "grown", "grown_top"); let go, it shrinks back ("shrink_top",
    "shrink_second", "shrink"), a piece at a time. Solid (and walked on) only while held */
export class Bridge extends BaseCollidable {
  override readonly cls: string = 'Bridge'
  override switchable = true
  pressed = false // +0x48
  pressedWas = false // +0x49
  growing = false // +0x4a
  shrinking = false // +0x4c
  n = 0 // +0x50
  switchId = 1 // +0x54
  prefix = '' // +0x58
  dir = 1 // +0x74
  private seg(i: number) {
    return this.chunk<SpriteRenderChunk>('SPRT', i === 0 ? '' : String(i))
  }
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) if (k === 'switchId') this.switchId = int(c)
    const c = this.coli()!
    if (c.x0 < -16 && 16 < c.x1) c.x0 = -15
    if (-16 <= c.x0) {
      this.prefix = 'right_'
      this.dir = 1
    } else {
      this.prefix = 'left_'
      this.dir = -1
    }
    const s = this.chunk<SpriteRenderChunk>('SPRT')!
    s.when(() => s.anim.play(this.prefix + 'idle', true, false))
  }
  override message(code: string, param?: unknown) {
    if (code !== 'SWCH' || param !== this.switchId) return
    if (!this.pressedWas && this.n === 0 && !this.growing && !this.shrinking)
      this.chunk<SpriteRenderChunk>('SPRT')!.anim.play(this.prefix + 'base_grow_top', false, false)
    this.pressed = true
  }
  override v12: V = (o, v, t, m) => {
    if (this.pressedWas) solid(this, o, v, t, m)
  }
  private shrinkAll() {
    this.n--
    for (let i = 0; i < this.n; i++) this.seg(-i)?.anim.play(this.prefix + (i === 0 ? 'base_shrink' : 'shrink'), true, false)
    this.seg(-this.n)?.anim.play(this.prefix + (this.n === 0 ? 'base_shrink_top' : 'shrink_top'), false, false)
  }
  override update() {
    const c = this.coli()!
    const P = this.prefix
    let skip = false
    if (!this.growing && this.n === 0) {
      const a = this.chunk<SpriteRenderChunk>('SPRT')!.anim
      const ready = a.ended() || a.name === 'left_idle' || a.name === 'right_idle'
      if (ready) {
        a.play(P + 'idle', false, false)
        this.shrinking = false
        if (this.pressed) {
          a.play(P + 'base_grow_top', false, false)
          this.growing = true
          skip = true
        }
      } else if (this.pressed) skip = true
    } else if (this.pressed) skip = true
    if (!skip && !this.growing && !this.shrinking && 0 < this.n) {
      if (this.pressedWas) this.shrinkAll()
      this.shrinking = true
    }
    if (this.pressed && !this.pressedWas && !this.shrinking) this.growing = true
    c.ai = this.pressed ? AIFlag.WalkOn : AIFlag.None
    if (!this.growing) {
      if (this.shrinking) this.shrinkStep()
    } else this.growStep()
    this.pressedWas = this.pressed
    this.pressed = false
    return !this.dead
  }
  private shrinkStep() {
    const P = this.prefix
    const top = this.seg(this.n),
      bottom = this.seg(-this.n)
    if (!(top && top.anim.ended()) && !(bottom && bottom.anim.ended())) return
    if (f(this.n * 32) <= 0) {
      this.shrinking = false
      return
    }
    if (this.n < 1) this.seg(-this.n)!.anim.play(P + 'idle', true, false)
    else this.man.removeChunk(this, 'SPRT', String(-this.n))
    this.n--
    const a = this.seg(1 - this.n),
      b = this.seg(2 - this.n),
      cc = this.seg(-this.n)!
    cc.anim.play(P + (this.n === 0 ? 'base_shrink_top' : 'shrink_top'), false, false)
    a?.anim.play(P + (this.n === 1 ? 'base_shrink_second' : 'shrink_second'), false, false)
    b?.anim.play(P + (this.n !== 2 ? 'shrink' : 'base_shrink'), true, false)
  }
  private growStep() {
    const P = this.prefix
    const c = this.coli()!
    const last = this.seg(-this.n)
    if (!last || !last.anim.ended()) return
    this.n++
    const len = f(this.n * 32)
    const ext = this.dir === 1 ? c.x1 : Math.abs(c.x0)
    if (ext <= len) {
      for (let i = 0; i < this.n - 1; i++) this.seg(-i)?.anim.play(P + (i === 0 ? 'base_grown' : 'grown'), true, false)
      this.seg(1 - this.n)?.anim.play(P + (this.n === 1 ? 'base_grown_top' : 'grown_top'), true, false)
      this.growing = false
      if (!this.pressed && 0 < this.n) {
        this.shrinkAll()
        this.shrinking = true
      }
      return
    }
    const nc = this.man.addChunk<SpriteRenderChunk>(this, 'SPRT', String(-this.n))
    const b = this.seg(2 - this.n)
    nc.shiftX = f(this.dir * len)
    nc.shiftY = -12
    if (last.anim.set) nc.anim.setFile(last.anim.set)
    nc.anim.play(P + 'grow_top', false, false)
    this.man.resolve(this)
    last.anim.play(P + (this.n === 1 ? 'base_grow_second' : 'grow_second'), false, false)
    b?.anim.play(P + (this.n === 2 ? 'base_grow' : 'grow'), true, false)
  }
}

/** KittyGate (Door; LoadData 0x4444f0: catsToOpen; message 0x443040, v8 0x444280, v12 0x43ded0, update 0x43f8e0):
    takes in cats (one at its "   2" box's middle, standing: unseen, still, its AI off, at the box's place) till it has
    as many as it wants (its TEXT the number still wanted); then it opens ("opening", "open") and lets them all go.
    A cat near it walks to it ("cat_enter"), following nobody. Solid while it still wants cats. SWCH with its switch
    id opens it as a door */
export class KittyGate extends Door {
  override readonly cls: string = 'KittyGate'
  inside: GameObj[] = [] // +0x54
  wanted = 0 // +0x60
  /** 0x443ea0 */
  setWanted(n: number) {
    this.wanted = n
    const t = this.chunk<import('../engine/systems.ts').TextRenderChunk>('TEXT')
    if (t) t.text = String(n)
  }
  override loadData(l: SList | null) {
    this.setWanted(1)
    for (const [k, c] of data(l)) if (k === 'catsToOpen') this.setWanted(int(c))
  }
  override v8: V = (o, v, _t, m) => {
    if (m.id !== '   2') return
    const cat = o as GameObj & { wasStanding: boolean; wasLadder: boolean }
    if (this.wanted < 1 || !(Math.abs(v.x) < 3) || v.y < -1 || Number.isNaN(v.y)) {
      if (0 < this.wanted && cat.wasStanding && !cat.wasLadder) {
        const ai = o.chunk<import('./physics.ts').AIChunk & { active: boolean; timer: number; target: unknown }>('AISY')!
        o.message(0 <= v.x ? 'RGHT' : 'LEFT', 0)
        if (ai.active && -1 <= v.y) {
          ai.timer = -1
          ai.target = null
          this.chunk<SpriteRenderChunk>('SPRT')!.anim.play('cat_enter', false, true)
        }
      }
      return
    }
    const ai = o.chunk<import('./physics.ts').AIChunk & { active: boolean }>('AISY')!
    const n = o.newt()!,
      c = o.coli()!
    n.useGravity = false
    o.chunk<SpriteRenderChunk>('SPRT')!.visible = false
    c.collides = false
    this.setWanted(this.wanted - 1)
    ai.active = false
    this.inside.push(o)
    c.pos.x = m.pos.x
    c.pos.y = m.pos.y
    if (this.wanted === 0) {
      const s = this.chunk<SpriteRenderChunk>('SPRT')!
      s.anim.setBack('open')
      s.anim.play('opening', false, true)
    }
  }
  override v12: V = (o, v, t, m) => {
    if (m.id === '   2' || this.wanted < 1) return
    solid(this, o, v, t, m)
  }
  override update() {
    if (this.wanted !== 0) return true
    for (const o of this.inside) {
      const ai = o.chunk<import('./physics.ts').AIChunk & { active: boolean }>('AISY')!
      ai.active = true
      o.newt()!.useGravity = true
      o.chunk<SpriteRenderChunk>('SPRT')!.visible = true
      o.coli()!.collides = true
    }
    const c = this.coli()!
    c.ai = AIFlag.None
    c.othersCollide = false
    const t = this.chunk<import('../engine/systems.ts').TextRenderChunk>('TEXT')
    if (t) t.text = ''
    this.inside = []
    return true
  }
}
