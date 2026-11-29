/* What Granny and the animals share: a position, velocity and acceleration (+4, +0x10, +0x1c), whether they stand on
   something (+0x29), and the map helpers 0x41c240 .. 0x441d70 that look at the cells around their feet. */
import { ftol, cellOf, single } from './float.ts'
import type { GameMap } from './map.ts'

export abstract class Body {
  x = 0 // +4
  y = 0
  z = 0
  vx = 0 // +0x10
  vy = 0
  vz = 0
  ax = 0 // +0x1c
  ay = 0
  az = 0
  right = false // +0x28: facing right
  onGround = false // +0x29
  /** +0x32: caught in a bomb's blast (Game 0x415190) */
  blasted = false
  protected abstract get map(): GameMap

  protected get col() {
    return cellOf(ftol(this.x))
  }
  /** 0x441cf0: the cell it is in */
  protected here() {
    return this.map.cell(this.col, cellOf(ftol(this.y) - 16))
  }
  /** 0x441d30: the cell at its chest */
  protected chest() {
    return this.map.cell(this.col, cellOf(ftol(this.y) - 0x18))
  }
  /** 0x441d70 */
  protected below() {
    return this.map.cell(this.col, cellOf(ftol(this.y) - 16) + 1)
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
    return this.map.cell(cellOf(ftol(this.x - off)), cellOf(ftol(this.y) - 16))
  }
  protected rightOf(off: number) {
    return this.map.cell(cellOf(ftol(off + this.x)), cellOf(ftol(this.y) - 16))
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
  /** 0x41c240: ground under its feet (x - 10 and x + 10), a ladder counting with `ladders`; while it moves up or down,
      only once it reaches it this frame */
  ground(dt: number, ladders: boolean) {
    const r = cellOf(ftol(this.y - 16)) + 1
    const a = this.map.cell(cellOf(ftol(this.x - 10)), r)
    const b = this.map.cell(cellOf(ftol(this.x + 10)), r)
    if (!a && !b) return false
    if (this.vy !== 0) {
      const gap = single(single(r * 32 - this.y) - single(dt * this.vy))
      if (0 < gap) return false
    }
    if (a && (a.solid() || (ladders && a.ladder()))) return true
    if (b && (b.solid() || (ladders && b.ladder()))) return true
    return false
  }
  /** velocity += acceleration * dt */
  protected accelerate(dt: number) {
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
  }
  /** velocity loses dt * -k of itself, at most all of it */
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
  /** x += v * dt */
  protected move(dt: number) {
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.z = single(dt * this.vz + this.z)
  }
}
