/* The land tiles (tiles.txt 1..7):
     GrassLandTile         vtable 0x4359b8  type 1: dirt, dug into a hole that fills back in (start 0x439520, draw 0x417320,
                                            solid 0x4395a0, type 0x439500, dig 0x439620, dug 0x4395f0, refill 0x439470,
                                            the dig list's draw 0x439160)
     FakeGrassLandTile     vtable 0x4359e0  type 1: as dirt, but never solid (0x439920)
     RockLandTile          vtable 0x435a08  type 2: solid until the jackhammer breaks it (start 0x439e80, draw 0x439ec0,
                                            cracks 0x417820 / 0x439c50, broken 0x439bd0)
     LadderLandTile        vtable 0x435a30  type 3 (draw 0x439f10)
     HiddenLadderLandTile  vtable 0x435a58  type 4: shows and is a ladder once the exit is open (0x439fb0 / 0x4359a0)
     MonkeyBarsLandTile    vtable 0x435a80  type 5 (draw 0x43a060)
     LavaLandTile          vtable 0x435aa8  type 7 (start 0x43a090, passes 0x43a100 / 0x43a1c0 / 0x43a4d0) */
import { drawTile, Debris, MapObject, type Effect, type GameMap, type Lava } from './map.ts'
import { ftol, randUnit, single } from './float.ts'

/** what the tiles need of the game */
export type TileGame = {
  /** Granny's position (DAT_0043fa58 +4..+0xc) */
  granny: { x: number; y: number; z: number } | null
  /** Game+0x37: the holes' clocks run */
  timers: boolean
  /** Game+0xc4: the exit is open */
  exitOpen: boolean
  /** 0x414720: into the list of tiles being dug (+0x54) */
  addDigging(t: Grass): void
  /** 0x413460: into the effects (+0x84) */
  addEffect(e: Effect): void
  /** the tutorial's triggers: 0x425450 (something fell in a hole), 0x425490 (a hole closed on something), 0x425570 (a hole) */
  trigger(which: 'fell' | 'squished' | 'dug'): void
  /** the scratch surface the dig pictures are made in, and the masks */
  skinBg: HTMLCanvasElement
  scratch: HTMLCanvasElement
  dig: { el: HTMLCanvasElement }[]
  /** the skin's dirt (+0x3c) and rock (+0x40), the pieces' pictures */
  dirt: { el: HTMLCanvasElement }
  rock: { el: HTMLCanvasElement }
}
/** an agent or dog in a hole */
export type Occupant = {
  squish(): void
}

/* 0x439620 / 0x417820: pieces of the tile's picture fly off as it is dug or cracked: for each 2-pixel band of the stage, a
   row of 1 or 2 pixel pieces across the cell, thrown away from Granny */
function debris(g: TileGame, im: { el: HTMLCanvasElement }, col: number, row: number, stage: number, rows: number) {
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
      g.addEffect(new Debris(im as never, [sx, sy, w, h], [px, py, 0], [vx, vy, vz], [0, single(0.2), 0]))
    } while (x < 0x20)
  }
}

/* the dig picture (0x439160 / 0x439c50): the background behind the cell, cut by a dig mask, over the tile */
function holeArt(g: TileGame, screen: CanvasRenderingContext2D, col: number, row: number, mask: { el: HTMLCanvasElement }) {
  let x = col * 32 - 2,
    y = row * 32 - 2,
    h = 0x24
  if (0x1e0 < y + 0x24) h = 0x1e0 - y
  if (x < 0) x = 0
  if (y < 0) {
    h += y
    y = 0
  }
  const s = g.scratch,
    sg = s.getContext('2d')!
  sg.globalCompositeOperation = 'copy'
  sg.drawImage(g.skinBg, x, y, 0x24, h, 0, 0, 0x24, h)
  sg.globalCompositeOperation = 'destination-in'
  sg.drawImage(mask.el, 0, 0)
  sg.globalCompositeOperation = 'source-over'
  screen.drawImage(s, x, y)
}

export class Grass extends MapObject {
  type = 1
  dug = false // +0x34
  /** +0xc: blown open (0x439900: by a bomb); a hole too, but one that squashes nothing when it fills */
  blasted = false
  private refill = 0 // +0x30
  stage = 0 // +0x38
  agent: Occupant | null = null // +0x28
  dog: Occupant | null = null // +0x2c
  private refilling = false // +0x24
  private t = 0 // +0x20
  private n = 0 // +0x1c
  constructor(protected game: TileGame) {
    super()
  }
  /** 0x439520 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.dug = false
    this.blasted = false
    this.agent = null
    this.dog = null
    this.stage = 0
    this.refilling = false
  }
  /** 0x439400: dirt; a hole's clock, and when it runs out it fills back in */
  draw(map: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (!this.dug && !this.blasted) {
      drawTile(this, map, g, this.col, this.row, map.skin.dirt)
      return
    }
    if (this.game.timers) this.refill = single(this.refill - dt)
    if (this.refill < 0) this.fill()
  }
  /** 0x439470: filled in, squashing what is in it (a blown hole squashes nothing) */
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
  /** 0x4395a0: solid unless it is a hole (dug or blown) with nothing in it */
  solid() {
    if (this.agent || this.dog) this.game.trigger('squished')
    return (!this.blasted && !this.dug) || !!this.agent || !!this.dog
  }
  /** 0x439500: 102 while blown open, 100 while it is a hole */
  typeId() {
    return this.blasted ? 102 : this.dug ? 100 : 1
  }
  /** 0x439900: blown open: a hole for 200 ticks */
  blast() {
    this.blasted = true
    this.refill = 200
    this.stage = 0
  }
  /** 0x435560: being dug */
  slot9() {
    return 0 < this.stage
  }
  /** 0x439560 / 0x439580: something fell in (or, null, climbed out) */
  setAgent(a: Occupant | null) {
    this.game.trigger('fell')
    this.agent = a
  }
  setDog(d: Occupant | null) {
    this.game.trigger('fell')
    this.dog = d
  }
  /** 0x4395f0: dug through: a hole for 200 ticks */
  dugOut() {
    this.game.trigger('dug')
    this.dug = true
    this.refill = 200
    this.stage = 0
  }
  /** 0x439620: the dig reaches `stage` (1..3), its pieces flying */
  dig(stage: number, rows: number) {
    this.refilling = false
    if (stage !== 0 && this.stage === 0) this.game.addDigging(this)
    if (0 < rows) debris(this.game, this.game.dirt, this.col, this.row, this.stage, rows)
    this.stage = stage
  }
  /** 0x439160, for the dig list: the hole being dug, or the hole filling back in (dig2, dig1, dig0, 2 ticks each); false
      once that is done. A tile that is a hole (type 100) is skipped by the list. */
  digDraw(g: CanvasRenderingContext2D, dt: number): boolean {
    if (!this.refilling) {
      if (this.stage < 1 || 3 < this.stage) return true
      holeArt(this.game, g, this.col, this.row, this.game.dig[this.stage - 1])
      return true
    }
    this.t = single(dt + this.t)
    if (6 < this.t) return false
    const k = ftol(this.t * 0.5)
    const mask = this.game.dig[2 - k]
    if (mask) holeArt(this.game, g, this.col, this.row, mask)
    return true
  }
}

export class FakeGrass extends Grass {
  /** 0x439920 */
  solid() {
    return false
  }
}

export class Rock extends MapObject {
  type = 2
  broken = false // +0x1c
  cracks = 0 // +0x18
  constructor(private game: TileGame) {
    super()
  }
  /** 0x439e80 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.cracks = 0
    this.broken = false
  }
  /** 0x439ec0: rock, with its cracks over it */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    if (this.broken) return
    drawTile(this, map, g, this.col, this.row, map.skin.rock)
    if (0 < this.cracks && this.cracks < 4) holeArt(this.game, g, this.col, this.row, this.game.dig[this.cracks - 1])
  }
  /** 0x4356c0 */
  solid() {
    return !this.broken
  }
  /** 0x435720: 101 once broken */
  typeId() {
    return this.broken ? 0x65 : this.type
  }
  /** 0x417820: cracked to `stage`, its pieces flying */
  crack(stage: number, rows: number) {
    this.cracks = stage
    if (0 < rows) debris(this.game, this.game.rock, this.col, this.row, stage, rows)
  }
  /** 0x439bd0 */
  breakUp() {
    this.broken = true
  }
}

export class Ladder extends MapObject {
  type = 3
  /** 0x439f10 */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    drawTile(this, map, g, this.col, this.row, map.skin.ladder)
  }
  ladder() {
    return true
  }
}

export class HiddenLadder extends MapObject {
  type = 4
  private shown = false // +0x18
  constructor(private game: TileGame) {
    super()
  }
  /** 0x439f70 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.shown = false
  }
  /** 0x439fb0: once the exit is open, drawn when the cell below is not a hidden ladder yet to show: they appear from the
      bottom up, a cell a frame */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    if (!this.game.exitOpen) return
    const below = map.cell(this.col, this.row + 1)
    if (below && below.typeId() === this.typeId() && !(below as HiddenLadder).shown) return
    this.shown = true
    drawTile(this, map, g, this.col, this.row, map.skin.ladder)
  }
  /** 0x4359a0 */
  ladder() {
    return this.game.exitOpen
  }
}

export class MonkeyBars extends MapObject {
  type = 5
  /** 0x43a060 */
  draw(map: GameMap, g: CanvasRenderingContext2D) {
    drawTile(this, map, g, this.col, this.row, map.skin.bars)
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
export class LavaTile extends MapObject implements Lava {
  type = 7
  private wait = 0 // +0x28
  private bubbles: Bubble[] = [] // +0x1c
  constructor(private clock: { t: number }) {
    super()
  }
  /** 0x43a090 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.wait = single(randUnit() * 5)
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
