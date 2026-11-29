/* What Granny and the animals share (the actor base, 0x442770): friction (+4), how much the ground lets one steer (+8),
   position, velocity and acceleration (+0xc, +0x18, +0x24), facing right (+0x30), standing on something (+0x31), caught in
   a bomb's blast (+0x32), in water (+0x34), and the cell helpers 0x4418f0 .. 0x441e10 and the ground test 0x441460.
   (+0x44 .. +0xd63 is a table per cell that nothing here reads.) */
import { ftol, cellOf, single } from './float.ts'
import type { GameMap, MapObject } from './map.ts'

type V3 = [number, number, number]

export abstract class Body {
  friction = single(0.3) // +4
  control = 1 // +8
  x = 0 // +0xc
  y = 0
  z = 0
  vx = 0 // +0x18
  vy = 0
  vz = 0
  ax = 0 // +0x24
  ay = 0
  az = 0
  right = false // +0x30
  onGround = false // +0x31
  /** +0x32: caught in a bomb's blast (Game 0x415190) */
  blasted = false
  /** +0x34: in water (a water tile's slot 13) */
  inWater = false
  /** Granny's +0xdee: on ice (an icy tile's slot 11) */
  onIce = false
  protected abstract get map(): GameMap

  get pos(): V3 {
    return [this.x, this.y, this.z]
  }
  protected get col() {
    return cellOf(ftol(this.x))
  }
  private cellAt(x: number, yOff: number, dr = 0) {
    return this.map.cell(cellOf(x), cellOf(ftol(this.y) - yOff) + dr)
  }
  /** 0x441cf0: the cell it is in */
  here() {
    return this.cellAt(ftol(this.x), 0x10)
  }
  /** 0x441d30: the cell at its chest */
  protected chest() {
    return this.cellAt(ftol(this.x), 0x18)
  }
  /** 0x441d70 */
  below() {
    return this.cellAt(ftol(this.x), 0x10, 1)
  }
  /** 0x441b60 / 0x441b10 */
  protected belowLeft() {
    return this.map.cell(this.col - 1, cellOf(ftol(this.y) - 16) + 1)
  }
  protected belowRight() {
    return this.map.cell(this.col + 1, cellOf(ftol(this.y) - 16) + 1)
  }
  /** 0x441ac0 / 0x441a70 */
  protected aboveLeft() {
    return this.map.cell(this.col - 1, cellOf(ftol(this.y) - 16) - 1)
  }
  protected aboveRight() {
    return this.map.cell(this.col + 1, cellOf(ftol(this.y) - 16) - 1)
  }
  /** 0x441c00 / 0x441bb0: the cell `off` to its left / right */
  protected leftOf(off: number) {
    return this.cellAt(ftol(this.x - off), 0x10)
  }
  protected rightOf(off: number) {
    return this.cellAt(ftol(off + this.x), 0x10)
  }
  /** 0x441dc0 / 0x441e10: the cell below, `off` to its left / right */
  protected belowLeftOf(off: number) {
    return this.cellAt(ftol(this.x - off), 0x10, 1)
  }
  protected belowRightOf(off: number) {
    return this.cellAt(ftol(off + this.x), 0x10, 1)
  }
  /** 0x441950: a ladder below */
  protected ladderBelow() {
    return !!this.below()?.ladder()
  }
  /** 0x4419b0: x kept within `m` of the middle of its column */
  protected centre(m: number) {
    const mid = single(this.col * 32 + 16)
    if (single(m + mid) < this.x) this.x = single(m + mid)
    if (this.x < single(mid - m)) this.x = single(mid - m)
  }
  /** the middle of its column */
  protected get mid() {
    return this.col * 32 + 16
  }
  /** 0x4418f0: lava where it will be this frame */
  protected lavaAhead(dt: number) {
    const c = this.map.cell(ftol(this.x * 0.03125), cellOf(ftol(dt * this.vy + this.y)))
    return !!c && c.typeId() === 7
  }
  /** 0x441460: ground under its feet. On a moving platform's cell (the one it is in, or else the one below it), going up
      and down: within 7 of the platform's top; across: the cells below x - 10 or x + 10 solid for the feet, once it reaches
      their row this frame. Otherwise those two cells, not a platform's, solid for the feet or (with `ladders`) a ladder,
      once it reaches their row this frame (or stands one pixel above it). None of those and nothing where it is: no. */
  ground(dt: number, ladders: boolean) {
    const here = this.here()
    const r = cellOf(ftol(this.y - 16)) + 1
    const a = this.map.cell(cellOf(ftol(this.x - 10)), r)
    const b = this.map.cell(cellOf(ftol(this.x + 10)), r)
    const c = this.map.cell(cellOf(ftol(this.x)), r)
    if (!a && !b && !here) return false
    const gap = single(r * 32 - this.y)
    const pa: V3 = [single(this.x - 10), this.y, this.z],
      pb: V3 = [single(this.x + 10), this.y, this.z]
    const reaches = () => gap === 1 || single(gap - dt * this.vy) <= 0
    const p = this.pos
    let plat: MapObject | null = null
    if (here && here.platform() && here.solid(p, true)) plat = here
    else if (c && c.platform() && c.solid(p, true)) plat = c
    const base = (plat as unknown as { base: { across: boolean } | null } | null)?.base
    if (plat && base) {
      if (!base.across) {
        if (Math.abs(plat.top() - this.y) < 7) return true
      } else if (reaches() && ((a && a.solid(pa, true)) || (b && b.solid(pb, true)))) return true
    }
    if (!reaches()) return false
    if (a && !a.platform() && (a.solid(pa, true) || (ladders && a.ladder()))) return true
    if (b && !b.platform() && (b.solid(pb, true) || (ladders && b.ladder()))) return true
    return false
  }
  /* (the SG1 forms the animals still use) */
  protected accelerate(dt: number) {
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
  }
  protected damp(dt: number, k = -0.3) {
    let f = single(dt * single(k))
    if (f < -1) f = -1
    this.vx = single(f * this.vx + this.vx)
    this.vy = single(f * this.vy + this.vy)
    this.vz = single(f * this.vz + this.vz)
  }
  protected zeroA() {
    this.ax = this.ay = this.az = 0
  }
  protected zeroV() {
    this.vx = this.vy = this.vz = 0
  }
  protected get speed() {
    return Math.sqrt(this.vz * this.vz + this.vy * this.vy + this.vx * this.vx)
  }
  protected move(dt: number) {
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.z = single(dt * this.vz + this.z)
  }
}
