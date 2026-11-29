/* The cats (vtable 0x487630, ctor 0x405220, dtor 0x4052f0, init 0x4053c0, update 0x4057a0; actor kind 1 0x4073b0).
   Their states (+0xd9c):
     0 waiting at its spawn to be found   4 walking after her     7 on a ladder           10 going out of the cat door
     2 warping back in to its spawn       5 falling               9 warping out (the bog)
     3 standing by Granny                 6 landing
   (1 and 8 are handled but never entered.) A found cat follows a little behind Granny. While only one is left to find
   it cries every 400 ticks. Through the cat door it is saved; the last cat saved opens the exit. */
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import type { Img } from '../archive.ts'
import { Animator } from './anim.ts'
import { Body } from './body.ts'
import { ftol, cellOf, randUnit, single } from './float.ts'
import type { Effect, GameMap, MapObject } from './map.ts'
import type { Granny } from './granny.ts'
import { Sparkle } from './effects.ts'

type V3 = [number, number, number]

/** DAT_004a1140: cats in being; DAT_004a113c: cats still to be found (back at their spawns) */
export const cats = { alive: 0, lost: 0 }

export type CatGame = {
  map: GameMap
  granny: Granny | null
  fx: { white: Img; yellow: Img }
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3): void
  addSparkle(e: Effect): void
  /** 0x425340: a cat was found */
  catFound(): void
  /** 0x4253c0: a cat went out of the cat door; with `last`, the last one (then 0x4146b0 opens the exit, 0x425400) */
  catSaved(last: boolean): void
}

/** the cat door's slot 26 (0x443320): a cat goes through it */
type CatDoorCell = MapObject & { enter(): void }
/** the cat spawn's +0x20, cleared once its cat is saved, and +0x1c its cat */
type CatSpawnCell = MapObject & { occupied: boolean; cat: unknown }

const dist = (vx: number, vy: number, vz: number) => Math.sqrt(vz * vz + vy * vy + vx * vx)

export class Cat extends Body {
  rightAnim!: Animator // +0xd64 (its art_right, drawn facing left)
  leftAnim!: Animator // +0xd68 (its art_left, drawn facing right; with the sounds)
  private cryT = 0 // +0xd6c
  private off: V3 = [0, 0, 0] // +0xd70: where it stands from Granny
  private walkA = 0 // +0xd7c
  private climbA = 0 // +0xd80
  private retargetT = 0 // +0xd84
  private unknownD94 = 0 // +0xd94 (0 to 5000, not read)
  private spawn!: CatSpawnCell // +0xd98
  state = 0 // +0xd9c
  private near = false // +0xda0: it was on her level
  private bubbleT = 0 // +0xda4
  private gone = false
  constructor(private game: CatGame) {
    super()
    cats.alive++
  }
  protected get map() {
    return this.game.map
  }
  /** 0x4052f0: one fewer; a cat still waiting to be found takes the count of those with it */
  dispose() {
    if (this.gone) return
    this.gone = true
    cats.alive--
    if (this.state === 0 || this.state === 1) cats.lost = 0
  }

  /** 0x4053c0 */
  static async make(game: CatGame, n: XNode, spawn: MapObject) {
    const c = new Cat(game)
    const an = child(n, 'animator')!
    c.leftAnim = await Animator.make(child(an, 'art_left')!, child(an, 'animations')!, child(n, 'sfx'), true)
    c.rightAnim = await Animator.make(child(an, 'art_right')!, child(an, 'animations')!, null, false)
    c.spawn = spawn as CatSpawnCell
    ;[c.x, c.y, c.z] = spawn.spawnPoint()
    c.unknownD94 = single(randUnit() * 5000)
    c.off = [single(single(randUnit() * 32) - 16), 0, 0]
    c.retargetT = 0
    cats.lost++
    c.state = 0
    c.setAnim('idle', 0)
    // a random way into its idle
    let a = c.leftAnim
    a.advance(single(randUnit() * a.length), true)
    a = c.rightAnim
    a.advance(single(randUnit() * a.length), true)
    c.walkA = single(randUnit() + 1)
    c.cryT = 0
    c.climbA = single(randUnit() + 0.5)
    c.right = 0.5 < randUnit()
    c.near = false
    return c
  }
  /** 0x4073b0 */
  kind() {
    return 1
  }
  private get cur() {
    return this.right ? this.leftAnim : this.rightAnim
  }
  /** 0x4056f0 */
  setAnim(name: string, mode: 0 | 1 | 2) {
    this.leftAnim.play(name, mode)
    this.rightAnim.play(name, mode)
    return this.cur
  }
  private toSpawn() {
    this.state = 2
    this.setAnim('spawn_in', 1)
    this.vx = this.vy = this.vz = 0
    ;[this.x, this.y, this.z] = this.spawn.spawnPoint()
  }
  /** velocity += acceleration * dt */
  private accel(dt: number) {
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
  }
  /** friction: of what is below (`c`), or 0.3; at most all of the velocity */
  private slow(dt: number, c: MapObject | null) {
    let f = c ? -single(c.friction() * dt) : single(dt * single(-0.3))
    if (f < -1) f = -1
    this.vx = single(f * this.vx + this.vx)
    this.vy = single(f * this.vy + this.vy)
    this.vz = single(f * this.vz + this.vz)
  }

  /** 0x4057a0: false once it has gone out of the cat door (or Granny is gone) */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (!gr) {
      this.spawn.cat = null
      return false
    }
    const here = this.here()
    if (here && here.solid(this.pos, false) && !here.platform()) {
      this.y = single(this.y - 1)
      this.vy = 1
      return this.update(g, dt)
    }
    this.inWater = false
    if (this.state === 0 || this.state === 1) return this.waiting(g, dt, gr)
    let sink = 0
    let carry: V3 = [0, 0, 0]
    const under = this.map.cell(cellOf(ftol(this.x)), cellOf(ftol(this.y) - 0x1f) + 1)
    this.inWater = false
    under?.stoodOn(this)
    if (this.inWater) sink = 3
    // where it makes for: beside Granny, behind her
    this.retargetT = single(this.retargetT - dt)
    if (this.retargetT < 0) {
      this.retargetT = single(single(randUnit() * 200) + 100)
      this.off[0] = single(randUnit() * 16)
    }
    if (this.off[0] < 0 !== gr.right) this.off[0] = single(this.off[0] * -1)
    this.ax = this.ay = this.az = 0
    let tx = single(gr.x + this.off[0]),
      ty = single(gr.y + this.off[1])
    if (here) {
      here.slot12()
      if (here.typeId() === 0x10 && this.state !== 10) {
        // the cat door: to its middle, then out
        const mid = this.mid
        if (2 <= Math.abs(mid - this.x)) {
          tx = mid
          ty = this.y
        } else {
          this.state = 10
          ;(here as CatDoorCell).enter()
          this.setAnim('out_door', 1)
        }
      }
    }
    if (this.state === 3 || this.state === 4) this.follow(tx, ty, here, gr)
    if (this.state !== 9 && this.lavaAhead(dt)) {
      this.setAnim('spawn_out', 1)
      this.state = 9
      this.vy = single(0.2)
    }
    if (this.state === 7) this.climb(tx, ty)
    carry = this.physics(dt, gr)
    const h = this.here()
    if (h && h.platform() && h.solid(this.pos, true)) this.y = h.top()
    const vx = single(this.vx + carry[0]),
      vz = single(this.vz + carry[2])
    this.x = single(vx * dt + this.x)
    this.y = single(this.vy * dt + this.y)
    this.z = single(vz * dt + this.z)
    if (this.x < 10) {
      this.x = 10
      this.right = true
    }
    if (630 < this.x) {
      this.x = 630
      this.right = false
    }
    if (480 < this.y) this.toSpawn()
    return this.animate(g, dt, sink)
  }

  /* waiting at its spawn: found when Granny comes within 16; the last one cries */
  private waiting(g: CanvasRenderingContext2D, dt: number, gr: Granny) {
    const a = this.cur
    if (this.state === 0) a.advance(dt, true)
    const dz = this.z - gr.z,
      dy = this.y - gr.y,
      dx = this.x - gr.x
    if (Math.sqrt(dz * dz + dy * dy + dx * dx) < 16) {
      this.state = 3
      this.setAnim('found', 1)
      this.setAnim('idle', 1)
      cats.lost--
      this.game.catFound()
    }
    if (cats.lost === 1 && this.state === 0) {
      this.cryT = single(this.cryT - dt)
      if (this.cryT < 0) {
        this.cryT = 400
        this.game.animEffect(true, 'cat_cry', [this.x, single(this.y + 3), this.z], [0, 0, 0], [0, 0, 0])
        this.leftAnim.sfx('cat_cry')
        const im = this.game.fx.yellow
        for (let i = 0; i < 10; i++) {
          if (!im) continue
          const sx = randUnit() <= 0.5 ? 4 : 0
          const sy = randUnit() <= 0.5 ? 4 : 0
          const ry = single(randUnit() * 16)
          const y = single(this.y - 24)
          const x = single(single(this.x - 8) + single(randUnit() * 16))
          const vy = single(randUnit() * -3)
          const r = randUnit()
          const vx = single(r + r - 1)
          this.game.addSparkle(
            new Sparkle(im, [sx, sy, 4, 4], [x, single(y + ry), 0], [vx, vy, 0], [0, single(0.05), 0], 5, 0, 1),
          )
        }
      }
    }
    a.draw(g, ftol(this.x), ftol(this.y))
    return true
  }

  /* following her: along its level to her (on another level, the way it was going), onto a ladder to her level */
  private follow(tx: number, ty: number, here: MapObject | null, gr: Granny) {
    const goLeft = () => {
      const l = this.leftOf(12)
      if (!l || !l.solid(null, false)) this.ax = single(this.ax - this.walkA)
    }
    const goRight = () => {
      const r = this.rightOf(12)
      if (!r || !r.solid(null, false)) this.ax = single(this.walkA + this.ax)
    }
    if (64 <= Math.abs(ty - this.y)) {
      if (this.near) {
        this.near = false
        this.right = this.x < gr.x
      }
      if (!this.right) goLeft()
      else goRight()
    } else {
      this.near = true
      if (single(tx - this.x) < -1) {
        this.right = false
        goLeft()
      }
      if (1 < single(tx - this.x)) {
        this.right = true
        goRight()
      }
    }
    if (1 < single(ty - this.y)) {
      const b = this.below()
      if (this.ladderBelow() || (b && b.ladder())) {
        this.state = 7
        this.vy = 0
      }
    }
    if (single(ty - this.y) < -1 && here && here.ladder()) {
      this.state = 7
      this.vy = 0
    }
  }

  /* on a ladder: up or down to her level, off the side to her */
  private climb(tx: number, ty: number) {
    const down = () => {
      this.ay = single(this.climbA + this.ay)
      if (this.vy <= single(0.1)) this.setAnim('down_ladder', 1)
    }
    const up = () => {
      this.ay = single(this.ay - this.climbA)
      if (single(-0.1) <= this.vy) this.setAnim('up_ladder', 1)
    }
    if (32 <= Math.abs(tx - this.x)) {
      if (0 < this.vy || this.y < ty) down()
      if (this.vy < 0 || ty < this.y) up()
    } else {
      if (this.y < ty) down()
      if (ty < this.y) up()
    }
    this.ax = single(single(this.mid - this.x) * single(0.05))
    const dy = Math.abs(ty - this.y)
    if (dy < 32 && 32 < Math.abs(tx - this.x)) {
      if (4 <= dy) this.ay = single(single(ty - this.y) * single(0.1))
      else {
        const side = (toRight: boolean) => {
          const c = this.col + (toRight ? 1 : -1)
          const a = this.map.cell(c, cellOf(ftol(this.y - 20)))
          const f = this.map.cell(c, cellOf(ftol(this.y - 1)))
          if (a !== f && a) return
          this.right = toRight
          if (a && a.solid(null, false)) return
          this.state = 4
          this.setAnim('walk', 1)
          this.y = single(this.y - 2)
          this.onGround = true
          this.ax = this.ay = this.az = 0
        }
        if (tx < this.x) side(false)
        if (this.x < tx) side(true)
      }
    }
  }

  private physics(dt: number, gr: Granny): V3 {
    let carry: V3 = [0, 0, 0]
    const st = this.state
    if (st === 8 || st === 10) {
      const b = this.below()
      this.vx = this.vy = this.vz = 0
      this.ax = single(single(this.mid - this.x) * single(0.05))
      this.accel(dt)
      this.slow(dt, b)
      return carry
    }
    if (st === 7) {
      this.accel(dt)
      this.slow(dt, null)
      if (this.vy < 0) {
        // up: at the top once no ladder is under its middle (a ceiling stops it)
        this.y = single(single(this.vy + this.y) + 15)
        const c = this.here()
        const above = this.map.cell(this.col, cellOf(ftol(this.y) - 0xd) - 1)
        if (c && c.ladder() && !(above && above.solid(null, false))) {
          this.y = single(this.y - single(this.vy + 15))
          return carry
        }
        if (!c || !c.ladder()) {
          this.setAnim('idle', 1)
          this.state = 3
          this.onGround = true
        }
        const b = this.below()
        if (b) {
          if (!c || !c.ladder()) {
            this.vy = 0
            this.y = single(b.row << 5)
          } else {
            const d = single(this.vy + 15)
            this.vy = 0
            this.y = single(this.y - d)
          }
        }
      } else if (0 < this.vy && this.ground(dt, false)) {
        this.state = 3
        this.setAnim('idle', 1)
        this.onGround = true
        this.vy = 0
        this.y = single(single(cellOf(ftol(this.y - 16)) + 1) * 32)
      }
      return carry
    }
    if (st === 9 || st === 2) {
      this.slow(dt, this.below())
      return carry
    }
    if (!this.onGround) {
      this.onGround = this.ground(dt, true)
      if (this.onGround) {
        this.setAnim('land', 1)
        this.state = 6
        this.right = this.x < gr.x
        this.ax = this.ay = this.az = 0
        this.vx = this.vy = this.vz = 0
      }
    } else {
      this.onGround = this.ground(dt, true)
      if (!this.onGround) {
        this.state = 5
        this.setAnim('fall', 1)
      }
    }
    if (!this.onGround) {
      if (this.state === 5) {
        this.vx = 0
        this.ax = single(single(this.mid - this.x) * single(0.1))
      }
      this.ay = 2
      this.accel(dt)
      this.slow(dt, null)
      return carry
    }
    this.accel(dt)
    const b = this.below(),
      h = this.here()
    this.slow(dt, b)
    if (h && h.platform() && h.solid(this.pos, true)) this.y = h.top()
    else if (b && b.solid(this.pos, true)) this.y = b.top()
    const s = this.state
    if (s !== 3 && s !== 4) return carry
    const f = b ? b.friction() : single(0.3)
    if (single(f * dt) <= dist(this.vx, this.vy, this.vz)) {
      if (s !== 4) this.setAnim('walk', 1)
      this.state = 4
    } else {
      if (s !== 3) this.setAnim('idle', 1)
      this.state = 3
    }
    const under = this.below()
    if (under && under.platform()) {
      const v = under.velocity()
      carry = [v[0], 0, v[2]]
    }
    // a wall: it bounces off
    if (this.vx <= 0) {
      if (this.vx < 0) {
        const c = this.leftOf(12)
        if (c && c.solid(null, false) && single(this.x + this.vx) < c.col * 32 + 0x2a) {
          this.x = single(c.col * 32 + 42)
          this.vx = single(this.vx * -1)
          this.ax = single(this.ax * -1)
        }
      }
    } else {
      const c = this.rightOf(12)
      if (c && c.solid(null, false) && c.col * 32 - 10 < single(this.x + this.vx)) {
        this.x = single(c.col * 32 - 10)
        this.vx = single(this.vx * -1)
        this.ax = single(this.ax * -1)
      }
    }
    return carry
  }

  private animate(g: CanvasRenderingContext2D, dt: number, sink: number): boolean {
    let a = this.cur
    switch (this.state) {
      case 2:
        if (!a.advance(dt, false)) {
          this.state = 0
          cats.lost++
          a = this.setAnim('idle', 0)
        } else if (0.9 < randUnit()) {
          const p = this.spawn.spawnPoint()
          p[0] = single(single(single(randUnit() * 32) - 16) + p[0])
          const ay = single(randUnit() * single(-0.1))
          this.game.animEffect(false, 'smoke_up', p, [0, -0.5, 0], [0, ay, 0])
        }
        break
      case 3:
      case 4:
      case 5:
        a.advance(dt, true)
        break
      case 6:
        if (!a.advance(dt, false)) {
          a = this.setAnim('idle', 1)
          this.state = 3
        }
        break
      case 7:
        if (single(0.1) < dist(this.vx, this.vy, this.vz)) a.advance(dt, true)
        break
      case 8:
        if (a.advance(dt, false)) break
        this.x = single(this.right ? this.x + 32 : this.x - 32)
        {
          const c = this.here()
          if (!c || !c.ladder()) {
            this.onGround = this.ground(dt, true)
            if (!this.onGround) {
              this.state = 5
              a = this.setAnim('fall', 1)
            } else {
              this.state = 3
              a = this.setAnim('idle', 1)
              this.vy = 0
              this.y = single((cellOf(ftol(this.y)) + 1) * 32)
            }
          } else {
            this.state = 7
            a = this.setAnim('up_ladder', 1)
          }
        }
        break
      case 9:
        if (!a.advance(dt, false)) {
          this.toSpawn()
          a = this.cur
        }
        break
      case 10:
        if (!a.advance(dt, false)) {
          this.spawn.occupied = false
          this.game.catSaved(cats.alive === 1)
          this.spawn.cat = null
          return false
        }
    }
    // in water, bubbles as it moves
    this.bubbleT = single(this.bubbleT - dt)
    if (this.inWater && this.bubbleT < 0 && 1 < dist(this.vx, this.vy, this.vz)) {
      const sx = randUnit() <= 0.5 ? 4 : 0
      const sy = randUnit() <= 0.5 ? 4 : 0
      const y = single(single(this.y - 8) + single(randUnit() * 8))
      const x = single(single(this.x - 8) + single(randUnit() * 16))
      this.game.addSparkle(
        new Sparkle(
          this.game.fx.white,
          [sx, sy, 4, 4],
          [x, y, 0],
          [single(this.vx * single(0.1)), single(-0.6), 0],
          [0, single(0.1), 0],
          10,
          0,
          1,
        ),
      )
      const r = randUnit()
      this.bubbleT = single(r + r)
    }
    a.draw(g, ftol(this.x), this.state === 7 ? ftol(this.y) + 8 : ftol(this.y) + sink)
    return true
  }
}
