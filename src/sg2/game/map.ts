/* The map (Game+0x94; vtable 0x435b10, ctor 0x435e00, load 0x414b20, start 0x414ae0, update 0x436790): 20 x 14 cells, each
   empty or one map object made from /tiles/<n> by its class (tiles.txt), stored a column after another.
   Map objects (the factory sets each class's type, +0xc) have these slots:
     0 init(node)            4 draw(map, screen, dt)       8 type (+0xc unless the class says otherwise)
     1 dtor                  5 solid                       9 (per class)
     2 start(map, col, row)  6 a ladder                    10.. lava's three passes
     3 (always false)        7 touched by Granny                                                              */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { ftol, randUnit, single } from './float.ts'
import type { LevelSkin } from './skin.ts'

export const COLS = 20
export const ROWS = 14

export abstract class MapObject {
  node: XNode | null = null // +8: its /tiles/<n> node
  type = 0 // +0xc
  col = 0 // +0x10
  row = 0 // +0x14
  /** slot 0: made from its node (the factory has set +8) */
  async init(_node: XNode): Promise<boolean> {
    return true
  }
  /** slot 2: the map starts (or restarts); spawns make their actors here (in turn: the map waits for each) */
  start(_map: GameMap, col: number, row: number): void | Promise<void> {
    this.col = col
    this.row = row
  }
  /** slot 4 */
  draw(_map: GameMap, _g: CanvasRenderingContext2D, _dt: number) {}
  /** slot 5 */
  solid() {
    return false
  }
  /** slot 6 */
  ladder() {
    return false
  }
  /** slot 7: Granny is on it */
  touched() {}
  /** slot 8 */
  typeId() {
    return this.type
  }
  /** slot 9 */
  slot9() {
    return false
  }
  /** slot 6: the fake tiles' second draw (0x436790's second pass) */
  drawAgain(_map: GameMap, _g: CanvasRenderingContext2D, _dt: number) {}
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
  hearts = 0 // +0x504: the bonus hearts collected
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
    this.respawns = []
    this.superRespawns = []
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
        const grown = t === 0x12 && !!o.done?.()
        if (t === 0x14) afterTrap = true
        const vineGrown = t === 0x13 && !!o.done?.()
        if (t === 0x13 && (!vineGrown || !restart)) afterTrap = true
        const doorOpen = t === 0x11 && !!o.done?.()
        if (t === 0x11 && (!doorOpen || !restart)) afterDoor = true
        if (t === 0xf) {
          exit = o
          exitWasOpen = !!o.isOpen?.()
        }
        const sbA = t === 0x15 && !!o.isOpen?.(),
          sbB = t === 0x15 && !!o.isOpen2?.()
        if (this.tutorial && t === 9) o.tutorialSpawn?.()
        if (o.type !== 0x16 && o.type !== 0x1a) await o.start(this, c, r)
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
        if (o.typeId() === 0x1f || (o.type === 0x1a && afterDoor) || (o.type === 0x16 && afterTrap)) await o.start(this, c, r)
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
  /** a random agent respawn point (TODO: SG2's) */
  randomRespawn() {
    return this.respawns[ftol(randUnit() * this.respawns.length)] ?? null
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
        if (t !== 7 && t !== 0x1f && t !== 0xf) o.draw(this, g, dt)
      }
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const o = this.grid[r + c * ROWS]
        if (!o) continue
        if (o.type === 6 || o.type === 0x3b) o.drawAgain(this, g, dt)
        else if (o.typeId() === 0xf || o.typeId() === 0x1f) o.draw(this, g, dt)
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

/* ---- effects the tiles make ---- */
/** an effect in one of the game's lists: false when it is done */
export type Effect = {
  update(g: CanvasRenderingContext2D, dt: number): boolean
}
/** a flying piece of a picture (vtable 0x435438, set 0x411210, update 0x4112a0): it moves until off the screen */
export class Debris implements Effect {
  constructor(
    private im: Img, // +0xc
    private src: [number, number, number, number], // +4
    private p: [number, number, number], // +0x10
    private v: [number, number, number], // +0x1c
    private a: [number, number, number], // +0x28
  ) {}
  update(g: CanvasRenderingContext2D, dt: number) {
    const { p, v, a } = this
    for (let i = 0; i < 3; i++) v[i] = single(dt * a[i] + v[i])
    for (let i = 0; i < 3; i++) p[i] = single(dt * v[i] + p[i])
    const [sx, sy, w, h] = this.src
    g.drawImage(this.im.el, sx, sy, w, h, ftol(p[0]), ftol(p[1]), w, h)
    return -w < p[0] && -h < p[1] && p[0] < w + 640 && p[1] < h + 480
  }
}
