/* The map's objects beyond the land tiles (tiles.txt 8..29). Each draws at its cell's middle, on its bottom row.
     GrannySpawn       vtable 0x435730  type 8: makes Granny (start 0x41c780)
     CatSpawn          vtable 0x435754  type 9: makes a random cat of <cats> until it is saved (start 0x41c850)
     DogSpawn          vtable 0x435778  type 10 (start 0x41c960)
     AgentSpawn        vtable 0x43579c  type 11 (start 0x41ca20)
     AgentRespawn      vtable 0x4357c0  type 12: where dead agents come back (start 0x41cae0)
     Exit              vtable 0x4357e4  type 15 (init 0x41cb00, draw 0x41cc60, touched 0x41cc20)
     CatDoor           vtable 0x43580c  type 16 (init 0x41ce40, start 0x41cd70, draw 0x41cf80, a cat in 0x41cd90)
     LockedDoor        vtable 0x435838  type 17 (init 0x41d140, start 0x41d100, draw 0x41d290, solid 0x41d300,
                                                  the key 0x41d250)
     BonusFlower       vtable 0x43585c  type 18 (init 0x41d380, dtor 0x41d310, draw 0x41d750, touched 0x41d4f0,
                                                  trampled 0x41db20)
     VineBase          vtable 0x435884  type 19 (init 0x41dbd0, start 0x41dbb0, draw 0x41de70, a ladder 0x413f90,
                                                  touched 0x41e1b0, watered 0x41e0a0)
     AgentTrap         vtable 0x4358d0  type 20 (init 0x41e520, start 0x41e4d0, draw 0x41e6b0, touched 0x41e7f0,
                                                  watered 0x41e780, eats 0x41e7b0)
     SuperBonusFlower  vtable 0x4358f4  type 21 (init 0x41eab0, draw 0x41ec90, touched 0x41ec50, woken 0x41ea30)
     PowerupSpawn      vtable 0x43591c  type 0 (tiles 22..26) (init 0x41f200, start 0x41f1e0, makes its Powerup 0x41f230)
     Vine              vtable 0x4358ac  type 27 (init 0x41e2c0, start 0x41e2a0, draw 0x41e470, a ladder 0x414080,
                                                  grows 0x41e3d0)
     Pirate            vtable 0x435944  type 0 (tile 28): the bonus heart (init 0x41f280, draw 0x41f690, touched 0x41f470)
     LightSwitch       vtable 0x435b6c  type 0 (ctor 0x41f720, start 0x41f910, draw 0x41f950)
   and the Powerup actor (vtable 0x435b04, init 0x41fad0, update 0x41fcf0; actor type 4) a PowerupSpawn makes. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { fontOf, type Font } from '../ui.ts'
import type { Text } from '../menu.ts'
import { Animator } from './anim.ts'
import { ftol, cellOf, randUnit, single } from './float.ts'
import { MapObject, type Effect, type GameMap } from './map.ts'
import { TextEffect, Thrown, type ThrowGame } from './effects.ts'
import type { Granny } from './granny.ts'
import { ActorKind, DoorState, ExitState, FlowerState, Item, PlayMode, SuperFlowerState, TileType, TrapState } from './codes.ts'

type V3 = [number, number, number]

/** what the objects need of the game */
export type ObjGame = ThrowGame & {
  map: GameMap
  granny: Granny | null
  fx: { white: Img; blue: Img; yellow: Img }
  /** Game+0x36 */
  tournament: boolean
  /** Game+0xc4 (0x4096e0) */
  exitOpen: boolean
  /** Game+0x4c: hearts picked up */
  hearts: number
  /** Game+0x48: the lights are on */
  lights: number
  /** the screen's text layer this frame */
  texts: Text[]
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3): void
  /** the HUD (Game+0x98): 0x411aa0, 0x411970 */
  addScore(n: number): void
  addFlowerPower(n: number): void
  /** 0x408ad0: into the actors */
  addActor(a: { update(g: CanvasRenderingContext2D, dt: number): boolean }): void
  /** 0x408b10: through the exit: the level's summary */
  levelDone(): void
  /** the tutorial's tips: 0x410c80 (a vine grew), 0x410b70 (the super bonus woke) */
  tip(which: 'vine' | 'superbonus'): void
  /** the actors (spawns make them) */
  makeGranny(n: XNode, spawn: MapObject): Promise<void>
  makeCat(n: XNode, spawn: MapObject): Promise<void>
  makeDog(n: XNode, spawn: MapObject): Promise<void>
  makeAgent(n: XNode, spawn: MapObject): Promise<void>
}

/** an object's animator: <animator>/<art>, <animator>/<animations>, its <sfx> */
function animOf(n: XNode, which = 'animator', sfx = true) {
  const a = child(n, which)!
  return Animator.make(child(a, 'art')!, child(a, 'animations')!, sfx ? child(n, 'sfx') : null, false)
}
/** the same during play, its pictures loaded beforehand (animLoad) */
function animOfNow(n: XNode, which = 'animator', sfx = true) {
  const a = child(n, which)!
  return Animator.makeNow(child(a, 'art')!, child(a, 'animations')!, sfx ? child(n, 'sfx') : null, false)
}
const animLoad = (n: XNode, which = 'animator') => Animator.load(child(child(n, which), 'art')!)
const at = (o: MapObject, a: Animator, g: CanvasRenderingContext2D) => a.draw(g, o.col * 32 + 16, (o.row + 1) * 32)

/* ---- the spawns ---- */
export class GrannySpawn extends MapObject {
  type = TileType.GrannySpawn
  constructor(private game: ObjGame) {
    super()
  }
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    map.grannySpawn = this
    await this.game.makeGranny(child(this.node, 'granny')!, this)
  }
}
export class CatSpawn extends MapObject {
  type = TileType.CatSpawn
  occupied = true // +0x18: its cat is not yet saved
  constructor(private game: ObjGame) {
    super()
  }
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    if (!this.occupied) return
    const cs = child(this.node, 'cats')!
    const n = cs.kids.length
    await this.game.makeCat(cs.kids[ftol(randUnit() * n)], this)
  }
}
export class DogSpawn extends MapObject {
  type = TileType.DogSpawn
  constructor(private game: ObjGame) {
    super()
  }
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    await this.game.makeDog(child(this.node, 'spawn')!, this)
  }
}
export class AgentSpawn extends MapObject {
  type = TileType.AgentSpawn
  constructor(private game: ObjGame) {
    super()
  }
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    await this.game.makeAgent(child(this.node, 'spawn')!, this)
  }
}
export class AgentRespawn extends MapObject {
  type = TileType.AgentRespawn
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    map.respawns.push(this) // 0x415470
  }
}

/* ---- the exit: a seed until the exit opens, grows, then waits for Granny ---- */
export class Exit extends MapObject {
  type = TileType.Exit
  private anim!: Animator // +0x18
  private state = ExitState.Seed // +0x1c
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.state = ExitState.Seed
    this.anim = await animOf(n)
    this.anim.play('seed', PlayMode.Once)
    return true
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    switch (this.state) {
      case ExitState.Seed:
        a.advance(dt, true)
        if (this.game.exitOpen) {
          a.play('grow', PlayMode.Once)
          this.state = ExitState.Grow
        }
        break
      case ExitState.Grow:
        if (!a.advance(dt, false)) {
          a.play('idle', PlayMode.Once)
          this.state = ExitState.Open
        }
        break
      case ExitState.Open:
        a.advance(dt, true)
        break
      case ExitState.Entered:
        if (!a.advance(dt, false)) this.game.levelDone()
    }
    at(this, a, g)
  }
  slot9() {
    return true
  }
  /** Granny on it once it is open: she goes in */
  touched() {
    if (this.state !== ExitState.Open) return
    this.game.granny!.leave()
    this.state = ExitState.Entered
    this.anim.play('exit', PlayMode.Once)
  }
}

/* ---- the cat door: each cat through it scores 100 more than the one before, shown as a column of points ---- */
export class CatDoor extends MapObject {
  type = TileType.CatDoor
  private anim!: Animator // +0x28
  private font!: Font // +0x24
  private t = 0 // +0x1c
  private n = 0 // +0x20: cats in a row
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.font = fontOf(child(n, 'scorefont'))!
    return true
  }
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.t = 0
    this.n = 0
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    this.anim.advance(dt, true)
    at(this, this.anim, g)
    this.t = single(this.t - dt)
    if (!(0 < this.t)) {
      this.n = 0
      return
    }
    // "10", "20", ... up from the door, fading over its second
    const h = this.font.h
    let y = this.row * 32 - (h - 10) * this.n
    let alpha = ftol(single(this.t * 255) * single(1 / 60))
    if (255 < alpha) alpha = 255
    for (let i = 0, v = 10; i < this.n; i++, v += 10) {
      const s = String(v)
      const w = advanceOf(this.font, s)
      this.game.texts.push({ font: this.font, text: s, x: this.col * 32 + 16 - Math.trunc(w / 2), y, alpha })
      y += h - 10
    }
  }
  slot9() {
    return true
  }
  /** slot 10: a cat goes through */
  enter() {
    this.t = 60
    this.n++
    this.anim.sfx(String(Math.min((this.n + 1) * 100, 700)))
    this.game.addScore(this.n * 100)
  }
}
/** a string's width in a font (0x428f00) */
function advanceOf(f: Font, s: string) {
  let w = 0
  for (const ch of s) {
    const c = ch.charCodeAt(0) - 32
    if (0 <= c && c < 96) w += f.w[c]
  }
  return w
}

/* ---- the locked door: solid until Granny's key reaches it ---- */
export class LockedDoor extends MapObject {
  type = TileType.LockedDoor
  private anim!: Animator // +0x18
  private state = DoorState.Locked // +0x1c
  async init(n: XNode) {
    this.anim = await animOf(n)
    return true
  }
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.state = DoorState.Locked
    this.anim.play('locked', PlayMode.Once)
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.state === DoorState.Locked) this.anim.advance(dt, true)
    else if (this.state === DoorState.Unlocking && !this.anim.advance(dt, false)) this.state = DoorState.Open
    if (this.state !== DoorState.Open) at(this, this.anim, g)
  }
  solid() {
    return this.state !== DoorState.Open
  }
  /** the key reached it */
  reached() {
    if (this.state !== DoorState.Locked) return
    this.state = DoorState.Unlocking
    this.anim.play('unlock', PlayMode.Once)
  }
}

/* ---- the bonus flowers: Granny walking over a seed grows it into a flower ---- */
/** DAT_0043fa98: bonus flowers on the map; DAT_0043fa9c: grown */
export const flowers = { total: 0, grown: 0 }
export class BonusFlower extends MapObject {
  type = TileType.BonusFlower
  private alive = true // +0x18 (draw's result, not read)
  private first = true // +0x19: the first time it flowers it gives a heart
  private anim!: Animator // +0x1c
  private grownUp = false // +0x20
  private font!: Font // +0x24
  private state = FlowerState.Seed // +0x28
  private colour = 0 // +0x2c: blue, pink, yellow
  private t = 0 // +0x30
  constructor(private game: ObjGame) {
    super()
    flowers.total++
  }
  /** 0x41d310 */
  dispose() {
    flowers.total--
    flowers.grown = 0
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.anim.play('seed', PlayMode.Once)
    this.font = fontOf(child(n, 'font'))!
    this.state = FlowerState.Seed
    this.first = true
    this.alive = true
    this.grownUp = false
    return true
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    switch (this.state) {
      case FlowerState.Seed:
        a.advance(dt, true)
        at(this, a, g)
        return
      case FlowerState.Growing:
        if (!a.advance(dt, false)) {
          const sound: 0 | 1 = this.first ? 1 : 0
          this.colour = ftol(randUnit() * 3)
          const name = ['blue', 'pink', 'yellow'][this.colour]
          if (name) a.play(name, sound)
          this.state = FlowerState.Flower
          if (this.first) {
            this.first = false
            const x = single(this.col * 32 + 16)
            if (!this.game.tournament) {
              this.game.animEffect(false, 'heart', [x, single((this.row + 1) * 32), 0], [0, 0, 0], [0, single(-0.04), 0])
              this.game.addFlowerPower(1)
            } else {
              const w = advanceOf(this.font, '25')
              this.game.addSparkle(
                new TextEffect(
                  '25',
                  [single(x - Math.trunc(w / 2)), single(this.row * 32), 0],
                  this.font,
                  60,
                  () => this.game.texts,
                ),
              )
              a.sfx('heart')
              this.game.addScore(250)
            }
          }
        }
        break
      case FlowerState.Flower:
        a.advance(dt, true)
        break
      case FlowerState.Trampled:
        this.t = single(this.t - dt)
        if (this.t < 0) {
          this.state = FlowerState.Growing
          a.play('grow', PlayMode.Once)
        } else if (!a.advance(dt, false)) return
        break
      case FlowerState.TrampledSeed:
        this.t = single(this.t - dt)
        if (this.t < 0) this.state = FlowerState.Seed
        return
    }
    at(this, a, g)
  }
  slot9() {
    return true
  }
  /** Granny on a seed: it grows; when the last one does, the super bonus wakes */
  touched() {
    if (this.state !== FlowerState.Seed) return
    this.state = FlowerState.Growing
    flowers.grown++
    if (flowers.grown === flowers.total) wakeSuperBonus(this.game.map)
    this.grownUp = true
    const s = String(Math.trunc((flowers.grown * 100) / flowers.total)) + '%'
    const w = advanceOf(this.font, s)
    this.game.addSparkle(
      new TextEffect(
        s,
        [single(single(this.col * 32 + 16) - Math.trunc(w / 2)), single((this.row + 1) * 32), 0],
        this.font,
        100,
        () => this.game.texts,
      ),
    )
    this.anim.play('grow', PlayMode.Once)
  }
  /** dug beside (300 ticks): a flower dies back to a seed for that long, a seed is gone for it; -1 for good */
  trample(t: number) {
    if (t === -1) this.alive = false
    this.t = t
    if (!this.grownUp) {
      this.state = FlowerState.TrampledSeed
      return
    }
    const name = ['blue_die', 'pink_die', 'yellow_die'][this.colour]
    if (name) this.anim.play(name, PlayMode.Once)
    this.state = FlowerState.Trampled
  }
}
/** 0x409690: every super bonus flower on the map wakes */
function wakeSuperBonus(map: GameMap) {
  for (let c = 0; c < 20; c++)
    for (let r = 0; r < 14; r++) {
      const o = map.cell(c, r)
      if (o && o.typeId() === TileType.SuperBonusFlower) (o as SuperBonusFlower).wake()
    }
}

/* ---- the vine: a base Granny's watering can grows into a vine to climb, up through the Vine cells above it ---- */
export class VineBase extends MapObject {
  type = TileType.VineBase
  private base!: Animator // +0x18
  private grow!: Animator // +0x1c
  watered = false // +0x20
  private growing = false // +0x21
  private thrown = false // +0x22
  private water!: Animator // +0x24
  private pointT = 0 // +0x28
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.base = await animOf(n)
    this.grow = await animOf(n)
    this.water = await animOf(n, 'wateranim', false)
    this.base.play('idle', PlayMode.Once)
    this.base.advance(single(randUnit() * this.base.length), true)
    return true
  }
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.watered = false
    this.thrown = false
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const gr = this.game.granny!
    if (!this.watered) {
      // Granny with the watering can within 48 of it: she throws it
      if (gr.item === Item.WateringCan && !this.thrown) {
        const dx = gr.x - single(this.col * 32 + 16),
          dy = single(gr.y - 16) - single(this.row * 32),
          dz = gr.z
        if (Math.sqrt(dx * dx + dy * dy + dz * dz) < 48) {
          const from = gr.itemFrom
          gr.drop(false)
          this.thrown = true
          this.game.addSparkle(
            new Thrown(
              this.water,
              this,
              from,
              [gr.x, single(gr.y - 16), 0],
              [single(this.col * 32 + 16), single(this.row * 32 + 16), 0],
              20,
              this.game.fx.blue,
              this.game,
            ),
          )
        }
      }
    } else {
      if (this.growing) {
        this.growing = this.grow.advance(dt, false)
        if (!this.growing) this.reached()
      }
      at(this, this.grow, g)
    }
    this.pointT = single(this.pointT - dt)
    this.base.advance(dt, true)
    at(this, this.base, g)
  }
  ladder() {
    return this.watered
  }
  slot9() {
    return true
  }
  /** Granny on it before it is watered: a pointer now and then */
  touched() {
    if (this.thrown || !(this.pointT < 0)) return
    this.pointT = 50
    const p: V3 = [single(this.col * 32 + 16), single(this.row * 32 + 16), 0]
    this.game.animEffect(false, 'point', p, [0, 0, 0], [0, single(-0.02), 0])
  }
  /** the water reached it: the vine's top grows here; each time a stretch finishes, the Vine above grows */
  reached() {
    if (!this.watered) {
      this.watered = true
      this.grow.play('grow_top', PlayMode.Once)
      this.growing = true
      this.game.tip('vine')
      this.base.sfx('activate')
      return
    }
    const up = this.game.map.cell(this.col, this.row - 1)
    if (up && up.typeId() === TileType.Vine) {
      this.growing = (up as Vine).growUp()
      if (this.growing) this.grow.play('grow_mid', PlayMode.Once)
    }
  }
  get thirsty() {
    return !this.watered
  }
}
export class Vine extends MapObject {
  type = TileType.Vine
  private anim!: Animator // +0x18
  private grown = false // +0x1c
  private growing = false // +0x1d
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    return true
  }
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.grown = false
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (!this.grown) return
    if (this.growing) this.growing = this.anim.advance(dt, false)
    at(this, this.anim, g)
  }
  ladder() {
    return this.grown
  }
  /** grows: the top here first, then (each call) the vine above, this one showing its middle; false once it is done */
  growUp(): boolean {
    if (!this.grown) {
      this.grown = true
      this.anim.play('grow_top', PlayMode.Once)
      this.growing = true
    } else if (0 < this.row) {
      const up = this.game.map.cell(this.col, this.row - 1)
      if (up && up.typeId() === TileType.Vine) {
        this.growing = (up as Vine).growUp()
        if (this.growing) {
          this.anim.play('grow_mid', PlayMode.Once)
          return this.growing
        }
      }
    }
    return this.growing
  }
}

/* ---- the agent trap: a seed Granny waters into a flower that eats an agent ---- */
export class AgentTrap extends MapObject {
  type = TileType.AgentTrap
  private anim!: Animator // +0x18
  private water!: Animator // +0x1c
  private state = TrapState.Seed // +0x20
  watered = false // +0x24
  private thrown = false // +0x25
  private pointT = 0 // +0x28
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.water = await animOf(n, 'wateranim', false)
    return true
  }
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.state = TrapState.Seed
    this.watered = false
    this.anim.play('seed', PlayMode.Once)
    this.pointT = 0
    this.thrown = false
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    this.pointT = single(this.pointT - dt)
    switch (this.state) {
      case TrapState.Seed:
      case TrapState.Open:
      case TrapState.Full:
        a.advance(dt, true)
        break
      case TrapState.Growing:
        if (!a.advance(dt, false)) {
          this.state = TrapState.Open
          a.play('idle', PlayMode.Once)
        }
        break
      case TrapState.Eating:
        if (!a.advance(dt, false)) {
          this.state = TrapState.Full
          a.play('caught_idle', PlayMode.Once)
        }
        break
    }
    at(this, a, g)
  }
  /** Granny on the seed: with the watering can she throws it; without, a pointer now and then */
  touched() {
    if (this.watered || this.thrown) return
    const gr = this.game.granny!
    if (gr.item === Item.WateringCan) {
      const dx = gr.x - single(this.col * 32 + 16),
        dy = single(gr.y - 16) - single(this.row * 32),
        dz = gr.z
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) < 48) {
        const from = gr.itemFrom
        gr.drop(false)
        this.thrown = true
        this.game.addSparkle(
          new Thrown(
            this.water,
            this,
            from,
            [gr.x, single(gr.y - 16), 0],
            [single(this.col * 32 + 16), single(this.row * 32 + 16), 0],
            20,
            this.game.fx.blue,
            this.game,
          ),
        )
      }
    } else if (this.pointT < 0) {
      this.pointT = 50
      const p: V3 = [single(this.col * 32 + 16), single(this.row * 32 + 16), 0]
      this.game.animEffect(false, 'point', p, [0, 0, 0], [0, single(-0.02), 0])
    }
  }
  /** the water reached it */
  reached() {
    this.watered = true
    this.state = TrapState.Growing
    this.anim.play('grow', PlayMode.Once)
  }
  /** an agent in it: eaten if it is open */
  eat() {
    if (this.state !== TrapState.Open) return false
    this.state = TrapState.Eating
    this.anim.play('eat', PlayMode.Once)
    return true
  }
  get thirsty() {
    return !this.watered
  }
}

/* ---- the super bonus flower: wakes when every bonus flower has grown; Granny on it sends up three bursts of hearts ---- */
export class SuperBonusFlower extends MapObject {
  type = TileType.SuperBonusFlower
  private active = false // +0x18
  private pointT = 0 // +0x1c
  private anim!: Animator // +0x20
  private state = SuperFlowerState.Seed // +0x24
  private bursts = 0 // +0x28
  private burstT = 0 // +0x2c
  private font!: Font // +0x30
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.font = fontOf(child(n, 'font'))!
    this.anim = await animOf(n)
    this.anim.play('seed', PlayMode.Once)
    this.state = SuperFlowerState.Seed
    this.anim.advance(single(randUnit() * this.anim.length), true)
    this.active = false
    return true
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    const x = single(this.col * 32 + 16)
    if (this.state === SuperFlowerState.Seed) {
      this.pointT = single(this.pointT - dt)
      if (this.active && this.pointT < 0) {
        this.pointT = 30
        this.game.animEffect(false, 'bonus_point', [x, single(this.row * 32 + 24), 0], [0, 0, 0], [0, single(0.02), 0])
      }
    } else if (this.state === SuperFlowerState.Growing) {
      if (!a.advance(dt, false)) {
        a.play('idle', PlayMode.Once)
        this.state = SuperFlowerState.Flower
        if (!this.game.tournament) {
          this.game.addFlowerPower(15)
          this.bursts = 0
          this.burstT = 0
        } else {
          const w = advanceOf(this.font, '350')
          this.game.addSparkle(
            new TextEffect(
              '350',
              [single(x - Math.trunc(w / 2)), single(this.row * 32), 0],
              this.font,
              60,
              () => this.game.texts,
            ),
          )
          a.sfx('hearts')
          this.game.addScore(3500)
          this.bursts = 5
        }
      }
      at(this, a, g)
      return
    } else if (this.state === SuperFlowerState.Flower) {
      // (a tick, not dt, a frame)
      this.burstT = single(this.burstT - 1)
      if (this.burstT < 0 && this.bursts < 3) {
        this.burstT = 20
        this.bursts++
        for (let i = 0; i < 5; i++) {
          const ry = single(randUnit() - 1)
          let vx = single(randUnit() - 0.5),
            vy = ry,
            vz = 0
          const n = Math.sqrt(ry * ry + vx * vx)
          if (n !== 0) {
            vx = single(vx / n)
            vy = single(ry / n)
            vz = 0 // 0 / the length
          }
          const s = single(single(randUnit() * 4) + 2)
          vx = single(s * vx)
          vy = single(vy * s)
          vz = single(vz * s)
          const y = single(this.row * 32 + 16)
          const px = single(single(single(this.col * 32) + single(randUnit() * 16)) + 8)
          this.game.animEffect(false, 'heart', [px, y, 0], [vx, vy, vz], [0, single(0.3), 0])
          a.sfx('hearts')
          this.burstT = single(single(randUnit() + 1) * 30)
        }
      }
    }
    a.advance(dt, true)
    at(this, a, g)
  }
  slot9() {
    return true
  }
  touched() {
    if (!this.active || this.state !== SuperFlowerState.Seed) return
    this.state = SuperFlowerState.Growing
    this.anim.play('grow', PlayMode.Once)
  }
  /** 0x41ea30 */
  wake() {
    if (this.active) return
    this.game.tip('superbonus')
    this.anim.sfx('alert')
    this.pointT = 0
    this.active = true
  }
}

/* ---- the powerups ---- */
export class PowerupSpawn extends MapObject {
  private spawnNode!: XNode // +0x18
  type = TileType.None
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.spawnNode = child(n, 'spawn')!
    await Powerup.load(this.spawnNode) // so a powerup is made within the call during play
    return true
  }
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.make()
  }
  slot9() {
    return true
  }
  private make() {
    this.game.addActor(Powerup.make(this.game, this.spawnNode, this))
  }
  /** slot 9 (0x24): makes its powerup */
  respawn() {
    this.make()
  }
}
export class Powerup {
  private id: Item = Item.None // +4
  private time = 0 // +8
  private p: V3 = [0, 0, 0] // +0xc
  private spawn!: PowerupSpawn // +0x18
  private anim!: Animator // +0x1c
  constructor(private game: ObjGame) {}
  /** its pictures loaded (with its spawn), so make works within the call */
  static load(n: XNode) {
    return animLoad(n)
  }
  static make(game: ObjGame, n: XNode, spawn: PowerupSpawn) {
    const p = new Powerup(game)
    p.anim = animOfNow(n)
    p.anim.play('idle', PlayMode.Once)
    p.id = (parseInt(n.attrs.id ?? '0', 10) | 0) as Item
    p.spawn = spawn
    p.p = spawn.spawnPoint()
    p.time = single(parseFloat(n.attrs.time ?? '0') || 0)
    return p
  }
  /** 0x4148e0 */
  kind() {
    return ActorKind.Powerup
  }
  /** 0x41fcf0: Granny within 16 picks it up */
  update(g: CanvasRenderingContext2D, dt: number) {
    const gr = this.game.granny!
    const dz = gr.z - this.p[2],
      dy = gr.y - this.p[1],
      dx = gr.x - this.p[0]
    if (Math.sqrt(dz * dz + dy * dy + dx * dx) < 16 && gr.pickUp(this.id, this.spawn, this.time)) return false
    this.anim.advance(dt, true)
    this.anim.draw(g, ftol(this.p[0]), ftol(this.p[1]))
    return true
  }
}

/* ---- the bonus heart ---- */
export class Pirate extends MapObject {
  type = TileType.None
  private anim!: Animator // +0x18
  private taken = false // +0x1c
  private font!: Font // +0x20
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.font = fontOf(child(n, 'font'))!
    this.anim.play('pirate', PlayMode.Once)
    this.taken = false
    return true
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.taken) return
    this.anim.advance(dt, true)
    at(this, this.anim, g)
  }
  touched() {
    if (this.taken) return
    const x = single(this.col * 32 + 16)
    this.game.animEffect(false, 'heart', [x, single((this.row + 1) * 32), 0], [0, 0, 0], [0, single(-0.02), 0])
    this.taken = true
    this.game.hearts++
    this.anim.play('heart', PlayMode.Once)
    if (this.game.tournament) {
      this.game.addScore(500)
      const w = advanceOf(this.font, '50')
      this.game.addSparkle(
        new TextEffect('50', [single(x - Math.trunc(w / 2)), single(this.row * 32), 0], this.font, 60, () => this.game.texts),
      )
      return
    }
    this.game.addFlowerPower(3)
  }
}

/* ---- the light switches: all of them flip together; the lights are Game+0x48 ---- */
const switches: LightSwitch[] = [] // DAT_0043fa88
export class LightSwitch extends MapObject {
  type = TileType.None
  private anim!: Animator // +0x18
  private lit = true // +0x1c
  private t = 0 // +0x20
  private pressed = false // +0x24
  constructor(private game: ObjGame) {
    super()
    switches.push(this)
  }
  /** 0x41f790 */
  dispose() {
    const i = switches.indexOf(this)
    if (0 <= i) switches.splice(i, 1)
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    return true
  }
  start(map: GameMap, col: number, row: number) {
    this.anim.play('on', PlayMode.Once)
    this.lit = true
    this.pressed = false
    super.start(map, col, row)
    this.t = 0
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    this.t = single(this.t - dt)
    const gr = this.game.granny!
    const here = this.game.map.cell(cellOf(ftol(gr.x)), cellOf(ftol(gr.y) - 16))
    if (here === this) {
      if (!this.pressed && this.t < 0) {
        const was = this.lit
        this.t = 15
        this.pressed = true
        for (const s of switches) {
          s.lit = !was
          s.anim.play(was ? 'off' : 'on', s === this ? 1 : 0)
        }
        this.game.lights = this.lit ? 1 : 0
      }
    } else if (this.t < 0) this.pressed = false
    this.anim.advance(dt, false)
    at(this, this.anim, g)
  }
}

/* the effects' list type, for the Thrown items */
export type { Effect }
