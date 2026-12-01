/* The map's objects beyond the land tiles (tiles.txt 8..28, 57, 58). Each draws at its cell's middle, on its bottom row;
   its type (slot 24, 0x4344d0) is its tile number, but for the PowerupSpawn's 0 (0x434eb0).
     GrannySpawn             vtable 0x487c7c  tile 8: makes Granny (start 0x442850)
     CatSpawn                vtable 0x487ce0  tile 9: makes a random cat of <cats> until it is saved (start 0x442940)
     DogSpawn                vtable 0x487d44  tile 10 (start 0x442a50)
     AgentSpawn              vtable 0x487da8  tile 11 (start 0x442b20)
     AgentRespawn            vtable 0x487e70  tile 12: where dead agents come back (start 0x442de0)
     SuperAgentSpawn         vtable 0x487e0c  tile 13 (start 0x442c70)
     SuperAgentRespawn       vtable 0x487ed4  tile 14 (start 0x442e10)
     HorizontalAgentRespawn  vtable 0x487f38  tile 58: where dogs come back (start 0x442e40)
     Exit                    vtable 0x487f9c  tile 15 (init 0x442eb0, start 0x442e70, draw 0x443060, touched 0x443010)
     CatDoor                 vtable 0x48800c  tile 16 (init 0x4433f0, start 0x443300, draw 0x443530)
     LockedDoor              vtable 0x488078  tile 17 (init 0x4436f0, start 0x4436b0, draw 0x443840, solid 0x4438b0)
     BonusFlower             vtable 0x488c28  tile 18 (init 0x4439e0, start 0x443970, draw 0x443e70, touched 0x443bf0)
     VineBase                vtable 0x4880dc  tile 19 (init 0x444310, start 0x4442f0, draw 0x4445b0, a ladder 0x434b30,
                                                        touched 0x444900)
     AgentTrap               vtable 0x4881a8  tile 20 (init 0x444cf0, start 0x444ca0, draw 0x444e80, touched 0x4450d0)
     SuperBonusFlower        vtable 0x48820c  tile 21 (init 0x4453f0, start 0x445320, draw 0x4455d0, touched 0x445590)
     PowerupSpawn            vtable 0x48827c  tiles 22..26, 57 (init 0x445b40, start 0x445b20, draw 0x445bf0)
     Vine                    vtable 0x488144  tile 27 (init 0x444a10, start 0x4449f0, draw 0x444bd0, a ladder 0x434c30)
     Pirate                  vtable 0x4882e4  tile 28: the bonus heart (init 0x445c70, start 0x445dd0, draw 0x445fa0,
                                                        touched 0x445e90)
     LightSwitch             vtable 0x488c98  no tile (init 0x446110, start 0x446220, draw 0x4462f0)
   and the Powerup actor (vtable 0x487704, init 0x447830, update 0x447aa0; actor kind 5) a PowerupSpawn makes. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { node } from '../db.ts'
import { fontOf, type Font } from '../ui.ts'
import type { Text } from '../menu.ts'
import { Animator } from './anim.ts'
import { pic } from './skin.ts'
import { ftol, cellOf, rand, randUnit, single } from './float.ts'
import { Debris, MapObject, type Effect, type GameMap } from './map.ts'
import { AnimEffect, Sparkle, TextEffect, Thrown, type ThrowGame } from './effects.ts'
import type { Granny } from './granny.ts'
import { TRAP_EATS } from '../../../sg2.5/src/ww.ts'
import { ActorKind, DoorState, ExitState, FlowerState, Item, PlayMode, SuperFlowerState, TileType, TrapState } from './codes.ts'

type V3 = [number, number, number]

/** what the objects need of the game */
export type ObjGame = ThrowGame & {
  map: GameMap
  granny: Granny | null
  fx: { white: Img; blue: Img; yellow: Img }
  /** Game+0x496 */
  tournament: boolean
  /** Game+0x550 (0x414710) */
  exitOpen: boolean
  /** Game+0x4c4: the lights are on */
  lights: number
  /** the screen's text layer this frame */
  texts: Text[]
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3): void
  /** 0x413440 / 0x413460: into the sparkles (+0x4e8) / the effects behind the actors (+0x500) */
  addEffect(e: Effect): void
  /** 0x415190: the dogs and agents within r of p are caught in a blast (their +0x32) */
  blast(p: V3, r: number): void
  /** the HUD (Game+0x514): 0x42a090, 0x429f60 */
  addScore(n: number): void
  addFlowerPower(n: number): void
  /** 0x413420: into the actors */
  addActor(a: { update(g: CanvasRenderingContext2D, dt: number): boolean }): void
  /** 0x413480: through the exit: the level's summary */
  levelDone(): void
  /** the tutorial's tips: 0x425650 (a vine grew), 0x425530 (the super bonus woke) */
  tip(which: 'vine' | 'superbonus'): void
  /** the actors (spawns make them) */
  makeGranny(n: XNode, spawn: MapObject): Promise<void>
  makeCat(n: XNode, spawn: MapObject): Promise<unknown>
  /** +0x499: the level editor is up */
  readonly editing: boolean
  makeDog(n: XNode, spawn: MapObject): Promise<void>
  makeAgent(n: XNode, spawn: MapObject): Promise<void>
  makeSuperAgent(n: XNode, spawn: MapObject): Promise<void>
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
  /** 0x442850: the map's Granny spawn; Granny (DAT_004a1168) made from <granny>, unless the level editor is up */
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    map.grannySpawn = this
    if (!this.game.editing) await this.game.makeGranny(child(this.node, 'granny')!, this)
  }
}
export class CatSpawn extends MapObject {
  type = TileType.CatSpawn
  occupied = true // +0x20: its cat is not saved yet (a cat saved stays saved over a restart, outside the tutorials)
  cat: unknown = null // +0x1c
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442940: into the map's cats (once); while occupied, a random cat of <cats> (rand() % n) */
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    if (!map.cats.includes(this)) map.cats.push(this) // 0x436df0
    if (!this.occupied) {
      this.cat = null
      return
    }
    const cs = child(this.node, 'cats')!
    this.cat = await this.game.makeCat(cs.kids[rand() % cs.kids.length], this)
  }
  /** the map's start, in a tutorial map: occupied again */
  tutorialSpawn() {
    this.occupied = true
  }
}
export class DogSpawn extends MapObject {
  type = TileType.DogSpawn
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442a50 */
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
  /** 0x442b20: an agent of the skin's kind (/levelskin/<skin>/agent) */
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    await this.game.makeAgent(node(map.skin.name + '/agent')!, this)
  }
}
export class AgentRespawn extends MapObject {
  type = TileType.AgentRespawn
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442de0: into the map's agent respawns (not in the level editor) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    if (!this.game.editing) map.respawns.push(this) // 0x436d40
  }
}
export class SuperAgentSpawn extends MapObject {
  type = TileType.SuperAgentSpawn
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442c70: a super agent (an agent, vtable 0x488c08, +0xd64 set, +0xda4 1.05) of the skin's kind
      (/levelskin/<skin>/superagent) */
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    await this.game.makeSuperAgent(node(map.skin.name + '/superagent')!, this)
  }
}
export class SuperAgentRespawn extends MapObject {
  type = TileType.SuperAgentRespawn
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442e10: into the map's super agent respawns (0x436d60) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    if (!this.game.editing) map.superRespawns.push(this)
  }
}
export class HorizontalAgentRespawn extends MapObject {
  type = TileType.HorizontalAgentRespawn
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442e40: into the map's sideways respawns (0x436d80) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    if (!this.game.editing) map.hRespawns.push(this)
  }
}

/* ---- the exit: a seed until the exit opens, grows, then waits for Granny ---- */
export class Exit extends MapObject {
  type = TileType.Exit
  private anim!: Animator // +0x1c
  private st = ExitState.Seed // +0x28
  private arrow!: Img // +0x24: <arrow>, blinking beside it once it has grown
  private t = 0 // +0x20
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442eb0 */
  async init(n: XNode) {
    this.st = ExitState.Seed
    this.anim = await animOf(n)
    this.anim.play('seed', PlayMode.Once)
    const a = await pic(child(n, 'arrow'))
    if (!a) return false
    this.arrow = a
    return true
  }
  /** 0x442e70 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.anim.play('seed', PlayMode.Once)
    this.st = ExitState.Seed
  }
  /** 0x443060: a seed until the exit opens; grows; open, the arrow beside it blinking (each odd tenth of its 90 ticks)
      while it counts down; once Granny has gone in, the level is done */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    const blink = (t: number) => {
      if (ftol(t * single(0.1)) % 2 !== 0) g.drawImage(this.arrow.el, (this.col + 1) * 32, this.row * 32 - 32)
    }
    switch (this.st) {
      case ExitState.Seed:
        a.advance(dt, true)
        if (this.game.exitOpen) {
          a.play('grow', PlayMode.Once)
          this.st = ExitState.Grow
        }
        break
      case ExitState.Grow: {
        // (the count is set to 90 - dt each tick of the growing, so it starts from there)
        this.t = single(90 - dt)
        if (0 < this.t) blink(this.t)
        if (!a.advance(dt, false)) {
          a.play('idle', PlayMode.Once)
          this.st = ExitState.Open
        }
        break
      }
      case ExitState.Open:
        this.t = single(this.t - dt)
        if (0 < this.t) blink(this.t)
        a.advance(dt, true)
        break
      case ExitState.Entered:
        if (!a.advance(dt, false)) {
          this.game.levelDone()
          a.play('idle', PlayMode.Once)
          this.st = ExitState.Open
        }
    }
    at(this, a, g)
  }
  /** 0x443010: Granny on it once it is open: she goes in (GrannyState.Gone) */
  touched() {
    if (this.st !== ExitState.Open) return
    this.game.granny!.leave()
    this.st = ExitState.Entered
    this.anim.play('exit', PlayMode.Once)
  }
  /** 0x434810: open at once (a restart of a level whose exit was open) */
  open() {
    this.st = ExitState.Open
    this.anim.play('idle', PlayMode.Once)
  }
  /** 0x434840: growing or open */
  isOpen() {
    return this.st === ExitState.Grow || this.st === ExitState.Open
  }
}

/* ---- the cat door: each cat through it scores 100 more than the one before, shown as a column of points ---- */
export class CatDoor extends MapObject {
  type = TileType.CatDoor
  private anim!: Animator // +0x2c
  private font!: Font // +0x28
  private t = 0 // +0x20
  private n = 0 // +0x24: cats in a row
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.font = fontOf(child(n, 'scorefont'))!
    return true
  }
  private map: GameMap | null = null
  /** 0x443300 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.map = map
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
  /** 0x443320: a cat goes through (the map counts it saved) */
  enter() {
    this.t = 60
    this.n++
    this.anim.sfx(String(Math.min((this.n + 1) * 100, 700)))
    this.game.addScore(this.n * 100)
    if (this.map) this.map.catsSaved++
  }
}
/** a string's width in a font (0x457570) */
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
  private anim!: Animator // +0x1c
  private state = DoorState.Locked // +0x20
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
  /** 0x443800: the key reached it */
  reached() {
    if (this.state !== DoorState.Locked) return
    this.state = DoorState.Unlocking
    this.anim.play('unlock', PlayMode.Once)
  }
  /** still locked (+0x20 0) */
  get locked() {
    return this.state === DoorState.Locked
  }
  /** the map's start: unlocked before (+0x20 not 0) */
  done() {
    return this.state !== DoorState.Locked
  }
  /** a restart: it unlocks again (0x443800) */
  redo() {
    this.reached()
  }
}

/* ---- the bonus flowers: Granny walking over a seed grows it into a flower ---- */
export class BonusFlower extends MapObject {
  type = TileType.BonusFlower
  private alive = true // +0x1c (draw's result, not read)
  private first = true // +0x1d: the first time it flowers it gives a heart
  private anim!: Animator // +0x20
  private grownUp = false // +0x24
  private font!: Font // +0x28
  private state = FlowerState.Seed // +0x2c
  private colour = 0 // +0x30: blue, pink, yellow
  private t = 0 // +0x34
  private map: GameMap | null = null
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x4439e0 */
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
  /** 0x443970: a seed again, unless it has grown (it stays a flower over a restart); into the map's flowers */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.map = map
    if (this.state === FlowerState.Seed || this.state === FlowerState.TrampledSeed) {
      this.anim.play('seed', PlayMode.Once)
      this.state = FlowerState.Seed
      this.first = true
      this.alive = true
      this.grownUp = false
    }
    map.flowers.push(this) // 0x436dc0
  }
  /** the map's start: grown before */
  done() {
    return this.state !== FlowerState.Seed && this.state !== FlowerState.TrampledSeed
  }
  /** 0x443b80: a restart: a flower of its colour again, silently */
  redo() {
    const name = ['blue', 'pink', 'yellow'][this.colour]
    if (name) this.anim.play(name, PlayMode.Silent)
    this.state = FlowerState.Flower
  }
  /** 0x443e70 */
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
          this.colour = rand() % 3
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
  /** 0x443bf0: Granny on a seed: it grows (the map counts it); when the last one does, the super bonus wakes */
  touched() {
    if (this.state !== FlowerState.Seed || !this.map) return
    const map = this.map
    this.state = FlowerState.Growing
    map.flowersGrown++
    if (map.flowersGrown === map.flowers.length) wakeSuperBonus(map)
    this.grownUp = true
    const s = String(Math.trunc((map.flowersGrown * 100) / map.flowers.length)) + '%'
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
/** 0x4146c0: every super bonus flower on the map wakes */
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
  private base!: Animator // +0x1c
  private grow!: Animator // +0x20
  watered = false // +0x24
  private growing = false // +0x25
  private thrown = false // +0x26
  private water!: Animator // +0x28
  private pointT = 0 // +0x2c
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
  /** the map's start: watered before (+0x24) */
  done() {
    return this.watered
  }
  /** a restart: it is watered again at once and the vine grows back (0x4447f0) */
  redo() {
    this.reached()
  }
}
export class Vine extends MapObject {
  type = TileType.Vine
  private anim!: Animator // +0x1c
  private grown = false // +0x20
  private growing = false // +0x21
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
/** the agent trap's full state, after its eating ones */
const FULL = TrapState.Eating + TRAP_EATS.length
export class AgentTrap extends MapObject {
  type = TileType.AgentTrap
  private anim!: Animator // +0x1c
  private water!: Animator // +0x20
  /** +0x24: TrapState, Eating + n eating TRAP_EATS[n] (a gorilla, a tiki man, a robocat; ww.ts: a gnome), then FULL (6;
      Winter Wonderland: 7) */
  private state: number = TrapState.Seed
  watered = false // +0x28
  private thrown = false // +0x29
  private pointT = 0 // +0x2c
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x444cf0 */
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.water = await animOf(n, 'wateranim', false)
    return true
  }
  /** 0x444ca0 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.state = TrapState.Seed
    this.watered = false
    this.anim.play('seed', PlayMode.Once)
    this.pointT = 0
    this.thrown = false
  }
  /** 0x444e80 */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    this.pointT = single(this.pointT - dt)
    switch (this.state) {
      case TrapState.Seed:
      case TrapState.Open:
      case FULL:
        a.advance(dt, true)
        break
      case TrapState.Growing:
        if (!a.advance(dt, false)) {
          this.state = TrapState.Open
          a.play('idle', PlayMode.Once)
        }
        break
      default:
        if (!a.advance(dt, false)) {
          a.play('caught_idle_' + TRAP_EATS[this.state - TrapState.Eating], PlayMode.Once)
          this.state = FULL
        }
        break
    }
    at(this, a, g)
  }
  /** 0x4450d0: Granny on the seed: with the watering can (item 3) within 48 she throws it; without, a pointer now and
      then */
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
  /** 0x444fe0: an agent (by its name) in it: eaten if it is open, "eat_<name>" */
  eat(name: string) {
    if (this.state !== TrapState.Open) return false
    const i = TRAP_EATS.indexOf(name)
    if (i >= 0) this.state = TrapState.Eating + i
    this.anim.play('eat_' + name, PlayMode.Once)
    return true
  }
  get thirsty() {
    return !this.watered
  }
}

/* ---- the super bonus flower: wakes when every bonus flower has grown; Granny on it sends up three bursts of hearts ---- */
export class SuperBonusFlower extends MapObject {
  type = TileType.SuperBonusFlower
  private active = false // +0x1c
  private pointT = 0 // +0x20
  private anim!: Animator // +0x24
  private state = SuperFlowerState.Seed // +0x28
  private bursts = 0 // +0x2c
  private burstT = 0 // +0x30
  private font!: Font // +0x34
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
  /** 0x445320: a seed, asleep */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.anim.play('seed', PlayMode.Once)
    this.active = false
    this.state = SuperFlowerState.Seed
  }
  /** 0x4455d0 */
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
          this.game.addFlowerPower(0x14)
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
  touched() {
    if (!this.active || this.state !== SuperFlowerState.Seed) return
    this.state = SuperFlowerState.Growing
    this.anim.play('grow', PlayMode.Once)
  }
  /** 0x434de0: the map's start: it has grown (or is growing) */
  isOpen() {
    return this.state !== SuperFlowerState.Seed
  }
  /** 0x434df0: awake */
  isOpen2() {
    return this.active
  }
  /** a restart: grown before, a flower again at once; awake before, it wakes again */
  reshow(grown: boolean) {
    if (grown) {
      this.state = SuperFlowerState.Flower
      this.anim.play('idle', PlayMode.Once)
    } else this.wake()
  }
  /** 0x445370 */
  wake() {
    if (this.active) return
    this.game.tip('superbonus')
    this.anim.sfx('alert')
    this.pointT = 0
    this.active = true
  }
}

/* ---- the powerups ---- */
/** spawn/id to the tile it stands for (0x445b40) */
const POWERUP_TILE: Record<number, TileType> = {
  [Item.Key]: TileType.KeySpawn,
  [Item.Umbrella]: TileType.UmbrellaSpawn,
  [Item.WateringCan]: TileType.WateringCanSpawn,
  [Item.Jackhammer]: TileType.JackhammerSpawn,
  [Item.Purse]: TileType.PurseSpawn,
  [Item.Bomb]: TileType.BombSpawn,
}
export class PowerupSpawn extends MapObject {
  private spawnNode!: XNode // +0x1c
  private id: Item = Item.None // +0x20
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x445b40: its type is the tile its <spawn>'s id stands for */
  async init(n: XNode) {
    this.spawnNode = child(n, 'spawn')!
    this.id = parseInt(this.spawnNode.attrs.id ?? '0', 10) | 0
    if (POWERUP_TILE[this.id] !== undefined) this.type = POWERUP_TILE[this.id]
    await Powerup.load(this.spawnNode) // so its powerup is made within the call, as in the original
    return true
  }
  /** 0x445b20: its powerup made (slot 25) */
  start(map: GameMap, col: number, row: number) {
    this.row = row
    this.col = col
    this.blasted = false
    this.respawn()
  }
  /** 0x434eb0 */
  typeId() {
    return TileType.None
  }
  /** slot 25 (0x445c00): a Powerup of its <spawn>, into the actors */
  respawn() {
    this.game.addActor(Powerup.make(this.game, this.spawnNode, this))
  }
}
/** Powerup (vtable 0x487704, init 0x447830, update 0x447aa0, kind 5): an item Granny picks up; with id 7, the lit bomb
    she drops (made from the bomb spawn's <bomb>), which counts down, blows up and is gone 2 ticks after */
export class Powerup {
  private id: Item = Item.None // +4
  private time = 0 // +8
  p: V3 = [0, 0, 0] // +0xc
  private spawn: PowerupSpawn | null = null // +0x18
  private anim!: Animator // +0x1c
  private font: Font | null = null // +0x20 (the bomb's)
  private exploded = false // +0x24
  private total = 0 // +0x28
  /** the bomb's smoke (made, as 0x447aa0 does, from animations/bomb_blow_animation) */
  private smoke: AnimEffect | null = null
  constructor(private game: ObjGame) {}
  /** 0x447830: at its spawn's point (the bomb's is set after) */
  /** its pictures loaded (and, for the lit bomb, its smoke's), so make works within the call */
  static async load(n: XNode) {
    await animLoad(n)
    if ((parseInt(n.attrs.id ?? '0', 10) | 0) === Item.LitBomb) await animLoad(node('animations/bomb_blow_animation')!)
  }
  static make(game: ObjGame, n: XNode, spawn: PowerupSpawn | null) {
    const p = new Powerup(game)
    p.anim = animOfNow(n)
    p.anim.play('idle', PlayMode.Once)
    p.id = parseInt(n.attrs.id ?? '0', 10) | 0
    p.spawn = spawn
    if (spawn) p.p = spawn.spawnPoint()
    p.time = p.total = single(parseFloat(n.attrs.time ?? '0') || 0)
    if (p.id === Item.LitBomb) {
      p.font = fontOf(child(n, 'font'))
      const b = node('animations/bomb_blow_animation')!
      p.smoke = new AnimEffect(animOfNow(b))
    }
    p.exploded = false
    return p
  }
  /** 0x419ef0 */
  kind() {
    return ActorKind.Powerup
  }
  /** 0x447aa0: gone without Granny; she takes it within 16 (not the lit bomb) */
  update(g: CanvasRenderingContext2D, dt: number) {
    const gr = this.game.granny
    if (!gr) return false
    const dz = gr.z - this.p[2],
      dy = gr.y - this.p[1],
      dx = gr.x - this.p[0]
    if (Math.sqrt(dx * dx + dy * dy + dz * dz) < 16 && this.id !== Item.LitBomb && gr.pickUp(this.id, this.spawn, this.time))
      return false
    if (this.id === Item.LitBomb) {
      this.time = single(this.time - dt)
      if (this.time < -2) {
        this.spawn!.respawn()
        return false
      }
      if (this.time < 0 && !this.exploded) this.explode()
      if (0 < this.time) {
        const n = String(ftol(single(this.time / this.total) * 5 + 1))
        this.game.texts.push({ font: this.font!, text: n, x: ftol(this.p[0]), y: ftol(this.p[1] - 35), alpha: 255 })
      }
    }
    this.anim.advance(dt, true)
    this.anim.draw(g, ftol(this.p[0]), ftol(this.p[1]))
    return true
  }
  /** "explode"; its smoke; every object in the 3 x 3 cells around blown up (slot 22), dirt and rock that were whole
      (by their +0x10 type, 1 or 2) throwing four 16 x 16 chunks each through fx/blow_alpha, the dogs and agents within 48
      caught (Game 0x415190, once a chunk); 150 white or yellow sparks */
  private explode() {
    const gm = this.game,
      map = gm.map,
      [x, y] = this.p
    this.anim.sfx('explode')
    const sm = this.smoke!
    sm.start('smoke_up', this.p, [0, 0, 0], [0, 0, 0])
    gm.addSparkle(sm)
    const cx = cellOf(ftol(x)),
      cy = cellOf(ftol(single(y - 16)))
    for (let i = -1, ox = -32; ox < 33; i++, ox += 32)
      for (let j = -1, oy = -32; oy < 33; j++, oy += 32) {
        const t = map.cell(cx + i, cy + j) as (MapObject & { intact?(): boolean }) | null
        if (!t) continue
        let im: Img | null = null
        if (t.type === TileType.Grass && t.intact?.()) im = map.skin.dirtBlown
        else if (t.type === TileType.Rock && t.intact?.()) im = map.skin.rockBlown
        t.blast()
        if (!im) continue
        for (let k = 0; k < 4; k++) {
          const sx = randUnit() <= 0.5 ? 0x70 : 0x60
          const sy = randUnit() <= 0.5 ? 0x70 : 0x60
          const vy = single(single(randUnit() * 8) - 8)
          const vx = single(single(randUnit() * 12) - 6)
          const spin = single(single(randUnit() * 5) - 2.5)
          gm.blast(this.p, 48)
          gm.addEffect(
            new Debris(im, [sx, sy, 16, 16], [single(ox + x), single(oy + y), 0], [vx, vy, 0], [0, single(0.2), 0], spin, 1),
          )
        }
      }
    for (let k = 0; k < 150; k++) {
      const sx = randUnit() <= 0.5 ? 4 : 0
      const sy = randUnit() <= 0.5 ? 4 : 0
      const vy = single(single(randUnit() * 60) - 30)
      const vx = single(single(randUnit() * 60) - 30)
      const im = (rand() & 1) === 0 ? gm.fx.yellow : gm.fx.white
      gm.addSparkle(new Sparkle(im, [sx, sy, 4, 4], [x, y, this.p[2]], [vx, vy, 0], [0, 0, 0], 5, 0, single(0.9)))
    }
    this.exploded = true
  }
}

/* ---- the bonus level's hearts ---- */
/** Pirate (vtable 0x4882e4, type 0x1c): a heart of the bonus level; the last one taken ends the level */
export class Pirate extends MapObject {
  type = TileType.Pirate
  private anim!: Animator // +0x1c
  private taken = false // +0x20
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x445c70 (its <font>, +0x24, is never drawn) */
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.anim.play('pirate', PlayMode.Once)
    this.taken = false
    this.type = TileType.Pirate
    return true
  }
  /** 0x445dd0: into the map's hearts (0x436e20, once) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.type = TileType.Pirate
    this.anim.play('pirate', PlayMode.Once)
    this.taken = false
    if (!map.pirates.includes(this)) map.pirates.push(this)
  }
  /** 0x445fa0 */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.taken) return
    this.anim.advance(dt, true)
    at(this, this.anim, g)
  }
  /** 0x445e90: a heart rises; the map counts it (0x436e50: 100 points; all of them, the level is done) */
  touched() {
    if (this.taken) return
    this.game.animEffect(
      false,
      'heart',
      [single(this.col * 32 + 16), single((this.row + 1) * 32), 0],
      [0, 0, 0],
      [0, single(-0.02), 0],
    )
    this.taken = true
    const map = this.game.map
    map.hearts++
    this.game.addScore(100)
    if (map.hearts === map.pirates.length) this.game.levelDone()
    this.anim.play('heart', PlayMode.Once)
  }
}

/* ---- the light switches: all of them flip together; the lights are Game+0x4c4 ---- */
const switches: LightSwitch[] = [] // DAT_004a96e0
/** LightSwitch (vtable 0x488c98, ctor 0x446030 puts it in the list, dtor 0x4460a0 takes it out) */
export class LightSwitch extends MapObject {
  private anim!: Animator // +0x1c
  private lit = true // +0x20
  private t = 0 // +0x24
  private pressed = false // +0x28
  constructor(private game: ObjGame) {
    super()
    switches.push(this)
  }
  /** 0x4460a0 */
  dispose() {
    const i = switches.indexOf(this)
    if (0 <= i) switches.splice(i, 1)
  }
  /** 0x446110 */
  async init(n: XNode) {
    this.anim = await animOf(n)
    return true
  }
  /** 0x446220 */
  start(map: GameMap, col: number, row: number) {
    this.anim.play('on', PlayMode.Once)
    this.lit = true
    this.pressed = false
    super.start(map, col, row)
    this.t = 0
  }
  /** 0x4462f0: Granny's cell (0x441cf0) this one: once its 15 ticks are up and it was let go, every switch flips */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    this.t = single(this.t - dt)
    const gr = this.game.granny
    if (gr && this.game.map.cell(cellOf(ftol(gr.x)), cellOf(ftol(gr.y) - 16)) === this) {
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
