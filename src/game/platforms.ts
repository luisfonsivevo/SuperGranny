/* Moving platforms, ported from prog.exe:
     MovingPlatform      vtable 0x4cd28c  (tiles 30, 63, 64) a cell of a platform's track; it collides with its base's rect.
                         63 ends a track at the top/left, 64 at the bottom/right.
     MovingPlatformBase  vtable 0x4cd374  (tiles 32, 33, 67, 70-79, 92-101) the platform itself, also a cell of its track:
                         a moving platform (kind 0x1f), an elevator Granny rides with Up/Down (0x43), or a counterbalance (0x46).
   Counterbalances pair through 0x448410. */
import { f, ftol } from './f32'
import { AnimSet } from './anim'
import type { Rect, Vec } from './geom'
import { MapObject, type GameMap, type GameObject, type Rec } from './world'
import type { Grandma } from './actors'

export class MovingPlatform extends MapObject {
  base: MovingPlatformBase | null = null   // +0x60
  t58 = 0          // +0x58
  touched = false  // +0x5c (Granny stood on it this frame)
  /** 0x457df0 ctor: reports touches, solid, late; type 0x1e */
  constructor() { super(); this.f31 = true; this.f2d = true; this.f28 = true; this.f2c = false; this.type = 0x1e }
  /** slot 0 0x457e20: the tile's tag picks the end markers */
  init() { this.type = this.tile === 63 ? 0x3f : this.tile === 64 ? 0x40 : 0x1e }
  /** slot 34 0x44da00 */
  place(map: GameMap, c: number, r: number) { super.place(map, c, r); this.t58 = f(30); this.touched = false }
  /** slot 13 0x44dcc0 */
  getRect(): Rect { return this.base ? this.base.ownRect() : { x: 0, y: 0, w: 0, h: 0 } }
  /** slot 16 0x44dab0 */
  getVel(): Vec { return this.base ? { x: this.base.vel.x, y: this.base.vel.y, z: this.base.vel.z } : { x: 0, y: 0, z: 0 } }
  /** slot 52 0x457e90 */
  typeId() { return 0x1e }
  /** slots 37/38 0x457e70 / 0x44da80: never solid or a floor for route planning */
  solidQ() { return false }
  floorQ() { return false }
  /** slot 14 0x459610: blocks from the sides, carries what lands on top (sets it 4 px into the platform and hands it the
      platform's velocity) */
  onContact(rec: Rec) {
    const o = rec.other
    const R = this.getRect()
    if (!this.f2d || !o.f2c) return
    this.contacts.push(rec)
    switch (rec.side) {
      case 1: {
        if (!(0 < o.getVel().x)) return
        o.setRight(R.x)
        break
      }
      case 2: {
        if (!(o.getVel().x < 0)) return
        o.setLeft(f(R.w + R.x))
        break
      }
      case 3:
        o.setBottom(f(R.y + 4.0))
        if (o.f29) o.setExt(this.getVel())
        return
      default: return
    }
    const v = o.getVel()
    o.addVel({ x: f(-v.x), y: 0, z: v.z })
  }
  /** slot 29 0x44dd20: Granny on an elevator presses Up or Down (a counterbalance shows its tip and only counts the time) */
  touchedByGranny(go: GameObject) {
    const b = this.base
    if (!b) return
    const gr = go as Grandma
    if (b.kind === 0x46) {
      // 0x44dd20: only while she stands within (w / 2 - 1) of its middle
      this.game.showTipOnce('/tips/tips/counterbalance')
      const R = this.getRect(), G = gr.getRect()
      if (Math.abs(f(G.x + G.w * 0.5) - f(R.x + R.w * 0.5)) < f(R.w * 0.5 - 1.0)) b.touched = true
      return
    }
    if (b.kind !== 0x43) return
    this.game.showTipOnce('/tips/tips/elevator')
    const moving = () => b.anim.cur?.name === 'moving'
    if (gr.inD && !gr.inU) {
      b.mult = f(1)
      if (!moving()) { b.anim.play('moving'); b.sound = gr.pressD; b.target = f(-1); b.touched = true; return }
    } else if (!gr.inD && gr.inU) {
      b.mult = f(-1)
      if (!moving()) {
        b.anim.play('moving')
        if (gr.pressU) { b.sound = true; b.target = f(-1); b.touched = true; return }
        b.sound = false
      }
    }
    b.target = f(-1)
    b.touched = true
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean { super.update(g, dt); return true }
  /** 0x44dae0 / 0x44dbd0: join this cell (and the cells after it along the track) to the base, widening the base's range */
  link(map: GameMap, base: MovingPlatformBase, back: boolean, horizontal: boolean) {
    if (this.base && this.base !== base) return
    this.base = base
    if (horizontal) { if (back) base.xMin = this.col << 5; else base.xMax = this.col << 5 }
    else { if (back) base.yMin = this.row * 32 - 16; else base.yMax = this.row * 32 - 16 }
    const prev = horizontal ? map.cell(this.col - 1, this.row) : map.cell(this.col, this.row - 1)
    const next = horizontal ? map.cell(this.col + 1, this.row) : map.cell(this.col, this.row + 1)
    if (!back) {
      if (next && this.type !== 0x40 && next.typeId() === 0x1e) (next as MovingPlatform).link(map, base, false, horizontal)
    } else if (prev && this.type !== 0x3f && prev.typeId() === 0x1e) (prev as MovingPlatform).link(map, base, true, horizontal)
    this.place(map, this.col, this.row)
  }
}

export class MovingPlatformBase extends MovingPlatform {
  kind = 0x1f            // +0x64
  pos = { x: 0, y: 0, z: 0 }   // +0x78
  xMin = 0; xMax = 0     // +0x84, +0x88
  yMax = 0; yMin = 0     // +0x8c (lowest), +0x90 (highest)
  dir = { x: 0, y: 0, z: 0 }   // +0x94
  speed = f(1.5)         // +0xa0
  mult = f(1)            // +0xa8
  saved = 0              // +0xac
  vel = { x: 0, y: 0, z: 0 }   // +0xb0
  horizontal = true      // +0xbc
  pause = 0              // +0xc0
  pauseLen = f(15)       // +0xc4
  anim!: AnimSet         // +0xc8
  sound = false          // +0xcc
  target = f(-1)         // +0x74
  group = 0; color = 0   // +0x68 group_number, +0x6c color (counterbalances)
  /** 0x457ed0 ctor: solid, reports touches, late; it is its own base */
  constructor() { super(); this.base = this; this.type = 0x1f }
  /** slot 0 0x44eaa0 */
  init() {
    const t = this.game.data.types[this.tile]
    const a = t?.attrs ?? {}
    if (a.elevator !== undefined) { if (parseInt(a.elevator, 10)) { this.kind = 0x43; this.horizontal = false } }
    else if (a.counter_balance !== undefined && parseInt(a.counter_balance, 10)) { this.kind = 0x46; this.horizontal = false }
    if (this.kind === 0x1f) this.horizontal = parseInt(a.horizontal ?? '0', 10) !== 0
    this.group = parseInt(a.group_number ?? '0', 10) || 0
    this.color = parseInt(a.color ?? '0', 10) || 0
    const s = this.game.data.sets[t?.set ?? '']
    this.anim = new AnimSet(s.anims, s.art.map(k => this.game.img(k)), false, s.sound)
    this.anim.play('idle')
    this.type = this.kind === 0x1f ? (this.horizontal ? 0x20 : 0x21) : this.tile
  }
  ownRect(): Rect {
    return { x: this.pos.x, y: f(f(f(this.pos.y + 16.0) - 4.0) + 32.0), w: 32, h: this.kind === 0x43 ? 15 : 19 }
  }
  /** slot 13 0x44ecd0 */
  getRect(): Rect { return this.ownRect() }
  /** slot 52 0x457fa0 */
  typeId() { return 0x1f }
  /** slot 34 0x44dfc0: start at the cell, then join the track cells on both sides */
  place(map: GameMap, c: number, r: number) {
    MapObject.prototype.place.call(this, map, c, r)
    this.t58 = f(30)
    this.xMin = this.xMax = c << 5
    this.yMax = this.yMin = r * 32 - 16
    this.touched = false
    this.pos = { x: f(c * 32), y: f(r * 32 - 16), z: 0 }
    this.dir = this.horizontal ? { x: this.speed, y: 0, z: 0 } : { x: 0, y: this.speed, z: 0 }
    const L = map.cell(c - 1, r), Rt = map.cell(c + 1, r), U = map.cell(c, r - 1), D = map.cell(c, r + 1)
    if (this.horizontal) {
      if (L && (L.type === 0x1e || L.type === 0x3f)) (L as MovingPlatform).link(map, this, true, true)
      if (Rt && (Rt.typeId() === 0x1e || Rt.type === 0x40)) (Rt as MovingPlatform).link(map, this, false, true)
    } else {
      if (U && (U.typeId() === 0x1e || U.typeId() === 0x3f)) (U as MovingPlatform).link(map, this, true, false)
      if (D && (D.typeId() === 0x1e || D.typeId() === 0x40)) (D as MovingPlatform).link(map, this, false, false)
    }
    this.mult = this.kind === 0x1f ? f(1) : 0
    this.sound = false
    this.target = f(-1)
  }
  /** 0x448410: every other counterbalance of the group: red (0x46 + group) and blue (0x5c + group) get -v / +v from a red
      one, +v / -v from a blue one */
  private pairUp(v: number) {
    for (const o of this.map!.objects) {
      if (o === this || !(o instanceof MovingPlatformBase)) continue
      const red = o.type - 0x46 === this.group, blue = o.type - 0x5c === this.group
      if (red && this.color === 0) o.mult = f(-v)
      else if (blue && this.color === 0) o.mult = f(v)
      else if (red && this.color === 1) o.mult = f(v)
      else if (blue && this.color === 1) o.mult = f(-v)
    }
  }
  /** stop at a cell: remember the multiplier, wait, show "idle" */
  private stopV(y: number) {
    this.pos.y = y
    this.saved = this.mult
    this.mult = 0
    this.pause = this.pauseLen
    this.anim.play('idle')
    this.target = f(-1)
    this.sound = false
  }
  /** slot 2 0x44e1a0 */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    MapObject.prototype.update.call(this, g, dt)
    const ox = this.pos.x, oy = this.pos.y
    if (!this.touched) {
      if (this.kind === 0x43) {
        this.t58 = f(this.t58 - dt)
        if (this.t58 < 0) {
          // nobody on it for 30 ticks: back to its home cell
          const home = f(this.row * 32.0 - 16.0)
          this.target = home
          if (this.pos.y <= home) {
            if (home <= this.pos.y) { this.mult = 0; this.target = f(-1) }
            else { this.mult = f(1); if (this.anim.cur?.name !== 'moving') this.anim.play('moving') }
          } else { this.mult = f(-1); if (this.anim.cur?.name !== 'moving') this.anim.play('moving') }
        }
      } else if (this.kind === 0x46) {
        // untouched for 30 ticks: it goes down and its group (0x448410) answers: the same colour down, the other up
        const t0 = this.t58
        this.t58 = f(this.t58 - dt)
        if (this.t58 < 0) {
          if (0 < t0 && f(this.row * 32 - 16) === this.pos.y) this.game.sfxFrom(this.anim.sound ?? 'counter_balance', 'moving_sound')
          this.t58 = f(30)
          this.mult = f(1)
          this.pairUp(-1)
        }
      } else this.t58 = f(30)
    } else this.t58 = f(30)
    const k = f(dt * this.mult)
    this.pos.x = f(this.pos.x + f(k * this.dir.x))
    this.pos.y = f(f(this.dir.y * k) + this.pos.y)
    this.pos.z = f(f(k * this.dir.z) + this.pos.z)
    if (this.kind === 0x1f) {
      if (this.mult === 0) this.pause = f(this.pause - dt)
      if (this.mult === 0 && this.pause < 0) this.mult = f(-this.saved)
    }
    if (this.horizontal) {
      if (this.xMax < this.pos.x) { this.pos.x = this.xMax; this.saved = this.mult; this.mult = 0; this.pause = this.pauseLen }
      if (this.pos.x < this.xMin) { this.pos.x = this.xMin; this.saved = this.mult; this.mult = 0; this.pause = this.pauseLen }
    } else {
      if (this.kind === 0x43) {
        // the cell boundary at or below the platform: (1 - ftol(-y/32))*32 - 16; a set target replaces it as the stop line
        const cellY = () => f((1 - ftol(this.pos.y * -0.03125)) * 32.0 - 16.0)
        let s = cellY()
        let T = 0 <= this.target ? this.target : s
        // going up and just passed the line
        if (!(T < this.pos.y) && oy > T && this.mult < 0) {
          this.pos.y = s; this.mult = 0; this.f31 = true; this.anim.play('idle'); this.target = f(-1); this.sound = false
        }
        s = cellY()
        T = 0 <= this.target ? this.target : s
        // going down and just passed the line
        if (T <= this.pos.y && oy < T && 0 < this.mult) {
          this.pos.y = s; this.mult = 0; this.f31 = true; this.anim.play('idle'); this.target = f(-1); this.sound = false
        }
      }
      if (this.yMax < this.pos.y) this.stopV(this.yMax)
      if (this.pos.y < this.yMin) this.stopV(this.yMin)
    }
    if (0 < dt) { this.vel = { x: f((this.pos.x - ox) / dt), y: f((this.pos.y - oy) / dt), z: 0 } }
    else this.vel = { x: 0, y: 0, z: 0 }
    if (this.kind === 0x43 && this.sound) this.game.sfxFrom(this.anim.sound ?? 'elevator', 'moving_sound')
    this.sound = false
    this.touched = false
    this.draw(g, dt)
    return true
  }
  /** slot 54 0x44e880 */
  draw(g: CanvasRenderingContext2D, dt: number) {
    this.anim.advance(dt, true)
    if (this.kind === 0x43) this.anim.draw(g, ftol(this.pos.x) + 16, ftol(this.pos.y) + 0x40)
    else if (this.kind === 0x46) this.anim.draw(g, ftol(this.pos.x) + 16, ftol(this.pos.y) + 0x4d)
    else if (this.kind === 0x1f) {
      // the skin's moving_platform image at (x, y + 32), then the animation
      g.drawImage(this.game.img('skin_moving_platform').el, ftol(this.pos.x), ftol(this.pos.y) + 0x20)
      this.anim.draw(g, ftol(this.pos.x) + 16, ftol(this.pos.y) + 0x44)
    }
  }
}
