/* The map (Game+0x510, 0x518 bytes; draw 0x436790, start 0x436170, cell 0x4369e0): 20 x 14 cells, each empty or one map
   object made from /tiles/<n> by its class (tiles.txt), stored a column after another.
   Map objects have these slots (the base's in brackets):
     0 init(node)                    9 a ladder [false]                  19 its velocity [0, 0, 0]
     1 dtor                         10 Granny on it [nothing]            20 its friction [0.3]
     2 start(map, col, row)         11..13 per class [nothing]           21 [false]
     3 the editor's draw            14..17 its left, right, top and      22 blown up by a bomb [+0xc set]
     4 [false]                             bottom edges                  23 diggable [false]
     5 draw(map, screen, dt)        18 [false]                           24 its type [+0x10]
     6 the second draw [nothing]
     7 solid [false]
     8 solid, or a hole or broken rock
   and the land tiles' and some others' own from 25 on. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { ftol, single } from './float.ts'
import type { LevelSkin } from './skin.ts'
import { TileType } from './codes.ts'

export const COLS = 20
export const ROWS = 14

type V3 = [number, number, number]
/** what slots 11 and 13 tell an actor standing there: on ice (Granny+0xdee), in water (+0x34) */
export type Stander = { onIce: boolean; inWater: boolean }

export abstract class MapObject {
  node: XNode | null = null // its /tiles/<n> node
  blasted = false // +0xc: blown up by a bomb (slot 22)
  type: TileType = TileType.None // +0x10
  col = 0 // +0x14
  row = 0 // +0x18
  /** slot 0: made from its node */
  async init(_node: XNode): Promise<boolean> {
    return true
  }
  /** slot 2 (0x4427d0): the map starts (or restarts); spawns make their actors here (in turn: the map waits for each) */
  start(_map: GameMap, col: number, row: number): void | Promise<void> {
    this.col = col
    this.row = row
    this.blasted = false
  }
  /** slot 5 */
  draw(_map: GameMap, _g: CanvasRenderingContext2D, _dt: number) {}
  /** slot 6: the second draw, for the fake tiles (0x436790's second pass) */
  drawAgain(_map: GameMap, _g: CanvasRenderingContext2D, _dt: number) {}
  /** slot 7: solid at p (`feet`: asked for what is under one's feet; only the platforms look at either) */
  solid(_p?: V3 | null, _feet?: boolean) {
    return false
  }
  /** slot 8 (0x4343b0) */
  solidish() {
    return this.solid()
  }
  /** slot 9 */
  ladder() {
    return false
  }
  /** slot 10: Granny is on it */
  touched(_granny?: unknown) {}
  /** slots 11 and 13 (what stands on it is told; 12 is never called): ice, water, the crumbling and fake tiles */
  under(_a: Stander) {}
  slot12() {}
  stoodOn(_a: Stander) {}
  /** slots 14..17 (0x434420..0x434450): its edges */
  left() {
    return this.col << 5
  }
  right() {
    return (this.col + 1) * 0x20
  }
  top() {
    return this.row << 5
  }
  bottom() {
    return (this.row + 1) * 0x20
  }
  /** slot 18 (0x434460): a moving platform's cell */
  platform() {
    return false
  }
  /** slot 19 (0x434470) */
  velocity(): V3 {
    return [0, 0, 0]
  }
  /** slot 20 (0x434490): the friction of what stands on it */
  friction() {
    return single(0.3)
  }
  /** slot 21 (0x4344a0): ice */
  slippery() {
    return false
  }
  /** slot 22 (0x4344b0) */
  blast() {
    this.blasted = true
  }
  /** slot 23 (0x4344c0): dug by a digger of power n */
  diggable(_n: number) {
    return false
  }
  /** slot 24 */
  typeId(): TileType {
    return this.type
  }
  /** 0x403db0: the point an actor made here stands on: the cell's middle, its bottom row of pixels */
  spawnPoint(): [number, number, number] {
    return [single(this.col * 32 + 16), single((this.row + 1) * 32 - 1), 0]
  }
}

/** what the map's start asks of the objects that keep their state over a restart (0x436170) */
export type Kept = MapObject & {
  /** BonusFlower: grown (+0x2c not 0 or 4); VineBase: grown (+0x24); LockedDoor: open (+0x20) */
  done?(): boolean
  /** put back as it was (BonusFlower 0x443b80, VineBase 0x4447f0, LockedDoor 0x443800) */
  redo?(): void
  /** Exit: growing or open (slot 27); SuperBonusFlower: slot 26 / slot 27 */
  isOpen?(): boolean
  isOpen2?(): boolean
  /** Exit: opens (slot 26); SuperBonusFlower: shown again (0x445370) / its "+0x28 = 2" state (see objects.ts) */
  open?(): void
  reshow?(a: boolean): void
  /** CatSpawn in a tutorial map: +0x20 = 1 */
  tutorialSpawn?(): void
}

export class GameMap {
  name: string // +0x10
  /** +0x18: column-major, cell (c, r) at r + c * 14 */
  grid: (MapObject | null)[] = new Array(COLS * ROWS).fill(null)
  bonus = false // +0xc
  tutorial = false // +0xd
  music = 0 // +0x514: which of /game/music
  lava: MapObject[] = [] // +0x4a0
  loaded = false // +0x4ac
  grannySpawn: MapObject | null = null // +0x4b0
  respawns: MapObject[] = [] // +0x4b4
  superRespawns: MapObject[] = [] // +0x4c0
  flowers: MapObject[] = [] // +0x4d8
  /** +0x4e4: the bonus flowers grown */
  flowersGrown = 0
  cats: MapObject[] = [] // +0x4e8
  /** +0x4f4: the cats saved (kept over a restart) */
  catsSaved = 0
  /** +0x4f8: the bonus level's hearts (pirates) */
  pirates: MapObject[] = []
  hearts = 0 // +0x504: the bonus hearts collected
  /** +0x4cc */
  hRespawns: MapObject[] = []
  /** +0x478: the teleport targets, by landing (0x436da0) */
  targets: (MapObject | null)[] = new Array<MapObject | null>(10).fill(null)
  constructor(
    name: string,
    readonly skin: LevelSkin, // +0x508
  ) {
    this.name = name
  }
  get flowersFound() {
    return this.flowersGrown
  }
  get flowersTotal() {
    return this.flowers.length
  }
  /** 0x4369e0: null left, right or above the map; below it, the bottom row */
  cell(c: number, r: number): MapObject | null {
    if (c < 0 || 19 < c || r < 0) return null
    return this.grid[Math.min(r, 13) + c * ROWS]
  }
  /** 0x436170: the lists emptied and every cell started, a row at a time (the powerups behind a locked door or a vine
      or an agent trap last); on a restart (Granny died, or the level was restarted) what was done stays done: the
      flowers grown, the vines grown, the locked doors opened, the super bonus flower; the cats saved before stay saved,
      and the exit opens when every cat is saved (or there are none) */
  async start(restart: boolean, game: { exitOpen: boolean; editing: boolean }) {
    this.hearts = 0
    this.flowersGrown = 0
    if (restart && !this.tutorial) for (const f of this.flowers) if ((f as Kept).done?.()) this.flowersGrown++
    this.flowers = []
    this.cats = []
    this.pirates = []
    this.respawns = []
    this.superRespawns = []
    this.hRespawns = []
    this.lava = []
    let afterTrap = false,
      afterDoor = false,
      exit: Kept | null = null,
      exitWasOpen = false
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const o = this.grid[r + c * ROWS] as Kept | null
        if (!o) continue
        const t = o.typeId()
        const grown = t === TileType.BonusFlower && !!o.done?.()
        if (t === TileType.AgentTrap) afterTrap = true
        const vineGrown = t === TileType.VineBase && !!o.done?.()
        if (t === TileType.VineBase && (!vineGrown || !restart)) afterTrap = true
        const doorOpen = t === TileType.LockedDoor && !!o.done?.()
        if (t === TileType.LockedDoor && (!doorOpen || !restart)) afterDoor = true
        if (t === TileType.Exit) {
          exit = o
          exitWasOpen = !!o.isOpen?.()
        }
        const sbA = t === TileType.SuperBonusFlower && !!o.isOpen?.(),
          sbB = t === TileType.SuperBonusFlower && !!o.isOpen2?.()
        if (this.tutorial && t === TileType.CatSpawn) o.tutorialSpawn?.()
        if (o.type !== TileType.WateringCanSpawn && o.type !== TileType.KeySpawn) await o.start(this, c, r)
        if (restart) {
          if (grown || vineGrown || doorOpen) o.redo?.()
          if (sbA) o.reshow?.(true)
          else if (sbB) o.reshow?.(false)
        }
      }
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const o = this.grid[r + c * ROWS]
        if (!o) continue
        if (
          o.typeId() === TileType.PlatformBase ||
          (o.type === TileType.KeySpawn && afterDoor) ||
          (o.type === TileType.WateringCanSpawn && afterTrap)
        )
          await o.start(this, c, r)
      }
    if (!this.tutorial && !game.editing) {
      const n = this.cats.length
      const same = n === this.catsSaved
      if (exit && (n === 0 || (restart && same && exitWasOpen))) exit.open?.()
      if (n === 0 || same) game.exitOpen = true // 0x4146a0
    } else {
      this.flowersGrown = 0
      this.catsSaved = 0
    }
  }
  /** 0x436d20: into the lava's list (its start) */
  addLava(o: MapObject) {
    this.lava.push(o)
  }
  /** 0x436790: the lava's three passes, then every other cell's draw, a row at a time (the exit and the moving
      platforms' bases after the rest; the fake tiles draw again then, their slot 6) */
  update(g: CanvasRenderingContext2D, dt: number, clock: { t: number }) {
    clock.t = single(clock.t + dt) // DAT_004a96b8
    if (!this.loaded) return
    for (const l of this.lava) (l as Lava).haze(this, g)
    for (const l of this.lava) (l as Lava).bubbling(this, g, dt)
    for (const l of this.lava) (l as Lava).art(this, g)
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const o = this.grid[r + c * ROWS]
        if (!o) continue
        const t = o.typeId()
        if (t !== TileType.Lava && t !== TileType.PlatformBase && t !== TileType.Exit) o.draw(this, g, dt)
      }
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const o = this.grid[r + c * ROWS]
        if (!o) continue
        if (o.type === TileType.FakeGrass || o.type === TileType.FakeRock) o.drawAgain(this, g, dt)
        else if (o.typeId() === TileType.Exit || o.typeId() === TileType.PlatformBase) o.draw(this, g, dt)
      }
  }
}

/** what lava needs of its class (tiles.ts) */
export type Lava = MapObject & {
  haze(map: GameMap, g: CanvasRenderingContext2D): void
  bubbling(map: GameMap, g: CanvasRenderingContext2D, dt: number): void
  art(map: GameMap, g: CanvasRenderingContext2D): void
}

/* 0x438ea0 / 0x438d90: a tile picture is 4 x 4 cells of 32 x 32, cell n picked by which of a 2 x 2 block of cells hold the
   same type (8 top left, 4 top right, 2 bottom left, 1 bottom right); a tile draws the 4 blocks its corners are in, each
   centred on a corner, but leaves the right, bottom and bottom-right ones to that neighbour when it is the same type */
function corner(t: MapObject, map: GameMap, c: number, r: number) {
  const same = (o: MapObject | null) => !!o && o.typeId() === t.typeId()
  return (
    (same(map.cell(c, r)) ? 8 : 0) |
    (same(map.cell(c + 1, r)) ? 4 : 0) |
    (same(map.cell(c, r + 1)) ? 2 : 0) |
    (same(map.cell(c + 1, r + 1)) ? 1 : 0)
  )
}
export function drawTile(t: MapObject, map: GameMap, g: CanvasRenderingContext2D, c: number, r: number, art: Img) {
  const put = (n: number, x: number, y: number) => g.drawImage(art.el, (n % 4) << 5, (n >> 2) << 5, 32, 32, x, y, 32, 32)
  const x = c * 32,
    y = r * 32
  put(corner(t, map, c - 1, r - 1), x - 16, y - 16)
  const right = map.cell(c + 1, r)
  if (!right || right === t || right.typeId() !== t.typeId()) put(corner(t, map, c, r - 1), x + 16, y - 16)
  const below = map.cell(c, r + 1)
  if (!below || below === t || below.typeId() !== t.typeId()) put(corner(t, map, c - 1, r), x - 16, y + 16)
  const diag = map.cell(c + 1, r + 1)
  if (!diag || diag === t || diag.typeId() !== t.typeId()) put(corner(t, map, c, r), x + 16, y + 16)
}

/** 0x4399a0 / 0x439c50 (the fake tiles' slot 26): the 4 blocks drawn always, each picked by the 2 x 2 block's cells in the
    tile's own column only (8 and 2 dropped from the left blocks, 4 and 1 from the right ones) */
export function drawFakeTile(t: MapObject, map: GameMap, g: CanvasRenderingContext2D, c: number, r: number, art: Img) {
  const put = (n: number, x: number, y: number) => g.drawImage(art.el, (n % 4) << 5, (n >> 2) << 5, 32, 32, x, y, 32, 32)
  const x = c * 32,
    y = r * 32
  put(corner(t, map, c - 1, r - 1) & 0xf5, x - 16, y - 16)
  put(corner(t, map, c, r - 1) & 0xfa, x + 16, y - 16)
  put(corner(t, map, c - 1, r) & 0xf5, x - 16, y + 16)
  put(corner(t, map, c, r) & 0xfa, x + 16, y + 16)
}

/* ---- effects the tiles make ---- */
/** an effect in one of the game's lists: false when it is done */
export type Effect = {
  update(g: CanvasRenderingContext2D, dt: number): boolean
}
/** 0x4111b0 / 0x411210 set, 0x4112a0 update (vtable 0x48769c): a piece of a picture (the dug dirt; the bomb's chunks, the
    dirt or rock through fx/blow_alpha) that falls; it turns (+0x38) but is always drawn upright and whole */
export class Debris implements Effect {
  private angle = 0 // +0x38
  constructor(
    private im: Img, // +0xc (with the alphamap +0x10 put on it)
    private src: [number, number, number, number], // +4
    protected p: [number, number, number], // +0x14
    private v: [number, number, number], // +0x20
    private a: [number, number, number], // +0x2c
    private spin = 0, // +0x3c
    private damp = 1, // +0x40
  ) {}
  update(g: CanvasRenderingContext2D, dt: number) {
    const { p, v, a } = this
    if (this.damp !== 1) {
      const k = Math.pow(this.damp, dt)
      for (let i = 0; i < 3; i++) v[i] = single(k * v[i])
    }
    for (let i = 0; i < 3; i++) v[i] = single(dt * a[i] + v[i])
    for (let i = 0; i < 3; i++) p[i] = single(dt * v[i] + p[i])
    this.angle = single(dt * this.spin + this.angle)
    const [sx, sy, w, h] = this.src
    g.drawImage(this.im.el, sx, sy, w, h, ftol(p[0]), ftol(p[1]), w, h)
    return -w < p[0] && -h < p[1] && p[0] < w + 640 && p[1] < h + 480
  }
}
