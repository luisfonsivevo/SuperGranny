/* The stray dogs (vtable 0x487668, ctor 0x4073c0, init 0x407520, update 0x407890, squished 0x407880; actor kind 2
   0x408a30). Their states (+0xd6c):
     0 warping in     2 walking            4 falling   6 held in a hole     0xc attacking Granny
     1 idle           3 running at Granny  5 landing   7 hit by her purse, or blown up
   (9 and 0xd are handled but never entered.) A dog falls into holes (dirt or water) but never climbs out; when the hole
   fills in, or her purse or a bomb gets it, it comes back after 300 ticks at a random dog spawn (HorizontalAgentRespawn),
   or its own spawn without one. Dogs do not sink in the bog. */
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import type { Img } from '../archive.ts'
import { Animator } from './anim.ts'
import { Body } from './body.ts'
import { ftol, cellOf, rand, randUnit, single } from './float.ts'
import type { Effect, MapObject } from './map.ts'
import { Sparkle } from './effects.ts'
import type { LandTile } from './tiles.ts'
import type { ActorGame } from './agent.ts'
import { ActorKind, DogState, GrannyState, PlayMode, TileType } from './codes.ts'

const CAUGHT = 'That nasty doggie put an early end to your vacation!'
const dist = (vx: number, vy: number, vz: number) => Math.sqrt(vz * vz + vy * vy + vx * vx)

export type DogGame = ActorGame & {
  fx: { white: Img }
  addSparkle(e: Effect): void
}

export class Dog extends Body {
  left!: Animator // +0xd64
  rightAnim!: Animator // +0xd68
  state = DogState.WarpIn // +0xd6c
  private spawn!: MapObject // +0xd70
  private spotted = false // +0xd74
  private wanderT = 0 // +0xd78
  private respawnT = -1 // +0xd7c
  private thinkT = 0 // +0xd80
  private holeT = 0 // +0xd84 (set, not read)
  private hole: LandTile | null = null // +0xd88
  private bubbleT = 0 // +0xd90
  constructor(private game: DogGame) {
    super()
  }
  protected get map() {
    return this.game.map
  }

  /** 0x407520 */
  static async make(game: DogGame, n: XNode, spawn: MapObject) {
    const d = new Dog(game)
    const an = child(n, 'animator')!
    d.left = await Animator.make(child(an, 'art_left')!, child(an, 'animations')!, child(n, 'sfx'), true)
    d.rightAnim = await Animator.make(child(an, 'art_right')!, child(an, 'animations')!, null, false)
    d.right = 0.5 < randUnit()
    d.state = DogState.WarpIn
    d.setAnim('warpin', PlayMode.Once)
    ;[d.x, d.y, d.z] = spawn.spawnPoint()
    d.vx = d.vy = d.vz = 0
    d.onGround = d.ground(0, true)
    d.spawn = spawn
    d.wanderT = 0
    d.respawnT = -1
    d.spotted = false
    d.thinkT = single(randUnit() * 300)
    return d
  }
  /** 0x408a30 */
  kind() {
    return ActorKind.Dog
  }
  private get cur() {
    return this.right ? this.rightAnim : this.left
  }
  /** 0x407780 */
  setAnim(name: string, mode: PlayMode) {
    this.left.play(name, mode)
    this.rightAnim.play(name, mode)
    return this.cur
  }
  /** 0x407880: the hole it was held in filled in: gone, back in 300 ticks */
  squish() {
    this.respawnT = 300
  }
  /** 0x436cf0: a random dog spawn of the map (rand() % n), or none */
  private respawnPoint() {
    const l = this.map.hRespawns
    return l.length ? l[rand() % l.length] : null
  }
  /** friction: of what is below (`c`), or 0.3; at most all of the velocity */
  private slow(dt: number, c: MapObject | null) {
    let f = c ? -single(c.friction() * dt) : single(dt * single(-0.3))
    if (f < -1) f = -1
    this.vx = single(f * this.vx + this.vx)
    this.vy = single(f * this.vy + this.vy)
    this.vz = single(f * this.vz + this.vz)
  }
  private accel(dt: number) {
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
  }

  /** 0x407890: false (taken off the map) without Granny */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (!gr) return false
    let sink = 0
    // a bomb: gone below the screen, back after its animation and 300 ticks
    if (this.blasted) {
      this.state = DogState.PurseHit
      this.blasted = false
      this.y = 500
      return true
    }
    this.inWater = false
    // gone: smoke where it will come back for the last 30 ticks, then back there
    if (0 < this.respawnT) {
      if (!this.game.frozen) this.respawnT = single(this.respawnT - dt)
      if (this.respawnT < 30 && 0.9 < randUnit()) {
        const p = (this.respawnPoint() ?? this.spawn).spawnPoint()
        p[0] = single(single(single(randUnit() * 32) - 16) + p[0])
        const ay = single(randUnit() * single(-0.1))
        this.game.animEffect(false, 'smoke_up', p, [0, -0.5, 0], [0, ay, 0])
      }
      if (!(this.respawnT < 0)) return true
      const sp = this.respawnPoint()
      this.ax = this.ay = this.az = 0
      this.vx = this.vy = this.vz = 0
      ;[this.x, this.y, this.z] = (sp ?? this.spawn).spawnPoint()
      this.state = DogState.WarpIn
      this.setAnim('warpin', PlayMode.Once)
      this.onGround = this.ground(0, true)
    }
    this.ax = this.ay = this.az = 0
    const gx = gr.x,
      gy = gr.y
    const cell = this.onGround ? this.here() : this.chest()
    cell?.slot12()
    const under = this.map.cell(cellOf(ftol(this.x)), cellOf(ftol(this.y) - 0x1f) + 1)
    this.inWater = false
    under?.stoodOn(this)
    if (this.inWater) sink = 3
    if (this.state !== DogState.InHole && this.state !== DogState.Unused9) {
      if (cell && cell.solid(null, false)) {
        this.y = single((cellOf(ftol(this.y)) - 1) * 32)
        return this.update(g, dt)
      }
      if (this.state === DogState.Fall && cell && (cell.typeId() === TileType.DugGrass || cell.typeId() === TileType.DugWater)) {
        this.hole = cell as LandTile
        this.hole.setDog(this)
        this.state = DogState.InHole
        this.holeT = 100
        this.y = single((cellOf(ftol(this.y)) + 1) * 32)
        this.setAnim('hold', PlayMode.Once)
      }
    }
    const s0 = this.state
    if (s0 === DogState.Idle || s0 === DogState.Walk || s0 === DogState.Run || s0 === DogState.InHole) this.chase(gx, gy)
    const st = this.state
    if (st === DogState.InHole) {
      this.vx = this.vy = this.vz = 0
      this.ax = this.ay = this.az = 0
      this.x = single(this.mid)
    } else if (st === DogState.PurseHit || st === DogState.Attack || st === DogState.Unused13) {
      const b = this.below()
      this.ax = this.ay = this.az = 0
      this.slow(dt, b)
    } else this.walk(dt, gx, gy)
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.z = single(dt * this.vz + this.z)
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
    if (500 < this.y) {
      this.y = 500
      this.vy = 0
      this.state = DogState.PurseHit
      this.right = false
    }
    let a = this.cur
    switch (this.state) {
      case DogState.WarpIn:
        if (!a.advance(dt, false)) {
          this.state = DogState.Idle
          a = this.setAnim('idle', PlayMode.Once)
        }
        break
      case DogState.Idle:
      case DogState.Walk:
      case DogState.Run:
      case DogState.Fall:
      case DogState.InHole:
        a.advance(dt, true)
        break
      case DogState.Land:
      case DogState.Attack:
        if (!a.advance(dt, false)) {
          a = this.setAnim('idle', PlayMode.Once)
          this.state = DogState.Idle
        }
        break
      case DogState.PurseHit:
      case DogState.Unused9:
        if (!a.advance(dt, false)) this.respawnT = 300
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
    a.draw(g, ftol(this.x), ftol(this.y) + sink)
    return true
  }

  /* along its level, after Granny once she is on it: at her within 16 (she is caught), away from her purse */
  private chase(gx: number, gy: number) {
    const gr = this.game.granny!
    const ground = (c: MapObject | null, n: TileType[]) =>
      !!c && (c.solid(null, false) || n.includes(c.typeId()) || (n.length === 0 && c.ladder()))
    if (16 <= Math.abs(gy - this.y)) {
      // not on her level: on along its way while there is ground (or a ladder, or a hole) ahead, else it turns
      if (!this.right) {
        const l = this.leftOf(12),
          bl = this.belowLeft()
        if ((!l || !l.solid(null, false)) && bl && (bl.solid(null, false) || bl.ladder() || bl.typeId() === TileType.DugGrass))
          this.ax = single(this.ax - 0.5)
        else this.right = true
      } else {
        const r = this.rightOf(12),
          br = this.belowRight()
        if ((!r || !r.solid(null, false)) && br && (br.solid(null, false) || br.ladder() || br.typeId() === TileType.DugGrass))
          this.ax = single(this.ax + 0.5)
        else this.right = false
      }
      return
    }
    if (gr.state !== GrannyState.Caught) {
      if (gx < this.x) {
        this.right = false
        const l = this.leftOf(12),
          bl = this.belowLeft()
        if (!(l && l.solid(null, false)) && ground(bl, [TileType.Ladder, TileType.DugGrass, TileType.DugWater, TileType.Vine]))
          this.ax = single(this.ax - single(0.9))
      }
      if (this.x < gx) {
        this.right = true
        const r = this.rightOf(12),
          br = this.belowRight()
        if (!(r && r.solid(null, false)) && ground(br, [TileType.Ladder, TileType.DugGrass, TileType.DugWater, TileType.Vine]))
          this.ax = single(this.ax + single(0.9))
      }
    }
    const d = Math.abs(gx - this.x)
    if (32 <= d || gr.state !== GrannyState.PurseSwing) {
      if (d < 16 && gr.state !== GrannyState.Caught && gr.state !== GrannyState.Dead && gr.onGround) {
        if (this.state !== DogState.InHole) {
          this.state = DogState.Attack
          this.setAnim('attack', PlayMode.Once)
          this.ax = this.ay = this.az = 0
        }
        gr.caught(this, CAUGHT, '', '')
      }
    } else {
      // her purse
      this.ax = 0
      this.vx = gx <= this.x ? 10 : -10
      this.state = DogState.PurseHit
      this.setAnim('die', PlayMode.Once)
    }
  }

  /* on its feet or falling: now and then it stops and turns; walking, running at her once she is near its level */
  private walk(dt: number, gx: number, gy: number) {
    if (!this.onGround) {
      this.onGround = this.ground(dt, true)
      if (this.onGround) {
        this.setAnim('land', PlayMode.Once)
        this.state = DogState.Land
        this.vy = 0
        this.y = single((cellOf(ftol(this.y)) + 1) * 32)
      }
    } else {
      this.onGround = this.ground(dt, true)
      if (!this.onGround) {
        this.state = DogState.Fall
        this.setAnim('fall', PlayMode.Once)
      }
    }
    if (!this.onGround) {
      if (this.state === DogState.Fall) {
        this.vx = 0
        this.ax = single(single(this.mid - this.x) * single(0.1))
      }
      this.ay = 2
      this.accel(dt)
      this.slow(dt, null)
      return
    }
    if (this.wanderT <= 0) {
      this.thinkT = single(this.thinkT - dt)
      if (this.thinkT < 0) this.wanderT = single(single(randUnit() + 1) * 30)
    } else {
      this.wanderT = single(this.wanderT - dt)
      if (Math.abs(gx - this.x) <= 32 || Math.abs(gy - this.y) <= 32) this.wanderT = 0
      else {
        this.ax = this.ay = this.az = 0
        if (this.wanderT < 0) this.right = !(randUnit() <= 0.5)
      }
      if (this.wanderT < 0) this.thinkT = single(randUnit() * 300)
    }
    if (this.game.frozen) this.ax = this.ay = this.az = 0
    const b = this.below()
    this.accel(dt)
    this.slow(dt, b)
    const s = this.state
    if (s !== DogState.Idle && s !== DogState.Walk && s !== DogState.Run) return
    if (single(dt * single(0.3)) <= dist(this.vx, this.vy, this.vz)) {
      const dy = Math.abs(this.y - gy)
      if (16 <= dy) {
        if (32 < dy) this.spotted = false
        if (s !== DogState.Walk) {
          this.state = DogState.Walk
          this.setAnim('walk', PlayMode.Once)
        }
      } else {
        if (s !== DogState.Run) {
          this.state = DogState.Run
          this.setAnim('run', PlayMode.Once)
        }
        if (!this.spotted) {
          this.left.sfx('spotgranny')
          this.spotted = true
        }
      }
    } else {
      if (s !== DogState.Idle) this.setAnim('idle', PlayMode.Once)
      this.state = DogState.Idle
    }
    // a wall turns it back
    if (this.vx <= 0) {
      if (this.vx < 0) {
        const c = this.leftOf(12)
        if (c && c.solid(null, false) && single(this.x + this.vx) < c.col * 32 + 0x2a) {
          this.vx = 0
          this.ax = 0
          this.right = !this.right
          this.x = single(c.col * 32 + 42)
        }
      }
    } else {
      const c = this.rightOf(12)
      if (c && c.solid(null, false) && c.col * 32 - 10 < single(this.x + this.vx)) {
        this.vx = 0
        this.ax = 0
        this.right = !this.right
        this.x = single(c.col * 32 - 10)
      }
    }
  }
}
