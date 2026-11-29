/* The stray dogs (vtable 0x43541c, ctor 0x405dc0, init 0x405e90, update 0x4061e0, squished 0x4061d0; actor type 2
   0x406ea0). Their states (+0x34):
     0 warping in     2 walking            4 falling   6 held in a hole     0xc attacking Granny
     1 idle           3 running at Granny  5 landing   7 hit by her purse
   (9 and 0xd are handled but never entered.) A dog falls into holes but never climbs out; when the hole fills in, it
   (and one hit by her purse) comes back at its own spawn after 300 ticks. Dogs do not sink in the bog. */
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { Animator } from './anim.ts'
import { Body } from './body.ts'
import { ftol, cellOf, randUnit, single } from './float.ts'
import type { MapObject } from './map.ts'
import type { Granny } from './granny.ts'
import type { Grass } from './tiles.ts'
import type { ActorGame } from './agent.ts'

const CAUGHT = ['You were unable to elude the stray dog.', 'The gnome army conquers all.', 'Way to go eh'] as const

export class Dog extends Body {
  left!: Animator // +0x2c
  rightAnim!: Animator // +0x30
  state = 0 // +0x34
  private spawn!: MapObject // +0x38
  private spotted = false // +0x3c
  private wanderT = 0 // +0x40
  private respawnT = -1 // +0x44
  private thinkT = 0 // +0x48
  private holeT = 0 // +0x4c (set, not read)
  private hole: Grass | null = null // +0x50
  constructor(private game: ActorGame) {
    super()
  }
  protected get map() {
    return this.game.map
  }

  /** 0x405e90 */
  static async make(game: ActorGame, n: XNode, spawn: MapObject) {
    const d = new Dog(game)
    const an = child(n, 'animator')!
    d.left = await Animator.make(child(an, 'art_left')!, child(an, 'animations')!, child(n, 'sfx'), true)
    d.rightAnim = await Animator.make(child(an, 'art_right')!, child(an, 'animations')!, null, false)
    d.right = 0.5 < randUnit()
    d.state = 0
    d.setAnim('warpin', 1)
    ;[d.x, d.y, d.z] = spawn.spawnPoint()
    d.zeroV()
    d.onGround = d.ground(0, true)
    d.spawn = spawn
    d.wanderT = 0
    d.respawnT = -1
    d.spotted = false
    d.thinkT = single(randUnit() * 300)
    return d
  }
  /** 0x406ea0 */
  kind() {
    return 2
  }
  private get cur() {
    return this.right ? this.rightAnim : this.left
  }
  /** 0x4060e0 */
  setAnim(name: string, mode: 0 | 1 | 2) {
    this.left.play(name, mode)
    this.rightAnim.play(name, mode)
    return this.cur
  }
  /** 0x4061d0: the hole it was held in filled in: gone, back in 300 ticks */
  squish() {
    this.respawnT = 300
  }

  /** 0x4061e0: false (taken off the map) without Granny */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (!gr) return false
    // gone: smoke at its spawn for the last 30 ticks, then back there
    if (0 < this.respawnT) {
      if (!this.game.frozen) this.respawnT = single(this.respawnT - dt)
      if (this.respawnT < 30 && 0.9 < randUnit()) {
        const p = this.spawn.spawnPoint()
        p[0] = single(single(single(randUnit() * 32) - 16) + p[0])
        const ay = single(randUnit() * single(-0.1))
        this.game.animEffect(false, 'smoke_up', p, [0, -0.5, 0], [0, ay, 0])
      }
      if (0 <= this.respawnT) return true
      this.zeroA()
      this.zeroV()
      ;[this.x, this.y, this.z] = this.spawn.spawnPoint()
      this.state = 0
      this.setAnim('warpin', 1)
      this.onGround = this.ground(0, true)
    }
    this.zeroA()
    const gx = gr.x,
      gy = gr.y
    const cell = this.onGround ? this.here() : this.chest()
    if (this.state !== 6 && this.state !== 9) {
      if (cell && cell.solid()) {
        this.y = single((cellOf(ftol(this.y)) - 1) * 32)
        return this.update(g, dt)
      }
      if (this.state === 4 && cell && cell.typeId() === 100) {
        this.hole = cell as Grass
        this.hole.setDog(this)
        this.state = 6
        this.holeT = 100
        this.y = single((cellOf(ftol(this.y)) + 1) * 32)
        this.setAnim('hold', 1)
      }
    }
    if (this.state === 1 || this.state === 2 || this.state === 3) this.think(gr)
    const st = this.state
    if (st === 6) {
      this.zeroV()
      this.zeroA()
      this.x = single(this.mid)
    } else if (st === 7 || st === 0xc || st === 0xd) {
      this.zeroA()
      this.damp(dt)
    } else this.walk(dt, gx, gy)
    this.move(dt)
    if (this.x < 10) {
      this.x = 10
      this.vx = 0
      this.right = true
    }
    if (630 < this.x) {
      this.x = 630
      this.vx = 0
      this.right = false
    }
    let a = this.cur
    switch (this.state) {
      case 0:
        if (!a.advance(dt, false)) {
          this.state = 1
          a = this.setAnim('idle', 1)
        }
        break
      case 1:
      case 2:
      case 3:
      case 4:
      case 6:
        a.advance(dt, true)
        break
      case 5:
      case 0xc:
        if (!a.advance(dt, false)) {
          a = this.setAnim('idle', 1)
          this.state = 1
        }
        break
      case 7:
      case 9:
        if (!a.advance(dt, false)) this.respawnT = 300
    }
    a.draw(g, ftol(this.x), ftol(this.y))
    return true
  }

  /* idle, walking or running: after Granny */
  private think(gr: Granny) {
    const gx = gr.x,
      gy = gr.y
    if (16 <= Math.abs(gy - this.y)) {
      // she is on another level: it paces its ledge, turning where the ground ahead gives out
      if (!this.right) {
        const l = this.leftOf(12),
          bl = this.belowLeft()
        if ((!l || !l.solid()) && bl && (bl.solid() || bl.ladder() || bl.typeId() === 100))
          this.ax = single(this.ax - 0.5)
        else this.right = true
      } else {
        const r = this.rightOf(12),
          br = this.belowRight()
        if ((!r || !r.solid()) && br && (br.solid() || br.ladder() || br.typeId() === 100))
          this.ax = single(this.ax + 0.5)
        else this.right = false
      }
      return
    }
    // on her level: at her, not over a drop (a ladder, a hole or a vine will do for footing)
    if (gr.state !== 0xf) {
      const footing = (c: MapObject | null) =>
        !!c && (c.solid() || c.typeId() === 3 || c.typeId() === 100 || c.typeId() === 0x1b)
      if (gx < this.x) {
        this.right = false
        const l = this.leftOf(12)
        if ((!l || !l.solid()) && footing(this.belowLeft())) this.ax = single(this.ax - single(0.9))
      }
      if (this.x < gx) {
        this.right = true
        const r = this.rightOf(12)
        if ((!r || !r.solid()) && footing(this.belowRight())) this.ax = single(this.ax + single(0.9))
      }
    }
    if (32 <= Math.abs(gx - this.x) || gr.state !== 0xc) {
      if (Math.abs(gx - this.x) < 16 && gr.state !== 0xf && gr.state !== 0x10 && gr.onGround) {
        this.state = 0xc
        this.setAnim('attack', 1)
        this.zeroA()
        gr.caught(this, CAUGHT[0], CAUGHT[1], CAUGHT[2])
      }
    } else {
      // her purse
      this.ax = 0
      this.vx = gx <= this.x ? 10 : -10
      this.state = 7
      this.setAnim('die', 1)
    }
  }

  /* on the ground or falling */
  private walk(dt: number, gx: number, gy: number) {
    if (!this.onGround) {
      this.onGround = this.ground(dt, true)
      if (this.onGround) {
        this.setAnim('land', 1)
        this.state = 5
        this.vy = 0
        this.y = single((cellOf(ftol(this.y)) + 1) * 32)
      }
    } else {
      this.onGround = this.ground(dt, true)
      if (!this.onGround) {
        this.state = 4
        this.setAnim('fall', 1)
      }
    }
    if (!this.onGround) {
      if (this.state === 4) {
        this.vx = 0
        this.ax = single(single(this.mid - this.x) * single(0.1))
      }
      this.ay = 2
      this.accelerate(dt)
      this.damp(dt)
      return
    }
    // now and then it stops, facing a random way, while she is not near
    if (this.wanderT <= 0) {
      this.thinkT = single(this.thinkT - dt)
      if (this.thinkT < 0) this.wanderT = single(single(randUnit() + 1) * 30)
    } else {
      this.wanderT = single(this.wanderT - dt)
      if (Math.abs(gx - this.x) <= 32 || Math.abs(gy - this.y) <= 32) this.wanderT = 0
      else {
        this.zeroA()
        if (this.wanderT < 0) this.right = !(randUnit() <= 0.5)
      }
      if (this.wanderT < 0) this.thinkT = single(randUnit() * 300)
    }
    if (this.game.frozen) this.zeroA()
    this.accelerate(dt)
    this.damp(dt)
    const st = this.state
    if (st !== 1 && st !== 2 && st !== 3) return
    if (dt * single(0.3) <= this.speed) {
      const dy = Math.abs(this.y - gy)
      if (16 <= dy) {
        if (32 < dy) this.spotted = false
        if (st !== 2) {
          this.state = 2
          this.setAnim('walk', 1)
        }
      } else {
        // running at her: it barks once on seeing her
        if (st !== 3) {
          this.state = 3
          this.setAnim('run', 1)
        }
        if (!this.spotted) {
          this.left.sfx('spotgranny')
          this.spotted = true
        }
      }
    } else {
      if (st !== 1) this.setAnim('idle', 1)
      this.state = 1
    }
    // into a wall: it stops and turns about
    if (this.vx <= 0) {
      if (this.vx < 0) {
        const c = this.leftOf(12)
        if (c && c.solid() && single(this.x + this.vx) < c.col * 32 + 0x2a) {
          this.vx = 0
          this.ax = 0
          this.right = !this.right
          this.x = single(c.col * 32 + 42)
        }
      }
    } else {
      const c = this.rightOf(12)
      if (c && c.solid() && c.col * 32 - 10 < single(this.x + this.vx)) {
        this.vx = 0
        this.ax = 0
        this.right = !this.right
        this.x = single(c.col * 32 - 10)
      }
    }
  }
}
