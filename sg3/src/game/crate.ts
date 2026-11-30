/* The crate (tile 65), ported from prog.exe:
     CrateSpawn  vtable CrateSpawn  slot 0 0x443d50, slot 2 0x443d60 (nothing), slot 34 0x459190 (makes the crate from <crate>)
     Crate       vtable Crate       a MovingGameObject: slot 0 0x46c200, slot 2 0x46e010, slots 9-12 0x4581c0/0x4581b0/0x4581e0/
                                    0x4581d0, slot 13 0x458180, slot 14 0x46f5a0, slot 25 0x458210, slot 27 0x46c470, slot 29 0x46c380
   Granny pushes it (at her speed times <slow_down>, 1.5 times that on slippery ground); it falls straight down, moves at most one
   column boundary per frame (snapping to it), settles on the column when it stops within 2.5 px, comes back to its spawn point
   when it falls off the map, and lands on whatever is below it (slot 30: an agent under it is crushed). The spring block throws it
   (+0xdd8: thrown, the spring's gravity and air friction then apply). */
import { single, ftol, cellOf } from './float.ts'
import { AnimSet } from './anim.ts'
import type { Rect } from './geom.ts'
import { MapObject, type GameObject, type GameMap, type Rec } from './world.ts'
import { MovingObject, type Character } from './actors.ts'
import { playTable } from '../audio.ts'
import { rand } from './float.ts'
import { Side } from './codes.ts'

export class CrateSpawn extends MapObject {
  crate: Crate | null = null
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    const k = new Crate(this)
    k.game = this.game
    k.setMap(map)
    k.init()
    this.crate = k
    this.game.addObject(k)
  }
}

/** the spring block's <gravity> and <air_friction> (DAT_004ed1f8 / DAT_004ed1f4, set by SpringBlock's init 0x44f160; these are
    their values before any spring is read) */
function springPhysics(game: import('./game.ts').Game) {
  const v = game.data.types[68]?.vals ?? {}
  return { gravity: single(parseFloat(v.gravity ?? '1')), airFriction: single(parseFloat(v.air_friction ?? '0.05')) }
}

export class Crate extends MovingObject {
  anim!: AnimSet // +0xde0
  slow = 0 // +0xdd4 <slow_down>
  grounded = false // +0xde4
  thrown = false // +0xdd8 (set by the spring block)
  touched = false // +0xdd1 Granny touched it this frame
  fresh = false // +0xdd2 ... and not the frame before
  stop = false // +0xdd0 pushed against the way it moves: stops dead
  constructor(readonly spawn: MapObject) {
    super()
  } // +0xddc
  init() {
    const t = this.game.data.types[this.spawn.tile]
    const s = this.game.data.sets[t?.extra?.['crate/animator'] ?? 'crate']
    this.anim = new AnimSet(
      s.anims,
      s.art.map(k => this.game.img(k)),
      false,
      s.sound,
    )
    this.anim.play('idle')
    this.slow = single(parseFloat(t?.attrs?.['crate/slow_down'] ?? '0'))
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.grounded = this.hasSolidContact(Side.Bottom)
    this.isSolid = true
    this.collidesWithSolids = true
    this.ridesPlatforms = true
    this.reportsTouches = true
    this.thrown = false
    this.fresh = false
    this.touched = false
  }
  getRect(): Rect {
    return { x: single(this.x - 15.0), y: single(this.y - 32.0), w: 30, h: 32 }
  }
  setRight(v: number) {
    this.x = single(v - 15.0)
  }
  setLeft(v: number) {
    this.x = single(v + 15.0)
  }
  setTop(v: number) {
    this.y = single(this.getRect().h + v)
  }
  setBottom(v: number) {
    this.y = v
  }
  /** slot 32 0x46a0f0 */
  hasSolidContact(side: Side) {
    return this.contacts.some(c => c.other.isSolid && c.side === side)
  }
  ladderBelowQ() {
    return this.contacts.some(c => c.other.isLadder && c.other.lastDt * 4.0 > c.otherB)
  }
  onLadderQ() {
    for (const c of this.contacts) {
      if (!c.other.isLadder) continue
      if (!(c.other.lastDt * 4.0 <= c.otherB)) continue
      const t = c.other.getRect(),
        s = c.self.getRect()
      if (single(Math.abs(single(t.w * 0.5 + t.x - (s.w * 0.5 + s.x)))) < 16) return true
    }
    return false
  }
  /** slot 33 0x46ae10 (as for characters) */
  groundSpeed() {
    let best = 100000,
      other = 0,
      found = false
    for (const c of this.contacts) {
      if (!c.other.isSolid && !(c.other.isLadder && c.side === Side.Bottom)) continue
      found = true
      if (c.side === Side.Bottom) {
        const g = c.other.groundFactor()
        if (g < best) best = g
      } else other = c.other.groundFactor()
    }
    if (!found) return 0
    return best <= other ? other : best
  }
  toSpawn() {
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
  } // 0x46c340
  /** slot 25 0x458210 */
  touch(o: GameObject) {
    ;(o as unknown as { touchedByCrate?: (c: GameObject) => void }).touchedByCrate?.(this)
  }
  /** slot 29 0x46c380: "granny_push" (and the crate tip) the first frame she touches it, if she is level with it */
  touchedByGranny(gr: GameObject) {
    this.touched = true
    if (this.fresh && Math.abs(gr.y - this.y) < 16) {
      if (this.anim.sound) playTable(this.anim.sound, 'granny_push', rand)
      this.game.showTipOnce('/tips/tips/crate')
    }
    this.fresh = false
  }
  /** slot 27 0x46c470: a cat following Granny with the crate between them stops following */
  touchedByCat(o: GameObject) {
    const gr = this.game.granny
    const cat = o as unknown as Character & { target: GameObject | null; follow(t: Character | null, force: boolean): boolean }
    if (!gr || cat.target !== gr) return
    const level = Math.abs(this.y - cat.y) < 5
    if ((this.x < gr.x && cat.x < this.x && level) || (gr.x < this.x && this.x < cat.x && level)) {
      gr.follower = null
      cat.follow(null, false)
    }
  }

  /** slot 2 0x46e010 */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.collidesWithSolids = true
    this.isSolid = true
    if (!this.touched) this.fresh = true
    this.touched = false
    this.mgoUpdate(dt)
    this.grounded = this.hasSolidContact(Side.Bottom)
    const below = this.ladderBelowQ(),
      onLadder = this.onLadderQ()
    this.grounded = this.grounded || (below && !this.thrown)
    const gs = this.groundSpeed()
    const sp = springPhysics(this.game)
    let ay = 0
    if (this.grounded) {
      this.vy = 0
      this.thrown = false
    } else if (this.thrown && onLadder) this.vx = 0
    if (!this.grounded) {
      if (!this.thrown) {
        this.vx = 0
        ay = 2.0
      } else ay = sp.gravity
    } else if (this.thrown) ay = sp.gravity
    // v += a * dt, with no acceleration across (a.x = a.z = 0)
    this.vx = single(this.vx + 0)
    this.vy = single(ay * dt + this.vy)
    this.vz = single(this.vz + 0)
    // damping (none while it stands on slippery ground)
    if (0.3 <= gs || !this.grounded) {
      if (!this.thrown) {
        let k = dt * -0.3
        if (k < -1) k = -1
        this.vy = single(k * this.vy + this.vy)
        this.vx = single(k * this.vx + this.vx)
      } else {
        let k = -sp.airFriction * dt
        if (k < -1) k = -1
        this.vy = single(k * this.vy + this.vy)
      }
    }
    let tx = single(this.vx + this.ext.x)
    const ty = single(this.vy + this.ext.y),
      tz = single(this.vz + this.ext.z)
    this.lastExt = { x: this.ext.x, y: this.ext.y, z: this.ext.z }
    this.ext = { x: 0, y: 0, z: 0 }
    if (this.stop) {
      tx = 0
      this.vx = 0
    }
    this.stop = false
    const colBefore = ftol((this.x - 15.0) * 0.03125)
    this.x = single(tx * dt + this.x)
    this.y = single(ty * dt + this.y)
    this.z = single(this.z + tz * dt)
    const colAfter = ftol((this.x - 15.0) * 0.03125)
    if (colAfter !== colBefore) {
      // across a column boundary: onto it (moving right: its left edge on the new column; left: 1 px short of the old one)
      const m = colAfter > colBefore ? colAfter : colBefore
      const p = single(m * 32.0 + 15.0)
      this.x = colAfter < colBefore ? single(p - 1.0) : p
      this.grounded = false
      this.ext = { x: 0, y: 0, z: 0 }
    }
    if (500 < this.y) this.toSpawn()
    const R = this.getRect()
    if (R.x < 0) this.setLeft(0)
    if (640 < R.w + R.x) this.setRight(640)
    if (single(this.vx + this.ext.x) === 0) {
      const c = cellOf(ftol(this.x - 15.0))
      const d = Math.abs(single(c * 32.0 - this.x + 15.0))
      if (d < 2.5) this.x = single(c * 32.0 + 16.0)
    }
    this.anim.advance(dt, true)
    this.anim.draw(g, ftol(this.x), ftol(this.y))
    return true
  }

  /** slot 14 0x46f5a0 */
  onContact(rec: Rec) {
    const o = rec.other
    const R = this.getRect()
    const fct = this.groundSpeed() < 0.3 ? single(this.slow * 1.5) : this.slow
    if (this.isSolid && (o.collidesWithSolids || o.isSolid)) {
      const O = o.getRect()
      if (o.isSolid && R.h + R.y - 4 < O.h + O.y && O.y < R.y + 4 && R.w + R.x - 4 < O.w + O.x && O.x < R.x + 4) {
        // inside something solid: back to the spawn point
        this.toSpawn()
        this.contacts = []
        this.collidesWithSolids = false
        this.isSolid = false
        return
      }
      if (O.h + O.y < R.h + R.y + 4 && R.y - 4 < O.y && O.w + O.x < R.w + R.x + 4 && R.x - 4 < O.x) {
        // something inside the crate: out to the side it is on (if there is room), else on top
        const L = { x: single(R.x - O.w - 3.0), y: O.y, w: O.w, h: single(O.h - 2.0) }
        const G = { x: single(R.w + R.x + 3.0), y: O.y, w: O.w, h: single(O.h - 2.0) }
        const k = (o as unknown as { kind?: () => number }).kind?.()
        if (k === 1) {
          // a cat not at its own spawn point is lost (falls off the map)
          const cat = o as unknown as Character & { spawn: MapObject; fallT: number }
          if (!overlap(cat.spawn.getRect(), R)) {
            cat.y = single(600)
            cat.fallT = 0
            cat.contacts = []
            return
          }
        }
        const col = this.map!.col
        if (o.x < R.x + 16 && col.isFree(L)) {
          o.setRight(R.x)
          o.contacts = []
          return
        }
        if (R.x + 16 <= o.x && col.isFree(G)) {
          o.setLeft(single(R.w + R.x))
          o.contacts = []
          return
        }
        o.setBottom(R.y)
        o.contacts = []
        return
      }
      this.contacts.push(rec)
      const m = o as unknown as MovingObject
      switch (rec.side) {
        case Side.Left:
          if (!o.pushesCrates) {
            if (4 < rec.b) o.setRight(this.getRect().x)
          } else if (m.lastExt.x + o.getVel().x < 0) {
            this.stop = true
            this.vx = 0
          } else {
            o.setRight(R.x)
            if (this.vx < 0) this.vx = 0
            else {
              const v = single(fct * o.getVel().x)
              if (Math.abs(this.vx) < Math.abs(v) && this.grounded) this.vx = v
            }
          }
          break
        case Side.Right:
          if (!o.pushesCrates) {
            if (4 < rec.b) {
              const Q = this.getRect()
              o.setLeft(single(Q.w + Q.x))
            }
          } else if (0 < m.lastExt.x + o.getVel().x) {
            this.stop = true
            this.vx = 0
          } else {
            o.setLeft(single(R.w + R.x))
            if (0 < this.vx) this.vx = 0
            else {
              const v = single(o.getVel().x * fct)
              if (Math.abs(this.vx) < Math.abs(v) && this.grounded) this.vx = v
            }
          }
          break
        case Side.Top:
          if (this.grounded && 1 < rec.a && rec.a < 29) o.setBottom(R.y)
          break
        case Side.Bottom:
          if (0 < this.vy) (o as unknown as { crushed?: () => void }).crushed?.()
          break
      }
    }
    if (this.collidesWithSolids && o.isSolid) this.contacts.push(rec)
    if (o.isLadder) this.contacts.push(rec)
    if (o.reportsTouches) this.touch(o)
  }
}

/** 0x405880: the second rect's top-left corner region overlaps the first (as the game tests it) */
function overlap(a: Rect, b: Rect) {
  let xs = false
  if (a.x <= b.x && b.x < a.w + a.x) xs = true
  else if (!(a.x < b.x) && a.x < b.w + b.x) xs = true
  if (!xs) return false
  if (a.y <= b.y && b.y < a.h + a.y) return true
  return b.y <= a.y && a.y < b.h + b.y
}
