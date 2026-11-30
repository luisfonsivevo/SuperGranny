/* The gnome agents (vtable 0x435310, ctor 0x401000, init 0x401120, update 0x4014a0, squished 0x401470; actor type 3
   0x4031c0). Their states (+0x38):
     0 warping in      4 landing         8 climbing out of a hole   0xe shoving Granny over
     1 idle            5 on a ladder     9 hit by her purse         0xf kicking her (she is dead)
     2 walking         6 off a ladder    0xb squished               0x10 sinking in the bog
     3 falling         7 held in a hole
   Dead (9, 0xb, 0x10) they come back after 300 ticks at a random respawn point. Past the 21st level of the set they
   climb back out of holes. */
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { Animator } from './anim.ts'
import { Body } from './body.ts'
import { ftol, cellOf, randUnit, single } from './float.ts'
import type { GameMap, MapObject } from './map.ts'
import type { Granny } from './granny.ts'
import type { Grass } from './tiles.ts'
import { ActorKind, AgentState, GrannyState, PlayMode, TileType } from './codes.ts'

type V3 = [number, number, number]

/** what the animals need of the game */
export type ActorGame = {
  map: GameMap
  /** DAT_0043fa58: Granny, once made */
  granny: Granny | null
  /** Game+0x38: the animals stand still and their clocks stop */
  frozen: boolean
  /** Game+0x50: the level's place in the set */
  level: number
  /** 0x409790 + 0x407080 */
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3): void
}

/** an AgentTrap cell (0x41e7b0): an open trap eats an agent in it */
type TrapCell = MapObject & { eat(): boolean }

const dist3 = (a: V3, b: V3) => Math.sqrt((a[2] - b[2]) ** 2 + (a[1] - b[1]) ** 2 + (a[0] - b[0]) ** 2)

const CAUGHT = ['Unfortunately you were not quick enough', 'The gnomes of evil have now conquered', 'the world.'] as const

export class Agent extends Body {
  private spotT = 450 // +0x2c: counts down while it does not see Granny on its level
  left!: Animator // +0x30
  rightAnim!: Animator // +0x34
  state = AgentState.WarpIn // +0x38
  private edge = false // +0x3c: the ground goes on behind it
  private wanderT = 0 // +0x40
  private respawnT = -1 // +0x44
  private thinkT = 0 // +0x48
  private holeT = 0 // +0x4c
  private hole: Grass | null = null // +0x50
  private spotted = false // +0x58
  anim = '' // +0x5c
  constructor(private game: ActorGame) {
    super()
  }
  protected get map() {
    return this.game.map
  }

  /** 0x401120 */
  static async make(game: ActorGame, n: XNode, spawn: MapObject) {
    const a = new Agent(game)
    const an = child(n, 'animator')!
    a.left = await Animator.make(child(an, 'art_left')!, child(an, 'animations')!, child(n, 'sfx'), true)
    a.rightAnim = await Animator.make(child(an, 'art_right')!, child(an, 'animations')!, null, false)
    a.right = 0.5 < randUnit()
    a.state = AgentState.WarpIn
    a.spotT = 450
    a.setAnim('warpin', PlayMode.Silent)
    ;[a.x, a.y, a.z] = spawn.spawnPoint()
    a.zeroV()
    a.onGround = a.ground(0, true)
    a.wanderT = 0
    a.respawnT = -1
    a.spotted = false
    a.thinkT = single(randUnit() * 300)
    return a
  }
  /** 0x4031c0 */
  kind() {
    return ActorKind.Agent
  }
  private get cur() {
    return this.right ? this.rightAnim : this.left
  }
  /** 0x401370: plays an animation on both sides */
  setAnim(name: string, mode: PlayMode) {
    this.left.play(name, mode)
    this.rightAnim.play(name, mode)
    this.anim = name
    return this.cur
  }
  /** 0x401470: the hole it was held in filled in */
  squish() {
    if (this.state !== AgentState.Squished) {
      this.state = AgentState.Squished
      this.setAnim('squished', PlayMode.Once)
    }
  }
  /** three puffs of smoke flying apart, between it and Granny (hit by her purse) */
  private puffs(gx: number) {
    for (let i = 0; i < 3; i++) {
      const ry = single(randUnit() - 0.5)
      let vx = single(randUnit() - 0.5),
        vy = ry,
        vz = 0
      const n = Math.sqrt(ry * ry + vx * vx)
      if (n !== 0) {
        vx = single(vx / n)
        vz = 0 // 0 / the length
        vy = single(ry / n)
      }
      this.game.animEffect(false, 'smoke_puff', [single(single(gx + this.x) * 0.5), this.y, 0], [vx, vy, vz], [0, 0, 0])
    }
  }
  /** hit by her purse */
  private hit(gx: number) {
    this.state = AgentState.PurseHit
    this.setAnim('die', PlayMode.Once)
    this.puffs(gx)
  }
  /** shoves Granny over: she is caught */
  private shove(gr: Granny) {
    this.state = AgentState.Shove
    this.setAnim('shove', PlayMode.Once)
    this.zeroA()
    gr.caught(this, CAUGHT[0], CAUGHT[1], CAUGHT[2])
  }

  /** 0x4014a0: false to be taken off the map (no Granny, or eaten by a trap) */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (!gr) return false
    // dead: back after a while at a respawn point (not drawn till then)
    if (0 < this.respawnT) {
      if (!this.game.frozen) this.respawnT = single(this.respawnT - dt)
      if (0 <= this.respawnT) return true
      const p = this.map.randomRespawn()!
      this.zeroA()
      this.zeroV()
      ;[this.x, this.y, this.z] = p.spawnPoint()
      this.state = AgentState.WarpIn
      this.setAnim('warpin', PlayMode.Once)
      this.onGround = this.ground(0, true)
    }
    this.spotT = single(this.spotT - dt)
    this.zeroA()
    const G: V3 = [gr.x, gr.y, gr.z]
    const [gx, gy] = G
    const cell = this.onGround ? this.here() : this.chest()
    let st = this.state
    if (st !== AgentState.InHole && st !== AgentState.ClimbOut && st !== AgentState.Squished) {
      if (cell && cell.solid()) {
        this.y = single(cell.row << 5)
        return this.update(g, dt)
      }
      let skip = false
      if (this.state === AgentState.Fall) {
        if (!cell) skip = true
        else if (cell.typeId() === TileType.DugGrass && 32 < dist3(G, [this.x, this.y, this.z])) {
          // falls into a hole that Granny is not right by
          this.hole = cell as Grass
          this.hole.setAgent(this)
          this.state = AgentState.InHole
          this.holeT = 120
          this.y = single((this.hole.row + 1) * 32)
          this.setAnim('hold', PlayMode.Once)
        }
      }
      if (!skip && cell && cell.typeId() === TileType.AgentTrap && (cell as TrapCell).eat()) return false
    }
    if (this.state === AgentState.Idle || this.state === AgentState.Walk) this.think(dt, gr, G, cell)
    // the bog
    if (this.state !== AgentState.Bog) {
      if (this.lavaAhead(dt)) {
        this.state = AgentState.Bog
        this.vy = 0
        this.y = single((cellOf(ftol(this.y - 16)) + 1) * 32)
        this.setAnim('bog_die', PlayMode.Once)
      }
      const c = this.here()
      if (c && c.typeId() === TileType.Lava) {
        this.state = AgentState.Bog
        this.vy = 0
        this.y = single(c.row << 5)
        this.setAnim('bog_die', PlayMode.Once)
      }
    }
    // on or off a ladder within reach of her purse
    if (
      (this.state === AgentState.Ladder || this.state === AgentState.LadderOff) &&
      dist3([this.x, this.y, this.z], G) < 32 &&
      gr.state === GrannyState.PurseSwing
    ) {
      this.ax = 0
      this.vx = 0
      this.hit(gx)
    }
    if (this.state === AgentState.Ladder) this.climb(dt, gr, G)
    if (this.game.frozen) this.zeroA()
    // moving
    st = this.state
    if (st === AgentState.InHole) {
      // held in a hole: once its time is up, past the 21st level, it climbs out unless Granny stands on it
      this.holeT = single(this.holeT - dt)
      const onIt = this.col === cellOf(ftol(gx)) && cellOf(ftol(this.y - 48)) === cellOf(ftol(gy - 16))
      if (!onIt && this.holeT < 0 && 0x14 < this.game.level) {
        this.right = this.x < gx
        const ul = this.aboveLeft()
        if (ul && ul.solid()) this.right = true
        const ur = this.aboveRight()
        if (ur && ur.solid()) this.right = false
        this.hole!.setAgent(null)
        this.hole = null
        if (!ul || !ul.solid() || !ur || !ur.solid()) {
          this.state = AgentState.ClimbOut
          this.setAnim('climb_out', PlayMode.Once)
        } else if (this.state !== AgentState.Squished) {
          // walled in on both sides
          this.state = AgentState.Squished
          this.setAnim('squished', PlayMode.Once)
        }
      }
      this.zeroV()
      this.zeroA()
      this.x = single(this.mid)
    } else if (st === AgentState.PurseHit || st === AgentState.Shove || st === AgentState.Kick || st === AgentState.Squished) {
      this.zeroA()
      this.damp(dt)
      if (this.state === AgentState.Kick && gr.state !== GrannyState.Dead) {
        this.state = AgentState.Idle
        this.setAnim('idle', PlayMode.Once)
      }
    } else if (st === AgentState.Bog) {
      this.vy = 0
      this.zeroA()
      this.damp(dt, -0.15)
    } else if (st === AgentState.LadderOff || st === AgentState.ClimbOut) {
      this.zeroV()
      this.zeroA()
      this.x = single(this.mid)
    } else if (st === AgentState.Ladder) this.ladder(dt)
    else this.walk(dt, gx, gy)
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
    return this.animate(g, dt)
  }

  /* idle or walking: after Granny */
  private think(dt: number, gr: Granny, G: V3, cell: MapObject | null) {
    const [gx, gy] = G
    if (32 <= Math.abs(gy - this.y)) {
      // she is on another level: it walks on, turning back at a drop (judging the ground behind it, not ahead)
      if (64 < Math.abs(this.y - gy)) this.spotted = false
      const ahead = this.right ? this.belowRight() : this.belowLeft()
      const c = cellOf(ftol(this.x - dt * this.vx * 5 + (this.right ? -32 : 32)))
      const chest = this.map.cell(c, ftol((this.y - 16) * 0.03125))
      const foot = this.map.cell(c, ftol((this.y + 16) * 0.03125))
      const b = this.below()
      let onLadder = false
      if (b) {
        this.edge = !((!chest || !chest.solid()) && !!foot && foot.solid())
        onLadder = b.ladder()
      }
      if (!onLadder && (!ahead || ahead.typeId() === TileType.Lava) && !this.edge) this.right = !this.right
      this.ax = single((this.right ? 0.75 : -0.75) + this.ax)
    } else {
      // on her level: towards her, or (while she is being caught) on, turning at a drop
      this.thinkT = single(single(randUnit() * 300) + 100)
      const l = this.leftOf(12),
        r = this.rightOf(12)
      const br = this.belowRight(),
        bl = this.belowLeft()
      if (gr.state === GrannyState.Caught) {
        const ahead = this.right ? br : bl
        if (!ahead || ahead.typeId() === TileType.Lava) this.right = !this.right
        this.ax = single((this.right ? 0.75 : -0.75) + this.ax)
      } else {
        if (gx < this.x) {
          this.right = false
          if (!l || !l.solid()) this.ax = single(this.ax - 0.75)
        }
        if (this.x < gx) {
          this.right = true
          if (!r || !r.solid()) this.ax = single(this.ax + 0.75)
        }
      }
      if (32 <= Math.abs(gx - this.x) || gr.state !== GrannyState.PurseSwing) {
        if (Math.abs(gx - this.x) < 16) {
          if (gr.state === GrannyState.Dead) {
            this.state = AgentState.Kick
            this.setAnim('kick', PlayMode.Once)
          } else if (gr.state !== GrannyState.Caught && gr.onGround) this.shove(gr)
        }
      } else {
        // her purse
        this.ax = 0
        this.vx = gx <= this.x ? 10 : -10
        this.hit(gx)
      }
      if (!this.spotted) {
        if (this.spotT < 0) this.left.sfx('spotgranny')
        this.spotted = true
      }
      this.spotT = 450
    }
    // a ladder down or up towards her
    if (single(this.y + 8) < gy && this.ladderBelow()) {
      this.centre(4)
      this.state = AgentState.Ladder
    }
    if (gy < single(this.y - 8) && cell && cell.ladder()) {
      this.centre(4)
      this.state = AgentState.Ladder
    }
  }

  /* on a ladder: up or down to her level, then off the side towards her */
  private climb(dt: number, gr: Granny, G: V3) {
    const [gx, gy] = G
    if (single(this.y + 5) < gy) {
      this.ay = single(this.ay + 0.75)
      if (this.anim !== 'down_ladder') this.setAnim('down_ladder', PlayMode.Once)
    }
    if (gy < single(this.y - 5)) {
      this.ay = single(this.ay - 0.5)
      if (this.anim !== 'up_ladder') this.setAnim('up_ladder', PlayMode.Once)
    }
    if (Math.abs(gy - this.y) < 8) {
      const b = this.below()
      if (!b || !b.solid() || b.typeId() === TileType.Ladder) {
        const side = (toRight: boolean) => {
          const c = this.col + (toRight ? 1 : -1)
          const a = this.map.cell(c, cellOf(ftol(this.y - 20)))
          const f = this.map.cell(c, cellOf(ftol(this.y)))
          if (a === f || !a) {
            this.right = toRight
            if (!a || !a.solid()) {
              this.onGround = this.ground(dt, false)
              this.state = AgentState.LadderOff
              this.setAnim('ladder_side', PlayMode.Once)
            }
          } else this.ay = gy <= this.y ? -0.5 : 0.75
        }
        if (gx < this.x) side(false)
        if (this.x < gx) side(true)
      } else if (this.y < gy) this.ay = 0.75
    }
    if (dist3([this.x, this.y, this.z], G) < 16 && gr.state !== GrannyState.Caught && gr.state === GrannyState.Ladder)
      this.shove(gr)
  }

  /* the ladder's movement */
  private ladder(dt: number) {
    this.ax = single(single(this.mid - this.x) * single(0.05))
    this.accelerate(dt)
    this.damp(dt)
    if (this.vy <= 0) {
      if (0 <= this.vy) {
        // still: feels for the ground as if moving down
        this.vy = 1
        if (this.ground(dt, false)) {
          this.state = AgentState.Idle
          this.setAnim('idle', PlayMode.Once)
          this.y = single((cellOf(ftol(this.y - 16)) + 1) * 32)
        }
        this.vy = 0
      } else {
        this.y = single(single(this.vy + this.y) + 15)
        const c = this.here()
        if (!c || !c.ladder()) {
          this.setAnim('idle', PlayMode.Once)
          this.state = AgentState.Idle
          this.onGround = true
          const b = this.below()
          this.vy = 0
          if (b) this.y = single(b.row << 5)
        } else this.y = single(this.y - single(this.vy + 15))
      }
    } else {
      if (this.ground(dt, false)) {
        this.state = AgentState.Idle
        this.setAnim('idle', PlayMode.Once)
        this.vy = 0
        this.y = single(single((cellOf(ftol(this.y - 16)) + 1) * 32) - 1)
      }
      const c = this.here(),
        b = this.below()
      if ((!c || !c.ladder()) && (!b || !b.ladder())) {
        this.state = AgentState.Fall
        this.setAnim('fall', PlayMode.Once)
      }
    }
  }

  /* on the ground or falling */
  private walk(dt: number, gx: number, gy: number) {
    if (!this.onGround) {
      this.onGround = this.ground(dt, true)
      if (this.onGround) {
        this.setAnim('land', PlayMode.Once)
        this.state = AgentState.Land
        this.vy = 0
        this.y = single((cellOf(ftol(this.y)) + 1) * 32)
      }
    } else {
      this.onGround = this.ground(dt, true)
      if (!this.onGround) {
        this.state = AgentState.Fall
        this.setAnim('fall', PlayMode.Once)
      }
    }
    if (!this.onGround) {
      if (this.state === AgentState.Fall) {
        this.vx = 0
        this.ax = single(single(this.mid - this.x) * single(0.1))
      }
      this.ay = 2
      this.accelerate(dt)
      this.damp(dt)
      return
    }
    // now and then it stops where it is, sometimes turning about, while she is not near
    if (this.wanderT <= 0) {
      this.thinkT = single(this.thinkT - dt)
      if (this.thinkT < 0) this.wanderT = single(single(randUnit() + 1) * 30)
    } else {
      this.wanderT = single(this.wanderT - dt)
      if (Math.abs(gx - this.x) <= 32 || Math.abs(gy - this.y) <= 32) this.wanderT = 0
      else {
        this.zeroA()
        if (this.wanderT < 0 && !(randUnit() <= 0.9)) this.right = !this.right
      }
      if (this.wanderT < 0) this.thinkT = single(single(randUnit() * 300) + 100)
    }
    this.accelerate(dt)
    this.damp(dt)
    const b = this.below()
    if (b && b.solid()) this.y = single(b.row * 32)
    const st = this.state
    if (st !== AgentState.Idle && st !== AgentState.Walk) return
    if (dt * single(0.3) <= this.speed) {
      if (st !== AgentState.Walk) this.setAnim('walk', PlayMode.Once)
      this.state = AgentState.Walk
    } else {
      if (st !== AgentState.Idle) this.setAnim('idle', PlayMode.Once)
      this.state = AgentState.Idle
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

  /* the animation: only the side it faces moves on */
  private animate(g: CanvasRenderingContext2D, dt: number): boolean {
    let a = this.cur
    switch (this.state) {
      case AgentState.WarpIn:
        if (!a.advance(dt, false)) {
          this.state = AgentState.Idle
          a = this.setAnim('idle', PlayMode.Once)
        }
        break
      case AgentState.Land:
      case AgentState.Shove:
        if (!a.advance(dt, false)) {
          a = this.setAnim('idle', PlayMode.Once)
          this.state = AgentState.Idle
        }
        break
      case AgentState.Ladder:
        if (this.speed <= single(0.1)) break
      // falls through
      case AgentState.Idle:
      case AgentState.Walk:
      case AgentState.Fall:
      case AgentState.InHole:
      case AgentState.Kick:
        a.advance(dt, true)
        break
      case AgentState.LadderOff:
        if (a.advance(dt, false)) break
        this.x = single(this.right ? this.x + 32 : this.x - 32)
        {
          const c = this.here(),
            b = this.below()
          if (c && c.ladder()) {
            this.state = AgentState.Ladder
            a = this.setAnim('up_ladder', PlayMode.Once)
          } else if (b && b.solid()) {
            this.y = single(b.row * 32)
            a = this.setAnim('idle', PlayMode.Once)
            this.state = AgentState.Idle
            this.vy = 0
            this.onGround = true
          } else {
            this.state = AgentState.Fall
            a = this.setAnim('fall', PlayMode.Once)
            this.vy = single(dt + dt)
          }
        }
        break
      case AgentState.ClimbOut:
        if (!a.advance(dt, false)) {
          this.state = AgentState.Idle
          a = this.setAnim('idle', PlayMode.Once)
          this.onGround = true
          this.x = single(this.x + (this.right ? 32 : -32))
          this.y = single(this.y - 32)
        }
        break
      case AgentState.PurseHit:
      case AgentState.Squished:
      case AgentState.Bog:
        if (!a.advance(dt, false)) this.respawnT = 300
        break
    }
    a.draw(g, ftol(this.x), ftol(this.y))
    return true
  }
}
