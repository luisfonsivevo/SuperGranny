/* The land tiles: 4 x 4 corner pictures of the level skin, the ones Granny digs or breaks sharing LandTile's slots:
     GrassLandTile         vtable 0x488398  type 1 (dirt): dug into a hole that fills back in
     FakeGrassLandTile     vtable 0x488428  type 6, drawn as dirt (its type is dirt's): not solid; found out when touched
     RockLandTile          vtable 0x4884b8  type 2: broken by the jackhammer, for good
     FakeRockLandTile      vtable 0x4885d8  type 0x3b, drawn as rock: not solid; found out when touched
     SuperRockLandTile     vtable 0x488548  type 0x3c: never breaks
     LadderLandTile        vtable 0x488668  type 3
     HiddenLadderLandTile  vtable 0x4886f8  type 4: shows, and is a ladder, once the exit is open
     MonkeyBarsLandTile    vtable 0x488788  type 5
     LavaLandTile          vtable 0x488818  type 7: drawn in three passes of its own (slots 36..38)
     WaterTile             type 0x37: dug like dirt; what stands in it is in water
     IcyTile               type 0x38: solid; what stands on it slides
   LandTile's fields: +0x1c (a count the refill sets), +0x20 the refill's clock, +0x24 refilling, +0x28 an agent in it,
   +0x2c a dog in it, +0x30 the hole's clock, +0x34 dug (a hole; rock: broken), +0x38 the dig's stage (1..3). */
import { drawFakeTile, drawTile, Debris, MapObject, type Effect, type GameMap, type Lava, type Stander } from './map.ts'
import { ftol, randUnit, single } from './float.ts'
import { TileType } from './codes.ts'

/** what the tiles need of the game */
export type TileGame = {
  /** Granny's position (DAT_004a1168 +0xc..+0x14) */
  granny: { x: number; y: number; z: number } | null
  /** Game+0x497: the holes' clocks run */
  timers: boolean
  /** 0x414710: the exit is open */
  exitOpen: boolean
  /** 0x414720: into the list of tiles being dug (+0x4d0) */
  addDigging(t: LandTile): void
  /** 0x413460: into the effects behind the actors (+0x500) */
  addEffect(e: Effect): void
  /** the tutorial's triggers: 0x425450 (something fell in a hole), 0x425490 / 0x4254f0 (a hole closed on something),
      0x425570 (a hole dug) */
  trigger(which: 'fell' | 'squished' | 'dug'): void
  /** the skin's background (+0x20), scratch surface (+0xa0) and dig masks (+0x94..+0x9c) */
  skinBg: HTMLCanvasElement
  scratch: HTMLCanvasElement
  dig: { el: HTMLCanvasElement }[]
  /** the skin's dirt (+0x44), the pieces' picture */
  dirt: { el: HTMLCanvasElement }
}
/** an agent or dog in a hole */
export type Occupant = {
  squish(): void
}

/* 0x439620: pieces of the skin's dirt picture (whatever the tile) fly off as it is dug or cracked: for each 2-pixel band of the stage, a
   row of 1 or 2 pixel pieces across the cell, thrown away from Granny */
function debris(g: TileGame, col: number, row: number, stage: number, rows: number) {
  const gr = g.granny
  if (!gr) return
  const top = ftol((stage * 0x23 - 0x23) / 3)
  for (let band = 0; band < rows; band += 2) {
    let x = 0
    do {
      const sx = x + 0x60,
        sy = top + 0x60 + band
      const w = randUnit() <= 0.5 ? 1 : 2
      const h = randUnit() <= 0.5 ? 1 : 2
      x += w
      const py = single(row * 32 + top + band),
        px = single(col * 32 + x)
      let vx = single((single(16 - randUnit() * 32) + gr.x - px) * -1)
      let vy = single(gr.y - 32 - py)
      let vz = single(gr.z - 0)
      const k = single(randUnit() * single(0.1) + single(0.02))
      vx = single(k * vx)
      vy = single(k * vy)
      vz = single(vz * k)
      g.addEffect(new Debris(g.dirt as never, [sx, sy, w, h], [px, py, 0], [vx, vy, vz], [0, single(0.2), 0], 0, 1))
    } while (x < 0x20)
  }
}

/* the dig picture (0x439160 / 0x439c50): the background behind the cell (36 x 36 from 2 left of and 4 above the cell,
   cut to the screen) copied into the skin's scratch surface (+0xa0) at its corner, the dig mask made that surface's alpha,
   and the whole surface put on the screen at the cut corner. What the cut leaves of the surface keeps the pixels of its
   last use. */
const masked = document.createElement('canvas')
function holeArt(g: TileGame, screen: CanvasRenderingContext2D, col: number, row: number, mask: { el: HTMLCanvasElement }) {
  let x = col * 32 - 2,
    y = row * 32 - 4,
    w = 0x24,
    h = 0x24
  if (0x280 < x + 0x24) w = 0x280 - x
  if (0x1e0 < y + 0x24) h = 0x1e0 - y
  if (x < 0) {
    w += x
    x = 0
  }
  if (y < 0) {
    h += y
    y = 0
  }
  const s = g.scratch
  s.getContext('2d')!.drawImage(g.skinBg, x, y, w, h, 0, 0, w, h)
  masked.width = s.width
  masked.height = s.height
  const mg = masked.getContext('2d')!
  mg.drawImage(s, 0, 0)
  mg.globalCompositeOperation = 'destination-in'
  mg.drawImage(mask.el, 0, 0)
  mg.globalCompositeOperation = 'source-over'
  screen.drawImage(masked, x, y)
}

/** LandTile: what the diggable and breakable tiles share (slots 8, 22, 23, 25..35) */
export abstract class LandTile extends MapObject {
  private n = 0 // +0x1c
  private t = 0 // +0x20
  protected refilling = false // +0x24
  agent: Occupant | null = null // +0x28
  dog: Occupant | null = null // +0x2c
  protected refill = 0 // +0x30
  dug = false // +0x34
  stage = 0 // +0x38
  constructor(protected game: TileGame) {
    super()
  }
  /** 0x438d00 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.dug = false
    this.agent = null
    this.dog = null
    this.stage = 0
    this.refilling = false
  }
  /** slot 8 (0x435510): solid, or a hole of dirt or water, or broken rock */
  solidish() {
    if (this.solid()) return true
    const t = this.typeId()
    return t === TileType.DugGrass || t === TileType.DugWater || t === TileType.BrokenRock
  }
  /** slot 22 (0x4394f0): blown up; what was in it is let go */
  blast() {
    this.blasted = true
    this.agent = null
    this.dog = null
  }
  /** slot 26 (0x438ea0) */
  protected tile(map: GameMap, g: CanvasRenderingContext2D, art: { el: HTMLCanvasElement; w: number; h: number }) {
    drawTile(this, map, g, this.col, this.row, art as never)
  }
  /** slot 27 (0x439160), for the dig list: the hole being dug (the stage's mask), or filling back in (dig2, dig1, dig0, 2
      ticks each); false once that is done */
  digDraw(g: CanvasRenderingContext2D, dt: number): boolean {
    if (!this.refilling) {
      if (this.stage < 1 || 3 < this.stage) return true
      holeArt(this.game, g, this.col, this.row, this.game.dig[this.stage - 1])
      return true
    }
    this.t = single(dt + this.t)
    if (6 < this.t) return false
    const k = ftol(this.t * 0.5)
    holeArt(this.game, g, this.col, this.row, this.game.dig[2 - k])
    return true
  }
  /** slot 28 (0x439470): filled in, squashing what is in it (unless it was blown up) */
  fill() {
    this.n = 0x23
    if (!this.blasted) {
      if (this.agent || this.dog) this.game.trigger('squished')
      this.agent?.squish()
    }
    this.agent = null
    if (!this.blasted) this.dog?.squish()
    this.dog = null
    this.dug = false
    this.blasted = false
    this.refilling = true
    this.refill = -1
    this.t = 0
    this.n = this.stage * 0xb
    this.stage = 0
  }
  /** slot 29 (0x4354f0) */
  occupied() {
    return !!this.agent || !!this.dog
  }
  /** slot 30 (0x439620): the dig reaches `stage` (1..3), its pieces flying */
  dig(stage: number, rows: number) {
    this.refilling = false
    if (stage !== 0 && this.stage === 0) this.game.addDigging(this)
    if (0 < rows) debris(this.game, this.col, this.row, this.stage, rows)
    this.stage = stage
  }
  /** slot 31 (0x439560) / 32 (0x439580): something fell in (or, null, climbed out) */
  setAgent(a: Occupant | null) {
    this.game.trigger('fell')
    this.agent = a
  }
  setDog(d: Occupant | null) {
    this.game.trigger('fell')
    this.dog = d
  }
  /** slot 33 (0x435560): being dug */
  beingDug() {
    return 0 < this.stage
  }
  /** slot 34 (0x4395f0): dug through: a hole for 200 ticks */
  dugOut() {
    this.game.trigger('dug')
    this.dug = true
    this.refill = 200
    this.stage = 0
  }
  /** slot 35 (0x435580) */
  intact() {
    return !this.blasted && !this.dug
  }
  /** a hole's clock (Grass 0x439400, Water 0x43a580): filled in when it runs out */
  protected holeClock(dt: number) {
    if (this.game.timers) this.refill = single(this.refill - dt)
    if (this.refill < 0) this.fill()
  }
}

export class Grass extends LandTile {
  type = TileType.Grass
  /** 0x439520 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.type = TileType.Grass
  }
  /** 0x439400: dirt; a hole counts down to filling back in */
  draw(map: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.intact()) this.tile(map, g, map.skin.dirt)
    else this.holeClock(dt)
  }
  /** 0x4395a0: solid unless it is a hole (dug or blown) with nothing in it */
  solid() {
    if (this.agent || this.dog) this.game.trigger('squished')
    return this.intact() || !!this.agent || !!this.dog
  }
  /** 0x439900: blown open: a hole for 200 ticks (what was in it stays) */
  blast() {
    this.blasted = true
    this.refill = 200
    this.stage = 0
  }
  /** 0x4355a0 */
  diggable() {
    return this.intact()
  }
  /** 0x439500: 102 blown open, 100 a hole */
  typeId() {
    return this.blasted ? TileType.BlastedGrass : this.dug ? TileType.DugGrass : TileType.Grass
  }
}

export class FakeGrass extends Grass {
  private found = false // +0x3c
  /** 0x435620 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.found = false
    this.type = TileType.FakeGrass
  }
  /** 0x439930: always as dirt */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    drawTile(this, map, g, this.col, this.row, map.skin.dirt)
  }
  /** 0x439960: found out, <discoveredfakegrass> over it */
  drawAgain(map: GameMap, g: CanvasRenderingContext2D) {
    if (this.found) drawFakeTile(this, map, g, this.col, this.row, map.skin.fakeGrass)
  }
  /** 0x439920 */
  solid() {
    return false
  }
  /** 0x435670, 0x435660, 0x435650 */
  touched() {
    this.found = true
  }
  slot12() {
    this.found = true
  }
  stoodOn() {
    this.found = true
  }
  /** 0x435680 */
  diggable() {
    return false
  }
}

export class Rock extends LandTile {
  type = TileType.Rock
  /** 0x439e80 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
  }
  /** 0x439ec0: rock while whole. (It also draws its dig picture while +0x3c is above 0, but nothing sets +0x3c, which the
      allocation leaves as it finds it: taken as 0; the dig list draws the cracks.) */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    if (this.intact()) this.tile(map, g, map.skin.rock)
  }
  /** 0x435700 */
  solid() {
    return this.intact()
  }
  /** 0x435740: by a digger of power n above 0 */
  diggable(n: number) {
    return 0 < n && this.intact()
  }
  /** 0x435720: 103 blown up, 101 broken */
  typeId(): TileType {
    return this.blasted ? TileType.BlastedRock : this.dug ? TileType.BrokenRock : TileType.Rock
  }
}

export class FakeRock extends Rock {
  type = TileType.FakeRock
  private found = false // +0x40
  /** 0x435850 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.found = false
    this.type = TileType.FakeRock
  }
  /** 0x439be0: always as rock */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    drawTile(this, map, g, this.col, this.row, map.skin.rock)
  }
  /** 0x439c10: found out, <discoveredfakerock> over it */
  drawAgain(map: GameMap, g: CanvasRenderingContext2D) {
    if (this.found) drawFakeTile(this, map, g, this.col, this.row, map.skin.fakeRock)
  }
  /** 0x439bd0 */
  solid() {
    return false
  }
  /** 0x4358a0, 0x435890, 0x435880 */
  touched() {
    this.found = true
  }
  slot12() {
    this.found = true
  }
  stoodOn() {
    this.found = true
  }
  /** 0x4358b0 */
  diggable() {
    return false
  }
  /** 0x4358c0 */
  typeId() {
    return TileType.FakeRock
  }
}

export class SuperRock extends LandTile {
  type = TileType.SuperRock
  /** 0x439f10 */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    this.tile(map, g, map.skin.superRock)
  }
  /** 0x4357e0 */
  solid() {
    return true
  }
}

export class Ladder extends LandTile {
  type = TileType.Ladder
  /** 0x439f40 */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    this.tile(map, g, map.skin.ladder)
  }
  /** 0x435930 */
  ladder() {
    return true
  }
}

export class HiddenLadder extends LandTile {
  type = TileType.HiddenLadder
  private shown = false // +0x3c
  /** 0x439f70 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.shown = false
  }
  /** 0x439fb0: once the exit is open, drawn (<escapeladder>) when the cell below is not a hidden ladder yet to show: they
      appear from the bottom up, a cell a frame */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    if (!this.game.exitOpen) return
    const below = map.cell(this.col, this.row + 1)
    if (below && below.typeId() === this.typeId() && !(below as HiddenLadder).shown) return
    this.shown = true
    this.tile(map, g, map.skin.escapeLadder)
  }
  /** 0x4359a0 */
  ladder() {
    return this.game.exitOpen
  }
}

export class MonkeyBars extends LandTile {
  type = TileType.MonkeyBars
  /** 0x43a060 */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    this.tile(map, g, map.skin.bars)
  }
}

export class Water extends LandTile {
  type = TileType.Water
  /** 0x43a540 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.type = TileType.Water
  }
  /** 0x43a580: water; dug, it counts down to filling back in (blown up, its clock is where it was left) */
  draw(map: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.intact()) this.tile(map, g, map.skin.water)
    else this.holeClock(dt)
  }
  /** 0x43a5f0 */
  solid() {
    if (this.agent || this.dog) this.game.trigger('squished')
    return this.intact() || !!this.agent || !!this.dog
  }
  /** 0x43a640: what stands in it, unless something is in it already, is in water */
  stoodOn(a: Stander) {
    if (!this.agent && !this.dog) a.inWater = true
  }
  /** 0x435bb0 */
  friction() {
    return this.occupied() ? single(0.3) : single(0.6)
  }
  /** 0x435bd0 */
  diggable() {
    return !this.dug
  }
  /** 0x435be0: 105 blown up, 104 dug */
  typeId() {
    return this.blasted ? TileType.BlastedWater : this.dug ? TileType.DugWater : TileType.Water
  }
}

export class Icy extends LandTile {
  type = TileType.Icy
  /** 0x43a660 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.type = TileType.Icy
  }
  /** 0x43a6a0 */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    this.tile(map, g, map.skin.ice)
  }
  /** 0x435c60 */
  solid() {
    return true
  }
  /** 0x43a6d0 */
  under(a: Stander) {
    a.onIce = true
  }
  /** 0x435c70 */
  slippery() {
    return true
  }
}

type Bubble = {
  floor: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  ax: number
  ay: number
  az: number
  sx: number
  sy: number
}
export class LavaTile extends LandTile implements Lava {
  type = TileType.Lava
  private bubbles: Bubble[] = [] // +0x40
  private wait = 0 // +0x4c
  constructor(
    game: TileGame & { editing: boolean },
    private clock: { t: number },
  ) {
    super(game)
  }
  /** 0x43a090: into the map's lava (not in the level editor) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.wait = single(randUnit() * 5)
    if (!(this.game as TileGame & { editing: boolean }).editing) map.addLava(this)
  }
  /** 0x435af0 */
  draw() {}
  /** 0x435b00 */
  solidish() {
    return true
  }
  /** 0x43a100: the background behind it, each row of pixels shifted by sin of the clock */
  haze(map: GameMap, g: CanvasRenderingContext2D) {
    const x = this.col << 5
    for (let i = 0; i < 0x20; i++) {
      const sx = ftol(Math.sin((i + this.clock.t) * 0.1) * 8 + x)
      g.drawImage(map.skin.bg, sx, this.row * 32 + i, 0x20, 1, x, this.row * 32 + i, 0x20, 1)
    }
  }
  /** 0x43a1c0: bubbles rise from its bottom 30 pixels and are drawn; a new one every (1..2) * 5 ticks */
  bubbling(map: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const im = map.skin.bubbles
    this.bubbles = this.bubbles.filter(b => {
      b.vx = single(dt * b.ax + b.vx)
      b.vy = single(dt * b.ay + b.vy)
      b.vz = single(dt * b.az + b.vz)
      b.x = single(dt * b.vx + b.x)
      b.y = single(dt * b.vy + b.y)
      b.z = single(dt * b.vz + b.z)
      if (b.y <= b.floor) return false
      g.drawImage(im.el, b.sx, b.sy, 8, 8, ftol(b.x - 4), ftol(b.y - 4), 8, 8)
      return true
    })
    this.wait = single(this.wait - dt)
    if (this.wait < 0) {
      this.wait = single((randUnit() + 1) * 5)
      const y = single((this.row + 1) * 32)
      const x = single(randUnit() * 32 + (this.col << 5))
      const ay = single(randUnit() * single(-0.1))
      const sx = randUnit() <= 0.5 ? 0 : 8
      const sy = 0.5 < randUnit() ? 8 : 0
      this.bubbles.push({ floor: single(y - 30), x, y, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay, az: 0, sx, sy })
    }
  }
  /** 0x43a4d0 */
  art(map: GameMap, g: CanvasRenderingContext2D) {
    g.drawImage(map.skin.lava.el, this.col << 5, this.row << 5)
  }
}
