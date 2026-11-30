/* The map (Game+0x94; vtable 0x435b10, ctor 0x414970, load 0x414b20, start 0x414ae0, update 0x415230): 20 x 14 cells, each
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
import { TileType } from './codes.ts'

export const COLS = 20
export const ROWS = 14

export abstract class MapObject {
  node: XNode | null = null // +8: its /tiles/<n> node
  type: TileType = TileType.None // +0xc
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
  typeId(): TileType {
    return this.type
  }
  /** slot 9 */
  slot9() {
    return false
  }
  /** 0x403150: the point an actor made here stands on: the cell's middle, its bottom row of pixels */
  spawnPoint(): [number, number, number] {
    return [single(this.col * 32 + 16), single((this.row + 1) * 32 - 1), 0]
  }
}

export class GameMap {
  name: string // +0xc
  /** +0x14: column-major, cell (c, r) at r + c * 14 */
  grid: (MapObject | null)[] = new Array(COLS * ROWS).fill(null)
  lava: MapObject[] = [] // +0x474
  loaded = false // +0x480
  grannySpawn: MapObject | null = null // +0x484
  respawns: MapObject[] = [] // +0x488
  constructor(
    name: string,
    readonly skin: LevelSkin, // +0x494
  ) {
    this.name = name
  }
  /** 0x4153d0: null left, right or above the map; below it, the bottom row */
  cell(c: number, r: number): MapObject | null {
    if (c < 0 || 19 < c || r < 0) return null
    return this.grid[Math.min(r, 13) + c * ROWS]
  }
  /** 0x414ae0: every cell's start, a row at a time */
  async start() {
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const o = this.grid[r + c * ROWS]
        if (o) await o.start(this, c, r)
      }
  }
  /** 0x415430: a random agent respawn point */
  randomRespawn() {
    return this.respawns[ftol(randUnit() * this.respawns.length)] ?? null
  }
  /** 0x415230: the lava's three passes, then every other cell's draw, a row at a time */
  update(g: CanvasRenderingContext2D, dt: number, clock: { t: number }) {
    clock.t = single(clock.t + dt) // DAT_0043fa74
    if (!this.loaded) return
    for (const l of this.lava) (l as Lava).haze(this, g)
    for (const l of this.lava) (l as Lava).bubbling(this, g, dt)
    for (const l of this.lava) (l as Lava).art(this, g)
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const o = this.grid[r + c * ROWS]
        if (o && o.typeId() !== TileType.Lava) o.draw(this, g, dt)
      }
  }
}

/** what lava needs of its class (tiles.ts) */
export type Lava = MapObject & {
  haze(map: GameMap, g: CanvasRenderingContext2D): void
  bubbling(map: GameMap, g: CanvasRenderingContext2D, dt: number): void
  art(map: GameMap, g: CanvasRenderingContext2D): void
}

/* 0x416db0 / 0x416ca0: a tile picture is 4 x 4 cells of 32 x 32, cell n picked by which of a 2 x 2 block of cells hold the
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
/** a flying piece of a picture (vtable 0x435438, set 0x407200, update 0x407270): it moves until off the screen */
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
