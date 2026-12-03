/* More map objects, ported from prog.exe:
     SpringBlock     vtable 0x4cd52c  (tile 68)    throws Granny, a cat or a crate up and sideways
     Teleport        vtable 0x4cd854  (tiles 34-43) sends Granny to the TeleportTarget of the same landing number
     TeleportTarget  vtable 0x4cd92c  (tiles 44-53)
     Pirate          vtable 0x4cb76c  (tile 28)    a bonus heart: every one taken ends a bonus level
     Switch          vtable 0x4cdc9c  (tiles 81, 84, 87) cage, gate and conveyor switches, linked by <number>
     Cage            vtable 0x4ceacc  a solid cage round a caged object (<caged> n), opened by the cage switch of group n
   Drawing happens inside update, as in the original. */
import { single, ftol, rand } from './float.ts'
import { playTable } from '../audio.ts'
import { AnimSet } from './anim.ts'
import { FromToParticleEffect, vector } from './fx.ts'
import type { Rect } from './geom.ts'
import { MapObject, GameObject, type GameMap, type Rec } from './world.ts'
import { AnimObject } from './objects.ts'
import { MovingObject, Grandma, Character } from './actors.ts'
import {
  CatGateState,
  CharState,
  CrumbleState,
  DoorState,
  GrannySub,
  Item,
  Side,
  SwitchKind,
  TeleportState,
  TileType,
} from './codes.ts'

/** SpringBlock: slot 0 0x44f160 reads vx, vy (the throw), gravity, air_friction (globals) and crate_jumps; slot 2 0x44f2d0;
    slot 13 0x44f390 (a small target on top: x + w*0.4, w*0.2, y + h*0.9, h*0.1); slot 26 0x457950 crate, 27 0x457850 cat,
    29 0x457750 Granny; slot 34 0x44f2a0 */
export class SpringBlock extends AnimObject {
  vx = 0
  vy = 0 // 0x4ed1ec / 0x4ed1f0
  crateJumps = false // +0x5d
  playing = false // +0x5c
  wait = 0 // +0x58
  constructor() {
    super()
    this.reportsTouches = true
    this.type = TileType.SpringBlock
  }
  init() {
    const t = this.game.data.types[this.tile]
    this.build(t?.set ?? 'spring_block')
    this.anim.play('idle')
    this.vx = parseFloat(t?.vals?.vx ?? '5')
    this.vy = parseFloat(t?.vals?.vy ?? '14')
    this.crateJumps = parseInt(t?.vals?.crate_jumps ?? '0', 10) !== 0
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.playing = true
  }
  getRect(): Rect {
    const R = super.getRect()
    return { x: single(R.w * 0.4 + R.x), y: single(R.h * 0.9 + R.y), w: single(R.w * 0.2), h: single(R.h * 0.1) }
  }
  /** the throw: left when the thrower moves left (its velocity plus the platform velocity it last had), else right */
  private throw(o: Character, state: CharState | -1, idx: number) {
    const left = o.vx + o.lastExt.x < 0
    this.anim.play(left ? 'jump_left' : 'jump_right', true, idx)
    o.setBottom(this.getRect().y)
    o.contacts = [] // 0x457710
    o.vx = single(left ? -this.vx : this.vx)
    o.vy = single(-this.vy)
    o.vz = 0
    if (state !== -1) o.setState(state)
    this.playing = true
  }
  touchedByGranny(o: GameObject) {
    if ((o as Character).state !== CharState.Land) this.throw(o as Character, CharState.Thrown, -1)
  }
  /** a cat gets the first sound entry (the spring), never one of Granny's lines */
  touchedByCat(o: GameObject) {
    if ((o as Character).state !== CharState.Land) this.throw(o as Character, CharState.Thrown, 0)
  }
  /** slot 26: a crate (only with crate_jumps); the spring then ignores touches for 30 ticks */
  touchedByCrate(o: GameObject) {
    if (!this.crateJumps) return
    this.wait = single(30)
    this.reportsTouches = false
    const c = o as MovingObject
    const left = c.vx + c.lastExt.x < 0
    this.anim.play(left ? 'jump_left' : 'jump_right')
    c.x = single(this.x + 16.0)
    c.setBottom(this.getRect().y)
    c.contacts = []
    c.vx = single(left ? -this.vx : this.vx)
    c.vy = single(-this.vy)
    c.vz = 0
    const C = c.getRect()
    c.setBottom(single(single(C.h + C.y) - 3.0))
    ;(c as unknown as { thrown: boolean }).thrown = true // +0xdd8
    this.playing = true
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    if (!this.reportsTouches) {
      this.wait = single(this.wait - dt)
      if (this.wait < 0) this.reportsTouches = true
    }
    if (this.playing) {
      if (!this.anim.advance(dt, false)) {
        this.playing = false
        this.anim.play('idle')
      }
    } else this.anim.advance(dt, false)
    this.anim.draw(g, ftol(this.x + 16.0), ftol(this.y + 32.0))
    return true
  }
}

/** Teleport: slot 0 0x452c40 (landing 0..9, type TileType.Teleport + landing), slot 2 0x452da0, slot 13 0x4584b0 (y + 4, h - 4),
    slot 29 0x455720, slot 34 0x452d50, slot 52 0x4584a0 (0x22) */
export class Teleport extends AnimObject {
  landing = 0 // +0x60
  st = TeleportState.Idle // +0x64
  teleportT = 0 // +0x68
  constructor() {
    super()
    this.reportsTouches = true
  }
  init() {
    const t = this.game.data.types[this.tile]
    this.landing = parseInt(t?.attrs?.landing ?? '0', 10)
    this.build(t?.set ?? 'teleport')
    this.type = TileType.Teleport + this.landing
    this.st = TeleportState.Idle
  }
  place(map: GameMap, c: number, r: number) {
    this.col = c
    this.row = r
    this.st = TeleportState.Idle
    this.anim.play('idle')
    this.type = TileType.Teleport + this.landing
    this.map = map // (0x452d50 does not run MapObject's placement)
  }
  typeId() {
    return TileType.Teleport
  }
  getRect(): Rect {
    const R = super.getRect()
    return { x: R.x, y: single(R.y + 4.0), w: R.w, h: single(R.h - 4.0) }
  }
  /** Granny steps in: hidden (state 1, sub 13), the target starts its arrival, 40 white sparks fly across */
  touchedByGranny(o: GameObject) {
    const gr = o as Grandma
    this.game.showTipOnce('/tips/tips/teleport')
    this.anim.play('teleport')
    this.teleportT = single(10)
    this.st = TeleportState.Teleporting
    gr.state = CharState.Action
    gr.sub = GrannySub.Inside
    const to = this.game.teleportTargets[this.landing]
    if (!to) return
    to.arrive()
    for (let i = 0; i < 40; i++) {
      const sx = rand() / 32767 <= 0.5 ? 4 : 0,
        sy = rand() / 32767 <= 0.5 ? 4 : 0
      const fy = single(32.0 * this.row + single((rand() / 32767) * 32.0)),
        fx = single(32.0 * this.col + single((rand() / 32767) * 32.0))
      const ty = single(32.0 * to.row + single((rand() / 32767) * 32.0)),
        tx = single(32.0 * to.col + single((rand() / 32767) * 32.0))
      const life = single(20.0 + single((rand() / 32767) * 20.0))
      this.game.addParticle(
        new FromToParticleEffect(this.game.img('fx_white'), { x: sx, y: sy, w: 4, h: 4 }, vector(fx, fy), vector(tx, ty), life),
      )
    }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    if (this.st === TeleportState.Teleporting) {
      this.teleportT = single(this.teleportT - dt)
      if (!this.anim.advance(dt, false)) {
        this.st = TeleportState.Idle
        this.anim.play('idle')
      }
    } else this.anim.advance(dt, false)
    this.drawAnim(g)
    return true
  }
}

/** TeleportTarget: slot 0 0x452e40 (type TileType.TeleportTarget + landing), slot 2 0x452fc0, slot 34 0x452f70 (registers at map+0x4a0[landing]),
    slot 52 0x458590 (0x2c) */
export class TeleportTarget extends AnimObject {
  landing = 0 // +0x64
  st = TeleportState.Idle // +0x60
  teleportT = 0
  init() {
    const t = this.game.data.types[this.tile]
    this.landing = parseInt(t?.attrs?.landing ?? '0', 10)
    this.type = TileType.TeleportTarget + this.landing
    this.build(t?.set ?? 'teleporttarget')
    this.st = TeleportState.Idle
    this.anim.play('idle')
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.game.teleportTargets[this.landing] = this
    this.st = TeleportState.Idle
    this.anim.play('idle')
  }
  typeId() {
    return TileType.TeleportTarget
  }
  /** 0x453240 */
  arrive() {
    this.st = TeleportState.Teleporting
    this.anim.play('teleport')
    this.teleportT = single(10)
    if (this.game.granny) this.game.granny.arrowT = single(90) // 0x4186a0: the arrow over her blinks again
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (this.st === TeleportState.Teleporting) {
      this.teleportT = single(this.teleportT - dt)
      if (!this.anim.advance(dt, false)) {
        this.st = TeleportState.Idle
        this.anim.play('idle')
        gr?.halt()
      } else if (gr) {
        // held inside, standing on the target cell
        gr.halt()
        gr.state = CharState.Action
        gr.sub = GrannySub.Inside
        gr.x = single(this.col * 32.0 + 16.0)
        gr.y = single(this.row * 32.0 + 32.0)
        gr.z = 0
      }
    } else this.anim.advance(dt, true)
    this.drawAnim(g)
    return true
  }
}

/** Pirate (a bonus heart): slot 0 0x452640, slot 2 0x4528c0, slot 13 0x445490 (x + 2, w - 4, y + 2, h - 2), slot 29 0x4527a0,
    slot 34 0x452730 (registers at map+0x544) */
export class Pirate extends AnimObject {
  taken = false // +0x5c
  timer = 0 // +0x64
  counted = false // +0x68
  constructor() {
    super()
    this.reportsTouches = true
    this.type = TileType.Pirate
  }
  init() {
    const t = this.game.data.types[this.tile]
    this.build(t?.set ?? 'fx')
    this.anim.sound = t?.sound // its own <sfx> (bonusheart) on the shared fx art
    this.anim.play('pirate')
    this.timer = single(80)
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.type = TileType.Pirate
    this.anim.play('pirate')
    this.taken = false
    if (!this.game.pirates.includes(this)) this.game.pirates.push(this)
    this.timer = single(80)
    this.reportsTouches = true
    this.counted = false
  }
  getRect(): Rect {
    const R = super.getRect()
    return { x: single(R.x + 2.0), y: single(R.y + 2.0), w: single(R.w - 4.0), h: single(R.h - 2.0) }
  }
  touchedByGranny(_o: GameObject) {
    if (this.taken) return
    this.game.animEffect(
      'heart',
      vector(single(this.col * 32.0 + 16.0), single(this.row * 32.0 + 32.0)),
      vector(),
      vector(0, -0.02, 0),
    )
    this.taken = true
    this.anim.play('heart') // its sound: one of the score sounds (sfx bonusheart)
    this.reportsTouches = false
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    if (!this.taken) {
      this.anim.advance(dt, true)
      this.drawAnim(g)
      return true
    }
    this.timer = single(this.timer - dt)
    if (!(0 < this.timer) && !this.counted) {
      // 0x4483c0: +100 per heart; the last one gives +500 and ends the level
      this.counted = true
      this.game.piratesTaken++
      this.game.hud.addScore(100)
      if (this.game.piratesTaken === this.game.pirates.length) {
        this.game.hud.addScore(500)
        this.game.levelComplete()
      }
    }
    return true
  }
}

/** Switch: slot 0 0x4539e0 (its SwitchKind by tile: 81 cage, 84 gate, 87 conveyor), slot 2 0x457ac0, slot 13
    0x453b50, slot 14 0x453be0 (a gate switch is also held down by solid movers, crates), slot 29 0x453c10, slot 33 0x453d10
    (<number>), slot 34 0x453b00. A press (this frame, not the last) switches on (0x457110); letting go switches off (0x4559b0). */
export class Switch extends AnimObject {
  kind = SwitchKind.Cage // +0x58
  number = 0 // +0x64
  pressed = false // +0x60
  was = false // +0x61
  constructor() {
    super()
    this.reportsTouches = true
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? 'cage_switch')
    if (this.tile === TileType.CageSwitch) {
      this.type = TileType.CageSwitch
      this.kind = SwitchKind.Cage
    } else if (this.tile === TileType.GateSwitch) {
      this.type = TileType.GateSwitch
      this.kind = SwitchKind.Gate
    } else if (this.tile === TileType.ConveyorSwitch) {
      this.type = TileType.ConveyorSwitch
      this.kind = SwitchKind.Conveyor
      this.anim.play('on')
    }
  }
  readCell() {
    super.readCell()
    if (this.cell.number !== undefined) this.number = parseInt(this.cell.number, 10) || 0
  }
  place(map: GameMap, c: number, r: number) {
    if (this.kind !== SwitchKind.Conveyor) this.anim.play('off', false)
    super.place(map, c, r)
    this.pressed = false
    this.was = false
  }
  getRect(): Rect {
    const R = super.getRect()
    if (this.kind === SwitchKind.Gate) return { x: single(R.x + 3.0), y: single(R.y + 29.0), w: single(R.w - 6.0), h: 2 }
    return { x: R.x, y: single(R.y + 2.0), w: R.w, h: single(R.h - 2.0) }
  }
  onContact(rec: Rec) {
    if (this.kind === SwitchKind.Gate && rec.other.isSolid && rec.other.collidesWithSolids) this.pressed = true
  }
  touchedByGranny(_o: GameObject) {
    this.pressed = true
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.anim.advance(dt, false)
    this.drawAnim(g)
    if (!this.was && this.pressed) this.switchOn()
    else if (this.was && !this.pressed) this.switchOff()
    this.was = this.pressed
    this.pressed = false
    return true
  }
  /** 0x457110 */
  private switchOn() {
    if (this.kind === SwitchKind.Cage) {
      const list = this.game.cages[this.number] ?? []
      for (const c of list) c.open()
      this.game.cages[this.number] = []
      if (this.anim.cur?.name !== 'on') this.anim.play('on')
    } else if (this.kind === SwitchKind.Gate) {
      this.game.showTipOnce('/tips/tips/gate')
      for (const gt of this.game.gates[this.number] ?? []) gt.unlock()
      if (this.anim.cur?.name !== 'on') this.anim.play('on')
    } else {
      for (const cb of this.game.conveyors[this.number] ?? []) cb.toggle()
      this.anim.play('off')
    }
  }
  /** 0x4559b0: a gate switch let go locks its gates again */
  private switchOff() {
    if (this.kind !== SwitchKind.Gate) return
    for (const gt of this.game.gates[this.number] ?? []) gt.lock()
    this.anim.play('off')
  }
}

/** Cage: 0x46ea80 ctor (solid, late), 0x46c6e0 set up round its object, slot 2 0x46e560, slot 13 0x46c880 (32x32 at x, y),
    slot 14 0x46fc80 (holds a character standing in its middle), 0x46c8a0 open */
export class Cage extends MovingObject {
  anim: AnimSet
  opening = false // +0xdd0
  constructor(
    game: import('./game.ts').Game,
    readonly held: MapObject,
    readonly group: number,
  ) {
    super()
    this.game = game
    this.collidesWithSolids = false
    this.ridesPlatforms = false
    this.reportsTouches = false
    this.isSolid = true
    this.lateUpdate = true
    const s = this.game.data.sets.cage
    this.anim = new AnimSet(
      s.anims,
      s.art.map(k => this.game.img(k)),
      false,
      s.sound,
    )
    this.anim.play('idle')
    this.x = held.x
    this.y = held.y
  }
  getRect(): Rect {
    return { x: this.x, y: this.y, w: 32, h: 32 }
  }
  onContact(rec: Rec) {
    const o = rec.other
    if (o.collidesWithSolids && Math.abs(single(this.x + 16.0) - o.x) < 2 && Math.abs(single(this.y + 32.0) - o.y) < 8) {
      const R = this.getRect()
      o.x = single(R.w * 0.5 + R.x)
      o.setBottom(single(R.y + R.h))
      o.blockedD = true
    } else super.onContact(rec)
    if (o === this.game.granny) this.game.showTipOnce('/tips/tips/cage')
  }
  open() {
    if (!this.opening) {
      this.anim.play('unlock')
      this.opening = true
    }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.mgoUpdate(dt)
    if (!this.opening) this.anim.advance(dt, true)
    else if (!this.anim.advance(dt, false)) {
      this.held.cage = null // +0x44 only: its <caged> stays, so placing the map again (a restart) cages it again
      const dyn = this.map!.col.dyn,
        i = dyn.indexOf(this)
      if (i >= 0) dyn.splice(i, 1)
      return false
    }
    this.anim.draw(g, ftol(this.x + 16.0), ftol(this.y + 32.0))
    return true
  }
}

/** CrumblingTile (tile 54): slot 0 0x453290 (crumbled_time, respawning_time), slot 2 0x4533a0, slot 14 0x4532e0, slot 34
    0x4534b0 (its animation is the level skin's <crumbling>). Stood on from above, over its middle half: crumbles, is gone for
    crumbled_time, then waits respawning_time and comes back. */
export class CrumblingTile extends AnimObject {
  st = CrumbleState.Whole // +0x5c
  crumbleT = 0
  crumbled = 0 // +0x64
  respawning = 0 // +0x68
  constructor() {
    super()
    this.isSolid = true
    this.type = TileType.Crumbling
  }
  init() {
    const a = this.game.data.types[this.tile]?.attrs ?? {}
    this.respawning = single(parseFloat(a.respawning_time ?? '50'))
    this.crumbled = single(parseFloat(a.crumbled_time ?? '50'))
    this.st = CrumbleState.Whole
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.build(this.game.data.skinSets?.crumbling ?? 'pirate_crumbling')
    this.st = CrumbleState.Whole
    this.anim.play('idle')
    this.isSolid = true
  }
  onContact(rec: Rec) {
    super.onContact(rec)
    const o = rec.other
    if (this.isSolid && o.collidesWithSolids && rec.side === Side.Top) {
      const R = this.getRect(),
        O = o.getRect(),
        half = single(R.w * 0.5)
      if (Math.abs(single(R.x + half) - single(O.x + O.w * 0.5)) < half && this.st === CrumbleState.Whole) {
        this.st = CrumbleState.Crumbling
        this.anim.play('crumbling')
      }
    }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    GameObject.prototype.update.call(this, g, dt)
    this.crumbleT = single(this.crumbleT - dt)
    if (this.st === CrumbleState.Crumbled) {
      if (this.crumbleT <= 0) {
        this.st = CrumbleState.Returning
        this.crumbleT = this.respawning
      }
    } else if (this.st === CrumbleState.Returning && this.crumbleT <= 0) {
      this.st = CrumbleState.Whole
      this.anim.play('idle')
      this.isSolid = true
    }
    if (!this.anim.advance(dt, false) && this.st === CrumbleState.Crumbling) {
      this.crumbleT = this.crumbled
      this.st = CrumbleState.Crumbled
      this.anim.play('crumbled')
      this.isSolid = false
    }
    this.drawAnim(g)
    return true
  }
}

/** ConveyorBelt (85 left, 86 right): slot 0 0x44ed20, slot 2 0x44f040, slot 13 0x44f010 (32x32), slot 14 0x459770, slot 16
    0x44ef70 (its speed: dir * 3), slot 29 0x44ef90, slot 33 0x44ee40 (<number>), slot 34 0x459dc0, slot 52 0x458020 (0x42).
    It carries what stands on it; a conveyor switch of the same number reverses it (0x44ba90). */
export class ConveyorBelt extends AnimObject {
  startDir = 0 // +0x58
  dir = 0 // +0x5c
  number = 0 // +0x68
  touched = false // +0x64
  fresh = false // +0x65: Granny stepped on this frame (her "granny_on" line)
  constructor() {
    super()
    this.isSolid = true
    this.reportsTouches = true
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? 'conveyor')
    if (this.tile === TileType.ConveyorLeft) {
      this.startDir = -1
      this.type = TileType.ConveyorLeft
      this.anim.play('left')
    } else if (this.tile === TileType.ConveyorRight) {
      this.startDir = 1
      this.type = TileType.ConveyorRight
      this.anim.play('right')
    }
  }
  readCell() {
    super.readCell()
    if (this.cell.number !== undefined) this.number = parseInt(this.cell.number, 10) || 0
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.dir = this.startDir
    if (this.dir === -1) this.anim.play('left')
    else if (this.dir === 1) this.anim.play('right')
    ;(this.game.conveyors[this.number] ??= []).push(this)
    this.fresh = false
    this.touched = false
  }
  typeId() {
    return TileType.Conveyor
  }
  getRect(): Rect {
    return { x: single(this.col * 32.0), y: single(this.row * 32.0), w: 32, h: 32 }
  }
  getVel() {
    return { x: single(this.dir * 3.0), y: 0, z: 0 }
  }
  onContact(rec: Rec) {
    super.onContact(rec)
    const o = rec.other
    if (this.isSolid && o.collidesWithSolids) {
      this.contacts.push(rec)
      if (rec.side === Side.Top) {
        o.setBottom(this.getRect().y)
        if (o.ridesPlatforms) o.setExt(this.getVel())
      }
    }
  }
  touchedByGranny(_o: GameObject) {
    this.touched = true
    if (this.fresh) this.game.sfxFrom(this.anim.sound ?? 'conveyor', 'granny_on')
    this.fresh = false
  }
  /** 0x44ba90 */
  toggle() {
    if (this.dir === -1) {
      this.dir = 1
      this.anim.play('right')
    } else {
      this.dir = -1
      this.anim.play('left')
    }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    if (!this.touched) this.fresh = true
    this.touched = false
    super.update(g, dt)
    this.anim.advance(dt, true)
    this.anim.draw(g, ftol(this.x) + 16, ftol(this.y) + 32)
    return true
  }
}

/** LockedDoor (tile 17): slot 0 0x450700 (+ the key's flying animation <keyanim>), slot 2 0x450830, slot 29 0x4508c0, slot 34
    0x4506b0. Granny holding the key (item 1) sends it flying into the lock (a UsingObject, yellow sparks); 0x4507f0 unlocks. */
export class LockedDoor extends AnimObject {
  st = DoorState.Locked // +0x60
  keyAnim!: AnimSet // +0x5c
  constructor() {
    super()
    this.type = TileType.LockedDoor
  }
  init() {
    const t = this.game.data.types[this.tile]
    this.build(t?.set ?? 'door')
    const k = this.game.data.sets[t?.extra?.keyanim ?? 'key']
    this.keyAnim = new AnimSet(
      k.anims,
      k.art.map(x => this.game.img(x)),
      false,
    )
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.st = DoorState.Locked
    this.isSolid = true
    this.reportsTouches = true
    this.anim.play('locked')
  }
  touchedByGranny(o: GameObject) {
    const gr = o as Grandma
    if (this.st !== DoorState.Locked || gr.item !== Item.Key) return
    const from = vector(gr.x, single(gr.y - 32.0), 0)
    const to = vector(single(this.col * 32.0 + 16.0), single(16.0 + this.row * 32.0), 0)
    this.game.useItemOn(this.keyAnim, this, gr.itemSpawner, from, to, single(20), this.game.img('fx_yellow'))
    gr.dropItem(false)
  }
  unlock() {
    if (this.st === DoorState.Locked) {
      this.st = DoorState.Opening
      this.anim.play('unlock')
    }
  }
  isLocked() {
    return this.st === DoorState.Locked
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    if (this.st === DoorState.Locked) this.anim.advance(dt, true)
    else if (this.st === DoorState.Opening && !this.anim.advance(dt, false)) {
      this.st = DoorState.Open
      this.isSolid = false
    }
    if (this.st !== DoorState.Open) this.drawAnim(g)
    return true
  }
}

/** Gate (tile 83): slot 0 0x454130, slot 2 0x454300, slot 14 0x459a40 (pushes what it closes on out sideways), slot 33
    0x4542c0 (<number>), slot 34 0x459ec0. A gate switch held down opens its gates; let go, they close. */
export class Gate extends AnimObject {
  st = DoorState.Locked // +0x58
  number = 0 // +0x64
  constructor() {
    super()
    this.type = TileType.Gate
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? 'gate')
  }
  readCell() {
    super.readCell()
    if (this.cell.number !== undefined) this.number = parseInt(this.cell.number, 10) || 0
  }
  /** slot 34 0x459ec0: does not run MapObject's placement (no position or cage); reports touches, solid, locked, joins its group */
  place(map: GameMap, _c: number, _r: number) {
    this.map = map
    this.reportsTouches = true
    this.isSolid = true
    this.anim.play('locked')
    this.st = DoorState.Locked
    ;(this.game.gates[this.number] ??= []).push(this)
  }
  unlock() {
    if (this.st === DoorState.Locked) {
      this.st = DoorState.Opening
      this.anim.play('unlock')
    }
  }
  lock() {
    if (this.st !== DoorState.Locked) {
      this.st = DoorState.Closing
      this.anim.play('locking')
    }
  }
  /** a gate that closes on something standing in it (within 4 px of its rect) pushes it out: left if its x is left of the gate's
      middle and the rect beside it (x - w - 3, h - 2) is free, else right if it is at or right of the middle and free; if
      neither, nothing happens */
  onContact(rec: Rec) {
    const o = rec.other
    if (!this.isSolid || !o.collidesWithSolids) return
    const R = this.getRect(),
      O = o.getRect()
    const inside = O.x + O.w < R.x + R.w + 4 && R.x - 4 < O.x && O.y + O.h < R.y + R.h + 4 && R.y - 4 < O.y
    if (!inside) {
      super.onContact(rec)
      return
    }
    this.contacts.push(rec)
    const leftR = { x: single(single(R.x - O.w) - 3.0), y: O.y, w: O.w, h: single(O.h - 2.0) }
    const rightR = { x: single(R.x + R.w + 3.0), y: O.y, w: O.w, h: single(O.h - 2.0) }
    const col = this.map!.col
    if (o.x < single(R.x + 16.0) && col.isFree(leftR)) {
      o.setRight(R.x)
      return
    }
    if (single(R.x + 16.0) <= o.x && col.isFree(rightR)) o.setLeft(single(R.w + R.x))
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    if (this.st === DoorState.Locked) this.anim.advance(dt, true)
    else if (this.st === DoorState.Opening) {
      if (!this.anim.advance(dt, false)) {
        this.st = DoorState.Open
        this.isSolid = false
      }
    } else if (this.st === DoorState.Closing && !this.anim.advance(dt, false)) {
      this.st = DoorState.Locked
      this.isSolid = true
      this.anim.play('locked')
    }
    if (this.st !== DoorState.Open) this.drawAnim(g)
    return true
  }
}

/** AirJet (62, ctor: type 0x3e, reports touches; not solid): the air column above an air jet. slot 2 0x4535e0 (nothing drawn),
    slot 29 0x453680: Granny floating under her umbrella (sub 4) is carried up at 6 px/tick (her slot 20). */
export class AirJet extends MapObject {
  constructor() {
    super()
    this.type = TileType.AirJet
    this.reportsTouches = true
  }
  typeId() {
    return TileType.AirJet
  }
  solidQ() {
    return false
  }
  touchedByGranny(o: GameObject) {
    const gr = o as Grandma
    if (gr.sub === GrannySub.UmbrellaFloat) gr.setExt({ x: 0, y: single(-6), z: 0 })
  }
}

/** AirJetBase (61, ctor 0x458740: type 0x3d, reports touches; not solid or colliding): slot 0 0x4536c0 (<animator>, <sfx>),
    slot 2 0x453940, slot 13 0x4539b0 (y + 2, h - 2), slot 29 0x4537d0, slot 34 0x453780. Granny stepping on it with the
    umbrella is blown up ("blow", she opens it: 0x418850); without it, "noumbrella". It is ready again the frame after she has
    left it. */
export class AirJetBase extends AnimObject {
  active = false // +0x58
  touched = false // +0x59
  constructor() {
    super()
    this.type = TileType.AirJetBase
    this.collidesWithSolids = false
    this.isSolid = false
    this.reportsTouches = true
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? 'airjet')
    this.anim.play('idle')
    this.active = false
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.active = false
    this.touched = false
    this.anim.play('idle')
  }
  typeId() {
    return TileType.AirJetBase
  }
  solidQ() {
    return false
  }
  getRect(): Rect {
    const R = super.getRect()
    return { x: R.x, y: single(R.y + 2.0), w: R.w, h: single(R.h - 2.0) }
  }
  touchedByGranny(o: GameObject) {
    const gr = o as Grandma
    if (gr.sub === GrannySub.UmbrellaFloat) {
      // floating over it: held at most 2 ticks' travel above its bottom, carried up
      const R = this.getRect()
      const v = R.h + R.y - (gr.lastDt + gr.lastDt)
      gr.setBottom(single(gr.y <= v ? gr.y : v))
      gr.setExt({ x: 0, y: single(-6), z: 0 })
      // DEVIATION (not in 0x4537d0): the gather (0x406440) goes column by column, so walking rightward the floor to the
      // jet's left has already been recorded as under her feet before this lift; next frame she would count as landed,
      // stand, lose the float and drop. Forget floor this lift has carried her clear of, as when coming from the right.
      const bottom = single(gr.getRect().h + gr.getRect().y)
      gr.contacts = gr.contacts.filter(c => !(c.side === Side.Bottom && c.other.isSolid && c.other.getRect().y > bottom))
    }
    if (!this.active) {
      if (gr.item === Item.Umbrella) {
        if (this.anim.sound) playTable(this.anim.sound, 'blow', rand)
        gr.state = CharState.Action
        gr.sub = GrannySub.JetUnfold
        gr.setAnim('umbrella_unfold') // 0x418850
        this.active = true
      } else if (this.anim.sound) playTable(this.anim.sound, 'noumbrella', rand)
    }
    this.touched = true
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    this.anim.advance(dt, true)
    this.drawAnim(g)
    const was = this.touched
    this.touched = false
    if (!was && this.active) this.active = false
    return true
  }
}

/** CatGate (tile 82): slot 0 0x453e80, slot 2 0x457460, slot 27 0x459e40, slot 29 0x453e00, slot 33 0x454000 (<cats_to_open>),
    slot 14 0x459890, slot 34 0x4573d0. A solid door with a count: a cat that touches it while Granny touches it too (her slot 40, 0x41c310: the
    gate she touched last frame) goes in ("opening", the count drops); when the last one is in it unlocks ("unlock") and opens,
    and the cats inside come out where they are, idle. */
export class CatGate extends AnimObject {
  st = CatGateState.Locked // +0x5c
  cats: Character[] = [] // +0x60..+0x68
  need = 0 // +0x74
  constructor() {
    super()
    this.type = TileType.CatGate
    this.isSolid = true
    this.reportsTouches = true
  }
  init() {
    const t = this.game.data.types[this.tile]
    this.build(t?.set ?? 'cat_gate')
  }
  readCell() {
    super.readCell()
    this.need = parseInt(this.cell.cats_to_open ?? '0', 10) || 0
  }
  typeId() {
    return TileType.CatGate
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.reportsTouches = true
    this.isSolid = true
    this.anim.play('locked')
    this.st = CatGateState.Locked
    this.cats = []
  }
  isClosed() {
    return this.st === CatGateState.Locked
  }
  /** slot 14 0x459890: its own push, not MapObject's (no snapping inside, no bounce, no blocked flags, no touch call): while
      it is solid, a mover that collides with solids is kept 2 px into its sides, on its top, or under it */
  onContact(rec: Rec) {
    const o = rec.other,
      T = this.getRect()
    if (!this.isSolid || !o.collidesWithSolids) return
    this.contacts.push(rec)
    switch (rec.side) {
      case Side.Left:
        if (0 < o.getVel().x) o.setRight(single(T.x + 2.0))
        break
      case Side.Right:
        if (o.getVel().x < 0) o.setLeft(single(T.w + T.x - 2.0))
        break
      case Side.Top:
        if (!(o.getVel().y < 0) && 0 <= rec.a && rec.a <= T.w) o.setBottom(T.y)
        break // T.w - 0.0 (0x4c4850)
      case Side.Bottom:
        o.setTop(single(T.h + T.y))
        break
    }
  }
  /** 0x454120 (a retry with the gate open): open at once */
  setOpen() {
    this.st = CatGateState.Open
    this.isSolid = false
    this.reportsTouches = false
  }
  touchedByGranny(o: GameObject) {
    this.game.showTipOnce('/tips/tips/cat_gate')
    const gr = o as Grandma
    gr.gate = this
    gr.gateNow = true
  }
  touchedByCat(o: GameObject) {
    if (this.game.granny?.gateQ() !== this) return
    const cat = o as Character & { intoGate(g: MapObject): void }
    if (!this.cats.includes(cat)) this.cats.push(cat)
    cat.intoGate(this)
    this.anim.play('opening')
    this.st = CatGateState.CatIn
    if (this.cats.length === this.need) {
      this.reportsTouches = false
      this.st = CatGateState.LastCatIn
    }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    switch (this.st) {
      case CatGateState.Locked:
        this.anim.advance(dt, true)
        break
      case CatGateState.Unlocking:
        if (!this.anim.advance(dt, false)) {
          this.st = CatGateState.Open
          this.isSolid = false
          for (const c of this.cats) (c as unknown as { idleHere(): void }).idleHere()
          this.cats = []
        }
        break
      case CatGateState.CatIn:
        if (!this.anim.advance(dt, false)) {
          this.st = CatGateState.Locked
          this.anim.play('locked')
        }
        break
      case CatGateState.LastCatIn:
        if (!this.anim.advance(dt, false)) {
          this.st = CatGateState.Unlocking
          this.anim.play('unlock')
        }
        break
    }
    if (this.st !== CatGateState.Open) this.drawAnim(g)
    if (this.st === CatGateState.Locked || this.st === CatGateState.CatIn || this.st === CatGateState.LastCatIn) {
      const s = String(this.need - this.cats.length)
      this.game.text.draw(s, this.col * 32 + 0x12, this.row * 32, 1, undefined, 'catDoor')
    }
    return true
  }
}

/** LightSwitch (tile 29): slot 0 0x452950, slot 2 0x452ab0, slot 34 0x4529e0. Granny standing in its cell flips every switch
    of the level (the global list 0x4f7e34; only this one's animation sounds) and the lights (game+0x4e0) follow; then it waits
    15 ticks and until she has left it. */
export class LightSwitch extends AnimObject {
  on = true // +0x5c
  latched = false // +0x64
  cool = 0 // +0x60
  constructor() {
    super()
    this.type = TileType.LightSwitch
  }
  init() {
    const t = this.game.data.types[this.tile]
    this.build(t?.set ?? 'lightswitch')
  }
  place(map: GameMap, c: number, r: number) {
    this.anim.play('on', false)
    this.latched = false
    this.on = true
    super.place(map, c, r)
    this.cool = 0
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    this.cool = single(this.cool - dt)
    const gr = this.game.granny
    const here = gr ? this.map!.col.cell(Math.trunc(ftol(gr.x) / 32), Math.trunc((ftol(gr.y) - 16) / 32)) : null
    if (!gr || here !== this) {
      if (this.cool < 0) this.latched = false
    } else if (!this.latched && this.cool < 0) {
      const was = this.on
      this.cool = single(15)
      this.latched = true
      for (const o of this.map!.objects) {
        if (!(o instanceof LightSwitch)) continue
        o.on = !was
        o.anim.play(was ? 'off' : 'on', o === this)
      }
      this.game.lights = this.on ? 1 : 0
    }
    this.anim.advance(dt, false)
    this.drawAnim(g)
    return true
  }
}
