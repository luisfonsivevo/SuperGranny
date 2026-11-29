/* LRND: the land's tiles (LandRenderSystem 0x4727a0; its chunk's init 0x471ec0; the drawing 0x470ed0).
   A tile is a chunk with a visual (a code of the skin's Tiles: its image is a 4 x 4 atlas of 32-pixel cells) at the
   cell of its position (x / 32, y / 32; past 24 or 16 it is in column or row 0). Each update the cells' lists are made
   again (0x472bd0). A tile is drawn as four 32-pixel quarters about its centre, each the quarter of a 2 x 2 block of
   cells (marching squares): the atlas cell is the block's mask, 8 its top left cell holding a tile of the same visual,
   4 its top right, 2 its bottom left, 1 its bottom right (0x470930, 0x4709b0). Its top left quarter is always drawn;
   each other one only when the tile to its right, below, or below right (whose top left quarter that block also is)
   is not of the same visual. The layers go by zOrder, from the lowest (whole numbers from it) to the highest; within one,
   the rows from the bottom up, each from the left. In a level the land is drawn every frame (+0x14a0), first of the
   level's drawing. */
import { Chunk, System } from '../engine/objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { PositionChunk } from '../engine/systems.ts'
import { quad, type Tex } from '../engine/gfx.ts'

export class LandRenderChunk extends Chunk {
  visual = '' // +0x20
  dig = '' // +0x24: DIG1, DIG2, DIG3 (a hole being dug)
  shown = true // +0x28
  z = 0 // +0x2c
  pos!: PositionChunk // +0x34
  override init(l: SList) {
    for (let i = 1; i < l.length; i++) {
      const e = l[i]
      if (!Array.isArray(e) || typeof e[0] !== 'string') continue
      const c = new Cur(e)
      if (e[0] === 'visualName') this.visual = c.str().slice(0, 4)
      else if (e[0] === 'zOrder') this.z = c.num()
    }
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
  /** 0x43c370 */
  code() {
    return this.shown ? this.visual : ''
  }
  /** 0x46f7e0 / 0x46f7c0 */
  show() {
    if (!this.shown) (this.sys as LandRenderSystem).dirty = true
    this.shown = true
  }
  hide() {
    if (this.shown) (this.sys as LandRenderSystem).dirty = true
    this.shown = false
  }
}

/** a skin's tile images, by visual code */
export type TileSet = { tiles: Map<string, Tex | null> }

export class LandRenderSystem extends System {
  cells: LandRenderChunk[][] = Array.from({ length: 425 }, () => [])
  dirty = true // +0x1498
  everyFrame = false // +0x14a0
  skin: TileSet | null = null // +0x1494
  constructor() {
    super('LRND', ['POSI'])
  }
  make() {
    this.dirty = true
    return new LandRenderChunk()
  }
  override add(c: Chunk) {
    super.add(c)
    this.dirty = true
  }
  /** 0x472bd0 */
  override preDraw() {
    for (const l of this.cells) l.length = 0
    for (const c of this.chunks as LandRenderChunk[]) {
      let x = Math.trunc(c.pos.x / 32),
        y = Math.trunc(c.pos.y / 32)
      if (x > 24) x = 0
      if (y > 16) y = 0
      this.cells[x * 17 + y]?.push(c)
    }
  }
  /** 0x4714f0 */
  override draw() {
    if (this.everyFrame) this.render()
  }
  /** 0x4708a0: a tile of `c`'s visual at (x, y) */
  private same(c: LandRenderChunk, x: number, y: number) {
    if (x > 24 || y > 16 || x < 0 || y < 0) return false
    const v = c.code()
    return this.cells[x * 17 + y].some(o => o.code() === v)
  }
  /** 0x470930 */
  private mask(c: LandRenderChunk, x: number, y: number) {
    let m = 0
    if (this.same(c, x, y)) m = 8
    if (this.same(c, x + 1, y)) m |= 4
    if (this.same(c, x, y + 1)) m |= 2
    if (this.same(c, x + 1, y + 1)) m |= 1
    return m
  }
  private quarter(t: Tex | null, m: number, x: number, y: number) {
    if (!t) return
    const cw = t.w / 4,
      ch = t.h / 4
    quad(t, (m % 4) * cw, Math.trunc(m / 4) * ch, cw, ch, x, y, 0, 0, 32 / cw, 0, 1, 0xffffff, 'normal')
  }
  /** 0x4709b0 */
  private tile(c: LandRenderChunk, x: number, y: number) {
    const px = c.pos.x,
      py = c.pos.y
    const t = this.skin?.tiles.get(c.code()) ?? null
    this.quarter(t, this.mask(c, x - 1, y - 1), px - 32, py - 32)
    if (!this.same(c, x + 1, y)) this.quarter(t, this.mask(c, x, y - 1), px, py - 32)
    if (!this.same(c, x, y + 1)) this.quarter(t, this.mask(c, x - 1, y), px - 32, py)
    if (!this.same(c, x + 1, y + 1)) this.quarter(t, this.mask(c, x, y), px, py)
  }
  /** 0x470ed0 */
  render() {
    let lo = 1000,
      hi = -1000
    for (const l of this.cells)
      for (const c of l) {
        if (c.z < lo) lo = c.z
        if (hi < c.z) hi = c.z
      }
    for (let z = Math.trunc(lo); z <= hi; z++) {
      for (let y = 16; y >= 0; y--)
        for (let x = 0; x < 25; x++) for (const c of this.cells[x * 17 + y]) if (Math.abs(c.z - z) <= 0.1) this.tile(c, x, y)
    }
    this.dirty = false
  }
}
