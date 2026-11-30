import { single } from './float.ts'
import { Side } from './codes.ts'

export type Rect = { x: number; y: number; w: number; h: number }
export type Vec = { x: number; y: number; z: number }

/** 0x405880 (thiscall a, arg b). From the x87 flag tests: x passes when a.x <= b.x <= a.right, or b.x <= a.x <= b.right
   (both inclusive, so touching edges overlap); y likewise. */
export function rectOverlap(a: Rect, b: Rect): boolean {
  let xok: boolean
  if (!(b.x < a.x) && b.x <= single(a.w + a.x)) xok = true
  else xok = !(a.x < b.x) && a.x <= single(b.w + b.x)
  if (!xok) return false
  if (!(b.y < a.y) && b.y <= single(a.h + a.y)) return true
  return !(a.y < b.y) && a.y <= single(b.h + b.y)
}

/** 0x405990 getCommonCenter(out, a, b): midpoint of the two middle x edges and the two middle y edges. */
export function commonCenter(a: Rect, b: Rect): Vec {
  const xs = [a.x, b.x, single(a.w + a.x), single(b.w + b.x)]
  const ys = [a.y, b.y, single(a.h + a.y), single(b.h + b.y)]
  const mid = (v: number[]) => {
    let lo = v[1] < v[0] ? 1 : 0,
      hi = v[0] < v[1] ? 1 : 0
    if (v[2] < v[lo]) lo = 2
    if (v[hi] < v[2]) hi = 2
    if (v[3] < v[lo]) lo = 3
    if (v[hi] < v[3]) hi = 3
    let p = -1,
      q = -1
    for (let i = 0; i < 4; i++)
      if (i !== lo && i !== hi) {
        if (p !== -1) {
          q = i
          break
        }
        p = i
      }
    return single((v[q] + v[p]) * 0.5)
  }
  return { x: mid(xs), y: mid(ys), z: 0 }
}

/** 0x405b90 contactSide(rect, point, vel, dt) */
export function contactSide(r: Rect, c: Vec, vel: Vec, dt: number): Side {
  let side = Side.Bottom
  let d = Math.abs(single(r.h + r.y) - c.y)
  if (Math.abs(c.y - r.y) < d) {
    side = Side.Top
    d = Math.abs(c.y - r.y)
  }
  if (Math.abs(vel.y) * dt + 3.0 <= d) {
    const dr = Math.abs(single(r.w + r.x) - c.x)
    if (dr < d) {
      side = Side.Right
      d = dr
    }
    if (Math.abs(c.x - r.x) < d) side = Side.Left
  }
  return side
}
