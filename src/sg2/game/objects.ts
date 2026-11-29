/* The map's objects beyond the land tiles (tiles.txt 8..29). Each draws at its cell's middle, on its bottom row.
     GrannySpawn       vtable 0x435730  type 8: makes Granny (start 0x442850)
     CatSpawn          vtable 0x435754  type 9: makes a random cat of <cats> until it is saved (start 0x442940)
     DogSpawn          vtable 0x435778  type 10 (start 0x442a50)
     AgentSpawn        vtable 0x43579c  type 11 (start 0x41ca20)
     AgentRespawn      vtable 0x4357c0  type 12: where dead agents come back (start 0x442de0)
     Exit              vtable 0x4357e4  type 15 (init 0x442eb0, draw 0x443060, touched 0x443010)
     CatDoor           vtable 0x43580c  type 16 (init 0x4433f0, start 0x443300, draw 0x443530, a cat in 0x443320)
     LockedDoor        vtable 0x435838  type 17 (init 0x4436f0, start 0x4436b0, draw 0x443840, solid 0x4438b0,
                                                  the key 0x443800)
     BonusFlower       vtable 0x43585c  type 18 (init 0x4439e0, dtor 0x443900, draw 0x443e70, touched 0x443bf0,
                                                  trampled 0x444250)
     VineBase          vtable 0x435884  type 19 (init 0x444310, start 0x4442f0, draw 0x4445b0, a ladder 0x434b30,
                                                  touched 0x444900, watered 0x4447f0)
     AgentTrap         vtable 0x4358d0  type 20 (init 0x444cf0, start 0x444ca0, draw 0x41e6b0, touched 0x4450d0,
                                                  watered 0x444fb0, eats 0x41e7b0)
     SuperBonusFlower  vtable 0x4358f4  type 21 (init 0x4453f0, draw 0x4455d0, touched 0x445590, woken 0x445370)
     PowerupSpawn      vtable 0x43591c  type 0 (tiles 22..26) (init 0x41f200, start 0x445b20, makes its Powerup 0x445c00)
     Vine              vtable 0x4358ac  type 27 (init 0x444a10, start 0x4449f0, draw 0x444bd0, a ladder 0x434c30,
                                                  grows 0x444b20)
     Pirate            vtable 0x435944  type 0 (tile 28): the bonus heart (init 0x445c70, draw 0x445fa0, touched 0x445e90)
     LightSwitch       vtable 0x435b6c  type 0 (ctor 0x446030, start 0x446220, draw 0x4462f0)
   and the Powerup actor (vtable 0x435b04, init 0x447830, update 0x41fcf0; actor type 4) a PowerupSpawn makes. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { node } from '../db.ts'
import { fontOf, type Font } from '../ui.ts'
import type { Text } from '../menu.ts'
import { Animator } from './anim.ts'
import { pic } from './skin.ts'
import { ftol, cellOf, rand, randUnit, single } from './float.ts'
import { MapObject, type Effect, type GameMap } from './map.ts'
import { TextEffect, Thrown, type ThrowGame } from './effects.ts'
import type { Granny } from './granny.ts'

type V3 = [number, number, number]

/** what the objects need of the game */
export type ObjGame = ThrowGame & {
  map: GameMap
  granny: Granny | null
  fx: { white: Img; blue: Img; yellow: Img }
  /** Game+0x36 */
  tournament: boolean
  /** Game+0xc4 (0x414710) */
  exitOpen: boolean
  /** Game+0x4c: hearts picked up */
  hearts: number
  /** Game+0x48: the lights are on */
  lights: number
  /** the screen's text layer this frame */
  texts: Text[]
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3): void
  /** the HUD (Game+0x98): 0x42a090, 0x429f60 */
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
}

/** an object's animator: <animator>/<art>, <animator>/<animations>, its <sfx> */
function animOf(n: XNode, which = 'animator', sfx = true) {
  const a = child(n, which)!
  return Animator.make(child(a, 'art')!, child(a, 'animations')!, sfx ? child(n, 'sfx') : null, false)
}
const at = (o: MapObject, a: Animator, g: CanvasRenderingContext2D) => a.draw(g, o.col * 32 + 16, (o.row + 1) * 32)

/* ---- the spawns ---- */
export class GrannySpawn extends MapObject {
  type = 8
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
  type = 9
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
  type = 10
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
  type = 11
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
  type = 12
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442de0: into the map's agent respawns (not in the level editor) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    if (!this.game.editing) map.respawns.push(this) // 0x436d40
  }
}

/* ---- the exit: a seed until the exit opens, grows, then waits for Granny ---- */
export class Exit extends MapObject {
  type = 15
  private anim!: Animator // +0x1c
  private st = 0 // +0x28
  private arrow!: Img // +0x24: <arrow>, blinking beside it once it has grown
  private t = 0 // +0x20
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x442eb0 */
  async init(n: XNode) {
    this.st = 0
    this.anim = await animOf(n)
    this.anim.play('seed', 1)
    const a = await pic(child(n, 'arrow'))
    if (!a) return false
    this.arrow = a
    return true
  }
  /** 0x442e70 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.anim.play('seed', 1)
    this.st = 0
  }
  /** 0x443060: a seed until the exit opens; grows; open, the arrow beside it blinking (each odd tenth of its 90 ticks)
      while it counts down; once Granny has gone in, the level is done */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    const blink = (t: number) => {
      if (ftol(t * single(0.1)) % 2 !== 0) g.drawImage(this.arrow.el, (this.col + 1) * 32, this.row * 32 - 32)
    }
    switch (this.st) {
      case 0:
        a.advance(dt, true)
        if (this.game.exitOpen) {
          a.play('grow', 1)
          this.st = 1
        }
        break
      case 1: {
        // (the count is set to 90 - dt each tick of the growing, so it starts from there)
        this.t = single(90 - dt)
        if (0 < this.t) blink(this.t)
        if (!a.advance(dt, false)) {
          a.play('idle', 1)
          this.st = 2
        }
        break
      }
      case 2:
        this.t = single(this.t - dt)
        if (0 < this.t) blink(this.t)
        a.advance(dt, true)
        break
      case 3:
        if (!a.advance(dt, false)) {
          this.game.levelDone()
          a.play('idle', 1)
          this.st = 2
        }
    }
    at(this, a, g)
  }
  slot9() {
    return true
  }
  /** 0x443010: Granny on it once it is open: she goes in (her state 0x13) */
  touched() {
    if (this.st !== 2) return
    this.game.granny!.leave()
    this.st = 3
    this.anim.play('exit', 1)
  }
  /** 0x434810: open at once (a restart of a level whose exit was open) */
  open() {
    this.st = 2
    this.anim.play('idle', 1)
  }
  /** 0x434840: growing or open */
  isOpen() {
    return this.st === 1 || this.st === 2
  }
}

/* ---- the cat door: each cat through it scores 100 more than the one before, shown as a column of points ---- */
export class CatDoor extends MapObject {
  type = 16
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
  slot9() {
    return true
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
  type = 17
  private anim!: Animator // +0x1c
  private state = 0 // +0x20: 0 locked, 1 unlocking, 2 open
  async init(n: XNode) {
    this.anim = await animOf(n)
    return true
  }
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.state = 0
    this.anim.play('locked', 1)
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.state === 0) this.anim.advance(dt, true)
    else if (this.state === 1 && !this.anim.advance(dt, false)) this.state = 2
    if (this.state !== 2) at(this, this.anim, g)
  }
  solid() {
    return this.state !== 2
  }
  /** 0x443800: the key reached it */
  reached() {
    if (this.state !== 0) return
    this.state = 1
    this.anim.play('unlock', 1)
  }
  /** the map's start: unlocked before (+0x20 not 0) */
  done() {
    return this.state !== 0
  }
  /** a restart: it unlocks again (0x443800) */
  redo() {
    this.reached()
  }
}

/* ---- the bonus flowers: Granny walking over a seed grows it into a flower ---- */
export class BonusFlower extends MapObject {
  type = 18
  private alive = true // +0x1c (draw's result, not read)
  private first = true // +0x1d: the first time it flowers it gives a heart
  private anim!: Animator // +0x20
  private grownUp = false // +0x24
  private font!: Font // +0x28
  private state = 0 // +0x2c: 0 seed, 1 growing, 2 flower, 3 trampled, 4 a trampled seed
  private colour = 0 // +0x30: blue, pink, yellow
  private t = 0 // +0x34
  private map: GameMap | null = null
  constructor(private game: ObjGame) {
    super()
  }
  /** 0x4439e0 */
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.anim.play('seed', 1)
    this.font = fontOf(child(n, 'font'))!
    this.state = 0
    this.first = true
    this.alive = true
    this.grownUp = false
    return true
  }
  /** 0x443970: a seed again, unless it has grown (it stays a flower over a restart); into the map's flowers */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.map = map
    if (this.state === 0 || this.state === 4) {
      this.anim.play('seed', 1)
      this.state = 0
      this.first = true
      this.alive = true
      this.grownUp = false
    }
    map.flowers.push(this) // 0x436dc0
  }
  /** the map's start: grown before */
  done() {
    return this.state !== 0 && this.state !== 4
  }
  /** 0x443b80: a restart: a flower of its colour again, silently */
  redo() {
    const name = ['blue', 'pink', 'yellow'][this.colour]
    if (name) this.anim.play(name, 0)
    this.state = 2
  }
  /** 0x443e70 */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    switch (this.state) {
      case 0:
        a.advance(dt, true)
        at(this, a, g)
        return
      case 1:
        if (!a.advance(dt, false)) {
          const sound: 0 | 1 = this.first ? 1 : 0
          this.colour = rand() % 3
          const name = ['blue', 'pink', 'yellow'][this.colour]
          if (name) a.play(name, sound)
          this.state = 2
          if (this.first) {
            this.first = false
            const x = single(this.col * 32 + 16)
            if (!this.game.tournament) {
              this.game.animEffect(false, 'heart', [x, single((this.row + 1) * 32), 0], [0, 0, 0], [0, single(-0.04), 0])
              this.game.addFlowerPower(1)
            } else {
              const w = advanceOf(this.font, '25')
              this.game.addSparkle(
                new TextEffect('25', [single(x - Math.trunc(w / 2)), single(this.row * 32), 0], this.font, 60, this.game.texts),
              )
              a.sfx('heart')
              this.game.addScore(250)
            }
          }
        }
        break
      case 2:
        a.advance(dt, true)
        break
      case 3:
        this.t = single(this.t - dt)
        if (this.t < 0) {
          this.state = 1
          a.play('grow', 1)
        } else if (!a.advance(dt, false)) return
        break
      case 4:
        this.t = single(this.t - dt)
        if (this.t < 0) this.state = 0
        return
    }
    at(this, a, g)
  }
  slot9() {
    return true
  }
  /** 0x443bf0: Granny on a seed: it grows (the map counts it); when the last one does, the super bonus wakes */
  touched() {
    if (this.state !== 0 || !this.map) return
    const map = this.map
    this.state = 1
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
        this.game.texts,
      ),
    )
    this.anim.play('grow', 1)
  }
  /** dug beside (300 ticks): a flower dies back to a seed for that long, a seed is gone for it; -1 for good */
  trample(t: number) {
    if (t === -1) this.alive = false
    this.t = t
    if (!this.grownUp) {
      this.state = 4
      return
    }
    const name = ['blue_die', 'pink_die', 'yellow_die'][this.colour]
    if (name) this.anim.play(name, 1)
    this.state = 3
  }
}
/** 0x4146c0: every super bonus flower on the map wakes */
function wakeSuperBonus(map: GameMap) {
  for (let c = 0; c < 20; c++)
    for (let r = 0; r < 14; r++) {
      const o = map.cell(c, r)
      if (o && o.typeId() === 0x15) (o as SuperBonusFlower).wake()
    }
}

/* ---- the vine: a base Granny's watering can grows into a vine to climb, up through the Vine cells above it ---- */
export class VineBase extends MapObject {
  type = 19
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
    this.base.play('idle', 1)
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
      if (gr.item === 3 && !this.thrown) {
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
      this.grow.play('grow_top', 1)
      this.growing = true
      this.game.tip('vine')
      this.base.sfx('activate')
      return
    }
    const up = this.game.map.cell(this.col, this.row - 1)
    if (up && up.typeId() === 0x1b) {
      this.growing = (up as Vine).growUp()
      if (this.growing) this.grow.play('grow_mid', 1)
    }
  }
  get thirsty() {
    return !this.watered
  }
}
export class Vine extends MapObject {
  type = 0x1b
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
      this.anim.play('grow_top', 1)
      this.growing = true
    } else if (0 < this.row) {
      const up = this.game.map.cell(this.col, this.row - 1)
      if (up && up.typeId() === 0x1b) {
        this.growing = (up as Vine).growUp()
        if (this.growing) {
          this.anim.play('grow_mid', 1)
          return this.growing
        }
      }
    }
    return this.growing
  }
}

/* ---- the agent trap: a seed Granny waters into a flower that eats an agent ---- */
export class AgentTrap extends MapObject {
  type = 20
  private anim!: Animator // +0x18
  private water!: Animator // +0x1c
  private state = 0 // +0x20: 0 seed, 1 growing, 2 open, 3 eating, 4 full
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
    this.state = 0
    this.watered = false
    this.anim.play('seed', 1)
    this.pointT = 0
    this.thrown = false
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    this.pointT = single(this.pointT - dt)
    switch (this.state) {
      case 0:
      case 2:
      case 4:
        a.advance(dt, true)
        break
      case 1:
        if (!a.advance(dt, false)) {
          this.state = 2
          a.play('idle', 1)
        }
        break
      case 3:
        if (!a.advance(dt, false)) {
          this.state = 4
          a.play('caught_idle', 1)
        }
        break
    }
    at(this, a, g)
  }
  /** Granny on the seed: with the watering can she throws it; without, a pointer now and then */
  touched() {
    if (this.watered || this.thrown) return
    const gr = this.game.granny!
    if (gr.item === 3) {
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
    this.state = 1
    this.anim.play('grow', 1)
  }
  /** an agent in it: eaten if it is open */
  eat() {
    if (this.state !== 2) return false
    this.state = 3
    this.anim.play('eat', 1)
    return true
  }
  get thirsty() {
    return !this.watered
  }
}

/* ---- the super bonus flower: wakes when every bonus flower has grown; Granny on it sends up three bursts of hearts ---- */
export class SuperBonusFlower extends MapObject {
  type = 21
  private active = false // +0x18
  private pointT = 0 // +0x1c
  private anim!: Animator // +0x20
  private state = 0 // +0x24: 0 seed, 1 growing, 2 flower
  private bursts = 0 // +0x28
  private burstT = 0 // +0x2c
  private font!: Font // +0x30
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.font = fontOf(child(n, 'font'))!
    this.anim = await animOf(n)
    this.anim.play('seed', 1)
    this.state = 0
    this.anim.advance(single(randUnit() * this.anim.length), true)
    this.active = false
    return true
  }
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim
    const x = single(this.col * 32 + 16)
    if (this.state === 0) {
      this.pointT = single(this.pointT - dt)
      if (this.active && this.pointT < 0) {
        this.pointT = 30
        this.game.animEffect(false, 'bonus_point', [x, single(this.row * 32 + 24), 0], [0, 0, 0], [0, single(0.02), 0])
      }
    } else if (this.state === 1) {
      if (!a.advance(dt, false)) {
        a.play('idle', 1)
        this.state = 2
        if (!this.game.tournament) {
          this.game.addFlowerPower(15)
          this.bursts = 0
          this.burstT = 0
        } else {
          const w = advanceOf(this.font, '350')
          this.game.addSparkle(
            new TextEffect('350', [single(x - Math.trunc(w / 2)), single(this.row * 32), 0], this.font, 60, this.game.texts),
          )
          a.sfx('hearts')
          this.game.addScore(3500)
          this.bursts = 5
        }
      }
      at(this, a, g)
      return
    } else if (this.state === 2) {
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
    if (!this.active || this.state !== 0) return
    this.state = 1
    this.anim.play('grow', 1)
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
export class PowerupSpawn extends MapObject {
  private spawnNode!: XNode // +0x18
  type = 0
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.spawnNode = child(n, 'spawn')!
    return true
  }
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    await this.make()
  }
  slot9() {
    return true
  }
  private async make() {
    this.game.addActor(await Powerup.make(this.game, this.spawnNode, this))
  }
  /** slot 9 (0x24): makes its powerup */
  respawn() {
    void this.make()
  }
}
export class Powerup {
  private id = 0 // +4
  private time = 0 // +8
  private p: V3 = [0, 0, 0] // +0xc
  private spawn!: PowerupSpawn // +0x18
  private anim!: Animator // +0x1c
  constructor(private game: ObjGame) {}
  static async make(game: ObjGame, n: XNode, spawn: PowerupSpawn) {
    const p = new Powerup(game)
    p.anim = await animOf(n)
    p.anim.play('idle', 1)
    p.id = parseInt(n.attrs.id ?? '0', 10) | 0
    p.spawn = spawn
    p.p = spawn.spawnPoint()
    p.time = single(parseFloat(n.attrs.time ?? '0') || 0)
    return p
  }
  /** 0x435c60 */
  kind() {
    return 4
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
  type = 0
  private anim!: Animator // +0x18
  private taken = false // +0x1c
  private font!: Font // +0x20
  constructor(private game: ObjGame) {
    super()
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.font = fontOf(child(n, 'font'))!
    this.anim.play('pirate', 1)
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
    this.anim.play('heart', 1)
    if (this.game.tournament) {
      this.game.addScore(500)
      const w = advanceOf(this.font, '50')
      this.game.addSparkle(
        new TextEffect('50', [single(x - Math.trunc(w / 2)), single(this.row * 32), 0], this.font, 60, this.game.texts),
      )
      return
    }
    this.game.addFlowerPower(3)
  }
}

/* ---- the light switches: all of them flip together; the lights are Game+0x48 ---- */
const switches: LightSwitch[] = [] // DAT_0043fa88
export class LightSwitch extends MapObject {
  type = 0
  private anim!: Animator // +0x18
  private lit = true // +0x1c
  private t = 0 // +0x20
  private pressed = false // +0x24
  constructor(private game: ObjGame) {
    super()
    switches.push(this)
  }
  /** 0x4460a0 */
  dispose() {
    const i = switches.indexOf(this)
    if (0 <= i) switches.splice(i, 1)
  }
  async init(n: XNode) {
    this.anim = await animOf(n)
    return true
  }
  start(map: GameMap, col: number, row: number) {
    this.anim.play('on', 1)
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
