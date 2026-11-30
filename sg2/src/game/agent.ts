/* The agents (vtable 0x487550, ctor 0x401000, init 0x4011d0, update 0x4016a0, squished 0x4015e0; actor kind 3 0x403e70)
   and the super agents (vtable 0x488c08, init 0x4487b0: the same, but faster (+0xda4 1.05 for 0.75), on the monkey bars
   (slot 3 0x4477f0), back at a super agent respawn point; kind 4 0x4477e0). Their states (+0xd74):
     0 warping in      4 landing           8 climbing out of a hole   0xe shoving Granny over     0x11 on the bars
     1 idle            5 on a ladder       9 hit by her purse, or     0xf kicking her (dead)      0x12 along the bars
     2 walking         6 off a ladder        blown up                 0x10 sinking in the bog
     3 falling         7 held in a hole    0xb squished
   Each frame an agent looks for a way to Granny through the map's cells (0x441e60) and makes for the next cell of it; with
   none it wanders its level. Dead (9, 0xb, 0x10) they come back after 300 ticks at a random respawn point. Past the 21st
   level of the set they climb back out of holes. A second agent walking or climbing into a cell stops the one there, next frame (Game+0x1c). */
import type { XNode } from '../xml.ts'
import { child, textOf } from '../xml.ts'
import type { Img } from '../archive.ts'
import { Animator } from './anim.ts'
import { Body } from './body.ts'
import { ftol, cellOf, rand, randUnit, single } from './float.ts'
import type { Effect, GameMap, MapObject } from './map.ts'
import type { Granny } from './granny.ts'
import type { LandTile } from './tiles.ts'
import { Sparkle } from './effects.ts'
import { ActorKind, AgentState, GrannyState, Move, PlayMode, TileType } from './codes.ts'

type V3 = [number, number, number]

export type ActorGame = {
  map: GameMap
  /** DAT_004a1168: Granny, once made */
  granny: Granny | null
  /** Game+0x498: the animals stand still and their clocks stop */
  frozen: boolean
  /** Game+0x4c8: the level's place in the set */
  level: number
  /** 0x4147a0 + 0x411060 */
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3): void
  /** Game+0x1c: the agent first in each cell this frame (cleared each frame) */
  cells: (Agent | null)[]
  fx: { white: Img }
  addSparkle(e: Effect): void
}

/** an AgentTrap cell (0x444fe0): an open trap eats an agent in it by its name */
type TrapCell = MapObject & { eat(name: string): boolean }

const dist3 = (a: V3, b: V3) => Math.sqrt((a[2] - b[2]) ** 2 + (a[1] - b[1]) ** 2 + (a[0] - b[0]) ** 2)
const speedOf = (b: Body) => Math.sqrt(b.vz * b.vz + b.vy * b.vy + b.vx * b.vx)

export class Agent extends Body {
  /** +0xd64: a super agent */
  readonly superAgent: boolean
  private spotT = 450 // +0xd68: counts down while it does not see Granny on its level
  left!: Animator // +0xd6c
  rightAnim!: Animator // +0xd70
  state = AgentState.WarpIn // +0xd74
  /** +0xd78: behind it the way is blocked, or there is no floor (left as the allocation finds it: taken as false) */
  private edge = false
  private wanderT = 0 // +0xd7c
  private respawnT = -1 // +0xd80
  private thinkT = 0 // +0xd84
  private holeT = 0 // +0xd88
  private hole: LandTile | null = null // +0xd8c
  private spotted = false // +0xd94
  anim = '' // +0xd98
  /** +0xda0: the bars it dropped from, not caught again till it leaves them */
  private lastBars: MapObject | null = null
  private pace: number // +0xda4
  private deathMsg = '' // +0xda8: <granny_dead_msg>
  private name = '' // +0xdb0: <name>, for the traps
  private bubbleT = 0 // +0xdb8
  private spawn!: MapObject // +0xdbc (a super agent's +0xdc0)
  /** +0x33: another agent got to its cell first this frame */
  blocked = false
  /** 0x442770 / 0x441e60: per cell, how it is reached (a Move) and from
      where (after the search, along the way found: where to go next) */
  private mode = new Int32Array(280)
  private link = new Int32Array(560).fill(-1)
  constructor(
    private game: ActorGame,
    superAgent: boolean,
  ) {
    super()
    this.superAgent = superAgent
    this.pace = superAgent ? single(1.05) : single(0.75)
  }
  protected get map() {
    return this.game.map
  }

  /** 0x4011d0 / 0x4487b0 */
  static async make(game: ActorGame, n: XNode, spawn: MapObject, superAgent = false) {
    const a = new Agent(game, superAgent)
    const an = child(n, 'animator')!
    a.left = await Animator.make(child(an, 'art_left')!, child(an, 'animations')!, child(n, 'sfx'), true)
    a.rightAnim = await Animator.make(child(an, 'art_right')!, child(an, 'animations')!, null, false)
    a.name = n.attrs.name ?? textOf(child(n, 'name'))
    a.right = 0.5 < randUnit()
    a.state = AgentState.WarpIn
    a.spotT = 450
    a.setAnim('warpin', PlayMode.Silent)
    ;[a.x, a.y, a.z] = spawn.spawnPoint()
    a.vx = a.vy = a.vz = 0
    a.onGround = a.ground(0, true)
    a.wanderT = 0
    a.respawnT = -1
    a.spotted = false
    a.spawn = spawn
    a.thinkT = single(randUnit() * 300)
    a.deathMsg = textOf(child(n, 'granny_dead_msg'))
    a.lastBars = null
    return a
  }
  /** 0x403e70 / 0x4477e0 */
  kind() {
    return this.superAgent ? ActorKind.SuperAgent : ActorKind.Agent
  }
  /** slot 3 (0x403e40 / 0x4477f0): takes the monkey bars */
  private get bars() {
    return this.superAgent
  }
  private get cur() {
    return this.right ? this.rightAnim : this.left
  }
  /** 0x4014d0: plays an animation on both sides */
  setAnim(name: string, mode: PlayMode) {
    this.left.play(name, mode)
    this.rightAnim.play(name, mode)
    this.anim = name
    return this.cur
  }
  /** 0x4015e0: the hole it was held in filled in */
  squish() {
    if (this.state !== AgentState.Squished) {
      this.state = AgentState.Squished
      this.setAnim('squished', PlayMode.Once)
    }
  }
  /** slot 4 (0x401620 / 0x448ab0): still, at a random respawn point of its kind (rand() % n), or its own spawn */
  private respawn() {
    const l = this.superAgent ? this.map.superRespawns : this.map.respawns
    const p = l.length ? l[rand() % l.length] : null
    this.ax = this.ay = this.az = 0
    this.vx = this.vy = this.vz = 0
    ;[this.x, this.y, this.z] = (p ?? this.spawn).spawnPoint()
  }
  /** slot 5 (0x403cc0): she is caught, the page to say its <granny_dead_msg> */
  private catchHer(gr: Granny) {
    gr.caught(this, this.deathMsg, '', '')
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
        vy = single(ry / n)
        vz = 0 // 0 / the length
      }
      this.game.animEffect(false, 'smoke_puff', [single(single(gx + this.x) * 0.5), this.y, 0], [vx, vy, vz], [0, 0, 0])
    }
  }
  /** friction: of what is below (`c`), or 0.3 (`k`: its own factor); at most all of the velocity */
  private slow(dt: number, c: MapObject | null, k = -0.3) {
    let f = c ? -single(c.friction() * dt) : single(dt * single(k))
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

  /** 0x441e60: a breadth-first search through the cells from its own to (tx, ty)'s, walking (left, right, off an edge),
      falling, on ladders (up, down) and, for a super agent, along the bars. Found: each cell on the way links to the next. */
  private pathTo(tx: number, ty: number, start: Move) {
    const map = this.map
    this.mode.fill(Move.None)
    this.link.fill(-1)
    const sc = cellOf(ftol(this.x)),
      sr = cellOf(ftol(this.y - 16)),
      tc = cellOf(ftol(tx)),
      tr = cellOf(ftol(ty - 16))
    if (sc < 0 || tc < 0 || sr < 0 || tr < 0 || 19 < sc || 19 < tc || 13 < sr || 13 < tr) return false
    const empty = (o: MapObject | null) => !o || (!o.solid(null, false) && !o.ladder())
    const isBars = (o: MapObject | null) => !!o && o.typeId() === TileType.MonkeyBars
    const dn = map.cell(sc, sr + 1),
      hr = map.cell(sc, sr)
    const hereEmpty = empty(hr),
      downEmpty = empty(dn)
    let m = start
    if (hereEmpty && downEmpty) m = Move.Fall
    else if (m === Move.Ladder && ((dn && dn.solid(null, false)) || hereEmpty)) m = Move.Walk
    if (this.bars && isBars(hr)) m = Move.Bars
    const idx = (c: number, r: number) => r + c * 14
    const set = (i: number, c: number, r: number) => {
      this.link[i * 2] = c
      this.link[i * 2 + 1] = r
    }
    this.mode[idx(sc, sr)] = m
    set(idx(sc, sr), sc, sr)
    const q: number[] = [sc, sr]
    let found = false
    while (q.length >= 2) {
      const c = q[0],
        r = q[1]
      if (c === tc && r === tr) {
        found = true
        break
      }
      const L = map.cell(c - 1, r),
        R = map.cell(c + 1, r),
        DL = map.cell(c - 1, r + 1),
        DR = map.cell(c + 1, r + 1),
        D = map.cell(c, r + 1),
        DD = map.cell(c, r + 2),
        H = map.cell(c, r),
        U = map.cell(c, r - 1)
      q.splice(0, 2)
      const i = idx(c, r)
      const mi = this.mode[i]
      if (mi === Move.Walk || mi === Move.Ladder || mi === Move.Bars) {
        // sideways: onto ground (1), off an edge (2), onto the bars (4)
        const side = (n: number, S: MapObject | null, DS: MapObject | null) => {
          const j = i + n * 14
          q.push(c + n, r)
          const noFloor =
            !DS ||
            (!DS.solidish() &&
              !DS.ladder() &&
              (this.bars || sr !== tr || DS.typeId() !== TileType.Lava || !S || S.typeId() !== TileType.MonkeyBars))
          if (noFloor) this.mode[j] = this.bars && S && S.typeId() === TileType.MonkeyBars ? Move.Bars : Move.Fall
          else this.mode[j] = Move.Walk
          set(j, c, r)
        }
        if (
          0 <= c - 1 &&
          this.mode[i - 14] === Move.None &&
          (!L || !L.solid(null, false) || (this.bars && L.typeId() === TileType.MonkeyBars))
        )
          side(-1, L, DL)
        if (
          c + 1 < 20 &&
          this.mode[i + 14] === Move.None &&
          (!R || !R.solid(null, false) || (this.bars && R.typeId() === TileType.MonkeyBars))
        )
          side(1, R, DR)
      }
      const mi2 = this.mode[i]
      if (mi2 === Move.Walk || mi2 === Move.Ladder) {
        // up a ladder
        if (0 <= r - 1 && this.mode[i - 1] === Move.None && H && H.ladder()) {
          q.push(c, r - 1)
          if (!U || (!U.solid(null, false) && !U.ladder())) this.mode[i - 1] = Move.Walk
          else if (U.ladder()) this.mode[i - 1] = Move.Ladder
          set(i - 1, c, r)
        }
        // down a ladder
        if (
          r + 1 < 14 &&
          this.mode[i + 1] === Move.None &&
          ((H && H.ladder()) || (D && D.ladder())) &&
          (!D || !D.solid(null, false))
        ) {
          if (!DD || (!DD.solid(null, false) && !DD.ladder())) this.mode[i + 1] = Move.Fall
          else this.mode[i + 1] = DD.solid(null, false) ? Move.Walk : Move.Ladder
          if (this.mode[i + 1] !== Move.None) {
            q.push(c, r + 1)
            set(i + 1, c, r)
          }
        }
      }
      // off the bars, down
      if (this.mode[i] === Move.Bars && r + 1 < 14 && this.mode[i + 1] === Move.None) {
        if (D && D.typeId() === TileType.MonkeyBars) this.mode[i + 1] = Move.Bars
        else if (D && D.ladder()) this.mode[i + 1] = Move.Ladder
        else if (!DD || (!DD.solid(null, false) && !DD.ladder())) {
          if (!D || (!D.solid(null, false) && !D.ladder())) this.mode[i + 1] = Move.Fall
        } else this.mode[i + 1] = Move.Walk
        if (this.mode[i + 1] !== Move.None) {
          q.push(c, r + 1)
          set(i + 1, c, r)
        }
      }
      // falling
      if (
        this.mode[i] === Move.Fall &&
        r + 1 < 14 &&
        this.mode[i + 1] === Move.None &&
        (!D || (!D.solid(null, false) && !D.ladder()))
      ) {
        q.push(c, r + 1)
        if (this.bars && D && D.typeId() === TileType.MonkeyBars) this.mode[i + 1] = Move.Bars
        else if (!DD) this.mode[i + 1] = Move.Fall
        else if (DD.solid(null, false)) this.mode[i + 1] = Move.Walk
        else this.mode[i + 1] = DD.ladder() ? Move.Ladder : Move.Fall
        set(i + 1, c, r)
      }
    }
    if (!found) return false
    // the links turned round: from its cell on along the way
    let cc = tc,
      cr = tr
    let pc = this.link[idx(tc, tr) * 2],
      pr = this.link[idx(tc, tr) * 2 + 1]
    while (cc !== sc || cr !== sr) {
      const j = idx(pc, pr)
      const nc = this.link[j * 2],
        nr = this.link[j * 2 + 1]
      set(j, cc, cr)
      cc = pc
      cr = pr
      pc = nc
      pr = nr
    }
    return true
  }

  /** 0x4016a0: false to be taken off the map (no Granny, or eaten by a trap) */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.inWater = false
    let sink = 0
    const gr = this.game.granny
    if (!gr) return false
    if (this.blasted) {
      this.state = AgentState.PurseHit
      this.y = 500
      this.blasted = false
      return true
    }
    if (this.here() !== this.lastBars) this.lastBars = null
    // dead: back after a while at a respawn point (not drawn till then)
    if (0 < this.respawnT) {
      if (!this.game.frozen) this.respawnT = single(this.respawnT - dt)
      if (!(this.respawnT < 0)) return true
      this.respawn()
      this.state = AgentState.WarpIn
      this.setAnim('warpin', PlayMode.Once)
      this.onGround = this.ground(0, true)
    }
    this.spotT = single(this.spotT - dt)
    this.ax = this.ay = this.az = 0
    const G: V3 = [gr.x, gr.y, gr.z]
    let cell = this.onGround ? this.here() : this.chest()
    cell?.slot12()
    const under = this.map.cell(cellOf(ftol(this.x)), cellOf(ftol(this.y) - 0x1f) + 1)
    this.inWater = false
    under?.stoodOn(this)
    if (this.inWater) sink = 3
    const st0 = this.state
    if (st0 !== AgentState.InHole && st0 !== AgentState.ClimbOut && st0 !== AgentState.Squished) {
      if (cell && cell.solid(null, false)) {
        this.y = single(cell.row << 5)
        return this.update(g, dt)
      }
      if (this.state === AgentState.Fall && cell) {
        const t = cell.typeId()
        if ((t === TileType.DugGrass || t === TileType.DugWater) && 32 < dist3(G, this.pos)) {
          this.hole = cell as LandTile
          this.hole.setAgent(this)
          this.state = AgentState.InHole
          this.holeT = 120
          this.y = single((this.hole.row + 1) * 32)
          this.setAnim('hold', PlayMode.Once)
        }
      }
      if (cell && cell.typeId() === TileType.AgentTrap && (cell as TrapCell).eat(this.name)) return false
    }
    const found = this.pathTo(gr.x, gr.y, this.state === AgentState.Ladder ? Move.Ladder : Move.Walk)
    let tx = 0,
      ty = 0
    if (found) {
      const i = ftol(single(this.y - 16) * single(0.03125)) + ftol(this.x * single(0.03125)) * 14
      tx = single(this.link[i * 2] * 32 + 16)
      ty = single(single(this.link[i * 2 + 1] + 1) * 32)
    }
    const s1 = this.state
    if (s1 === AgentState.Idle || s1 === AgentState.Walk || s1 === AgentState.BarsIdle || s1 === AgentState.BarsWalk) {
      cell = this.chase(dt, gr, G, found, tx, ty, cell)
    }
    // the bog
    if (this.state !== AgentState.Bog) {
      if (!(this.bars && cell && cell.typeId() === TileType.MonkeyBars) && this.lavaAhead(dt)) {
        this.state = AgentState.Bog
        this.vy = 0
        this.y = single((cellOf(ftol(this.y - 16)) + 1) * 32)
        this.setAnim('bog_die', PlayMode.Once)
      }
      cell = this.here()
      if (cell && cell.typeId() === TileType.Lava) {
        this.state = AgentState.Bog
        this.vy = 0
        this.y = single(cell.row << 5)
        this.setAnim('bog_die', PlayMode.Once)
      }
    }
    // her purse, on a ladder
    if (
      (this.state === AgentState.Ladder || this.state === AgentState.LadderOff) &&
      dist3(this.pos, G) < 32 &&
      gr.state === GrannyState.PurseSwing
    ) {
      this.ax = 0
      this.vx = 0
      this.state = AgentState.PurseHit
      this.setAnim('die', PlayMode.Once)
      this.puffs(G[0])
    }
    if (this.state === AgentState.Ladder) this.onLadder(dt, gr, G, found, tx, ty)
    if (this.game.frozen) this.ax = this.ay = this.az = 0
    this.physics(dt, gr, G, cell, () => (sink = 0))
    // another agent got to its cell first: it stops
    if (this.blocked) {
      const s = this.state
      if (
        s === AgentState.Idle ||
        s === AgentState.Walk ||
        s === AgentState.BarsIdle ||
        s === AgentState.BarsWalk ||
        s === AgentState.Ladder
      ) {
        this.vx = this.vy = 0
        this.ax = this.ay = 0
        this.state = AgentState.Idle
        this.setAnim('idle', PlayMode.Once)
      }
    }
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
      this.state = AgentState.PurseHit
    }
    const a = this.animate(dt)
    // the cells: the first agent in each this frame; one walking or climbing into it after is stopped next frame
    const c = cellOf(ftol(this.x)),
      r = cellOf(ftol(this.y))
    if (0 <= c && c < 20 && 0 <= r && r < 14) {
      const i = r + c * 14
      const first = this.game.cells[i]
      if (!first) this.game.cells[i] = this
      else {
        const s = this.state
        if (
          s === AgentState.Idle ||
          s === AgentState.Walk ||
          s === AgentState.BarsIdle ||
          s === AgentState.BarsWalk ||
          s === AgentState.Ladder
        )
          first.blocked = true
      }
    }
    this.blocked = false
    // in water, bubbles as it moves
    this.bubbleT = single(this.bubbleT - dt)
    if (this.inWater && this.bubbleT < 0 && single(0.1) < speedOf(this)) {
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
      const rr = randUnit()
      this.bubbleT = single(rr + rr)
    }
    a.draw(g, ftol(this.x), ftol(this.y) + sink)
    return true
  }

  /* after Granny along the way found; at her (she is shoved, or kicked once dead), away from her purse; without a way, it
     wanders */
  private chase(dt: number, gr: Granny, G: V3, found: boolean, tx: number, ty: number, cell: MapObject | null) {
    this.thinkT = single(single(randUnit() * 300) + 100)
    const L = this.leftOf(0xc),
      R = this.rightOf(0xc)
    if (found && gr.state !== GrannyState.Caught) {
      if (tx < this.x) {
        this.right = false
        if (!(L && L.solid(null, false) && (!this.bars || L.typeId() !== TileType.MonkeyBars)))
          this.ax = single(this.ax - this.pace)
      }
      if (this.x < tx) {
        this.right = true
        if (!(R && R.solid(null, false) && (!this.bars || R.typeId() !== TileType.MonkeyBars)))
          this.ax = single(this.pace + this.ax)
      }
      if ((this.state === AgentState.BarsIdle || this.state === AgentState.BarsWalk) && this.y < ty) {
        // off the bars, down
        const b = this.below()
        if (b && b.ladder()) this.state = AgentState.Ladder
        else if (!b || (!b.solid(null, false) && !b.ladder())) {
          this.state = AgentState.Fall
          this.onGround = false
          this.vx = 0
          this.setAnim('fall', PlayMode.Once)
        }
        this.lastBars = this.here()
      }
      if (single(this.y + 8) < ty && this.ladderBelow()) {
        this.centre(4)
        this.state = AgentState.Ladder
      }
      if (ty < single(this.y - 8) && cell && cell.ladder()) {
        this.centre(4)
        this.state = AgentState.Ladder
      }
    }
    if (Math.abs(G[1] - this.y) < 32) {
      const d = Math.abs(G[0] - this.x)
      if (32 <= d || gr.state !== GrannyState.PurseSwing) {
        if (d < 16) {
          if (gr.state === GrannyState.Dead) {
            this.state = AgentState.Kick
            this.setAnim('kick', PlayMode.Once)
          } else if (gr.state !== GrannyState.Caught && gr.onGround) {
            this.state = AgentState.Shove
            this.setAnim('shove', PlayMode.Once)
            this.ax = this.ay = this.az = 0
            this.catchHer(gr)
          }
        }
      } else {
        // her purse
        this.ax = 0
        this.vx = G[0] <= this.x ? 10 : -10
        this.state = AgentState.PurseHit
        this.setAnim('die', PlayMode.Once)
        this.puffs(G[0])
      }
      if (!this.spotted) {
        if (this.spotT < 0) this.left.sfx('spotgranny')
        this.spotted = true
      }
      this.spotT = 450
    }
    if (!found) {
      if (64 < Math.abs(this.y - G[1])) this.spotted = false
      this.wander(dt)
    }
    return cell
  }

  /* no way to her: along its level while there is floor ahead; at an edge it turns back, or stops when it cannot */
  private wander(dt: number) {
    const toRight = this.right
    const below2 = toRight ? this.belowRight() : this.belowLeft()
    const side = toRight ? this.rightOf(0xc) : this.leftOf(0xc)
    const bx = single(single(this.x - single(single(dt * this.vx) * 5)) + (toRight ? -32 : 32))
    const behind = this.map.cell(cellOf(ftol(bx)), ftol(single(this.y - 16) * single(0.03125))),
      behindLow = this.map.cell(cellOf(ftol(bx)), ftol(single(this.y + 16) * single(0.03125)))
    const b = this.below()
    const move = () => (this.ax = single((this.right ? this.pace : -this.pace) + this.ax))
    if (b) {
      this.edge = !!(behind && behind.solid(null, false)) || !(behindLow && behindLow.solid(null, false))
      if (b.ladder()) return move()
    }
    if ((below2 && below2.typeId() !== TileType.Lava) || (this.bars && side && side.typeId() === TileType.MonkeyBars))
      return move()
    if (!this.edge) {
      this.right = !this.right
      return move()
    }
    if (this.state === AgentState.Idle) return move()
    this.state = AgentState.Idle
    this.setAnim('idle', PlayMode.Once)
  }

  /* on a ladder: up or down the way found, off its side at the right height; shoving her over on it */
  private onLadder(dt: number, gr: Granny, G: V3, found: boolean, tx: number, ty: number) {
    if (found) {
      if (single(this.y + 5) < ty) {
        this.ay = single(this.ay + 0.75)
        if (this.anim !== 'down_ladder') this.setAnim('down_ladder', PlayMode.Once)
      }
      if (ty < single(this.y - 5)) {
        this.ay = single(this.ay - 0.5)
        if (this.anim !== 'up_ladder') this.setAnim('up_ladder', PlayMode.Once)
      }
      const b = this.below(),
        h = this.here()
      if (b && b.solid(this.pos, false) && b.typeId() !== TileType.Ladder) {
        if (this.y < ty) this.ay = single(0.75)
      } else if (h && (h.ladder() || h.solid(null, false))) {
        const tcol = ftol(tx * single(0.03125)),
          col = ftol(this.x * single(0.03125))
        const side = (toRight: boolean) => {
          const c = this.col + (toRight ? 1 : -1)
          const a = this.map.cell(c, cellOf(ftol(this.y - 30))),
            f = this.map.cell(c, cellOf(ftol(this.y - 2)))
          if (a !== f) return
          this.right = toRight
          if (a && a.solid(null, false)) return
          this.onGround = this.ground(dt, false)
          this.state = AgentState.LadderOff
          this.setAnim('ladder_side', PlayMode.Once)
        }
        if (tcol < col) side(false)
        if (ftol(this.x * single(0.03125)) < tcol) side(true)
      } else if (ty < this.y) this.ay = single(-0.5)
    }
    if (dist3(this.pos, G) < 16 && gr.state !== GrannyState.Caught && gr.state === GrannyState.Ladder) {
      this.state = AgentState.Shove
      this.setAnim('shove', PlayMode.Once)
      this.ax = this.ay = this.az = 0
      this.catchHer(gr)
    }
  }

  private physics(dt: number, gr: Granny, G: V3, cell: MapObject | null, dry: () => void) {
    const st = this.state
    if (st === AgentState.InHole) {
      // held in a hole: past the 21st level it climbs out (not with Granny standing over it), unless both sides above
      // are solid (then it is squashed)
      this.holeT = single(this.holeT - dt)
      const same = cellOf(ftol(this.x)) === cellOf(ftol(G[0])) && cellOf(ftol(this.y - 48)) === cellOf(ftol(G[1] - 16))
      if (!same && this.holeT < 0 && 0x14 < this.game.level) {
        this.right = this.x < G[0]
        const ul = this.aboveLeft()
        if (ul && ul.solid(null, false)) this.right = true
        const ur = this.aboveRight()
        if (ur && ur.solid(null, false)) this.right = false
        this.hole?.setAgent(null)
        this.hole = null
        if (ul && ul.solid(null, false) && ur && ur.solid(null, false)) {
          if (this.state !== AgentState.Squished) {
            this.state = AgentState.Squished
            this.setAnim('squished', PlayMode.Once)
          }
        } else {
          this.state = AgentState.ClimbOut
          this.setAnim('climb_out', PlayMode.Once)
        }
      }
      this.vx = this.vy = this.vz = 0
      this.ax = this.ay = this.az = 0
      this.x = single(this.mid)
      return
    }
    if (st === AgentState.PurseHit || st === AgentState.Shove || st === AgentState.Kick || st === AgentState.Squished) {
      this.ax = this.ay = this.az = 0
      this.slow(dt, this.below())
      if (this.state === AgentState.Kick && gr.state !== GrannyState.Dead) {
        this.state = AgentState.Idle
        this.setAnim('idle', PlayMode.Once)
      }
      return
    }
    if (st === AgentState.Bog) {
      this.vy = 0
      this.ax = this.ay = this.az = 0
      this.slow(dt, null, -0.15)
      return
    }
    if (st === AgentState.LadderOff || st === AgentState.ClimbOut) {
      this.vx = this.vy = this.vz = 0
      this.ax = this.ay = this.az = 0
      this.x = single(this.mid)
      return
    }
    if (st === AgentState.Ladder) return this.climb(dt)
    // walking, falling, the bars
    let onBars = false
    if (!this.bars || !cell || cell.typeId() !== TileType.MonkeyBars || cell === this.lastBars) {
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
    } else {
      this.onGround = true
      onBars = true
      dry()
    }
    if (!this.onGround) {
      if (this.state === AgentState.Fall) {
        this.vx = 0
        this.ax = single(single(this.mid - this.x) * single(0.1))
      }
      this.ay = this.game.frozen ? 0 : 2
      this.accel(dt)
      this.slow(dt, null)
      return
    }
    // now and then it stops and turns
    if (this.wanderT <= 0) {
      this.thinkT = single(this.thinkT - dt)
      if (this.thinkT < 0) this.wanderT = single(single(randUnit() + 1) * 30)
    } else {
      this.wanderT = single(this.wanderT - dt)
      if (Math.abs(G[0] - this.x) <= 32 || Math.abs(G[1] - this.y) <= 32) this.wanderT = 0
      else {
        this.ax = this.ay = this.az = 0
        if (this.wanderT < 0 && !(randUnit() <= 0.9)) this.right = !this.right
      }
      if (this.wanderT < 0) this.thinkT = single(single(randUnit() * 300) + 100)
    }
    const b = this.below()
    this.accel(dt)
    this.slow(dt, onBars ? null : b)
    if (b && b.solid(null, false)) this.y = single(b.row * 32)
    const s = this.state
    if (
      s !== AgentState.Idle &&
      s !== AgentState.Walk &&
      s !== AgentState.BarsIdle &&
      s !== AgentState.BarsWalk &&
      s !== AgentState.Fall
    )
      return
    const f = b ? b.friction() : single(0.3)
    let speed = speedOf(this)
    if (!(this.bars && cell && cell.typeId() === TileType.MonkeyBars)) {
      if (single(f * dt) <= speed) {
        if (s !== AgentState.Walk) this.setAnim('walk', PlayMode.Once)
        this.state = AgentState.Walk
      } else {
        if (s !== AgentState.Idle) this.setAnim('idle', PlayMode.Once)
        this.state = AgentState.Idle
      }
    } else {
      if (s === AgentState.Fall) {
        this.vy = 0
        speed = 0
        this.y = single(single(cell.row + 1) * 32)
      }
      if (speed < single(cell.friction() * dt)) {
        if (this.state !== AgentState.BarsIdle) this.setAnim('bars_idle', PlayMode.Once)
        this.y = single(single(cell.row + 1) * 32)
        this.state = AgentState.BarsIdle
      } else if (this.state !== AgentState.BarsWalk) {
        this.setAnim('bars_walk', PlayMode.Once)
        this.state = AgentState.BarsWalk
        this.y = single(single(cell.row + 1) * 32)
      }
    }
    // a wall turns it back
    if (this.vx <= 0) {
      if (this.vx < 0) {
        const c = this.leftOf(12)
        if (c && c.solid(this.pos, true) && single(this.x + this.vx) < c.col * 32 + 0x2a) {
          this.vx = 0
          this.ax = 0
          this.right = !this.right
          this.x = single(c.col * 32 + 42)
        }
      }
    } else {
      const c = this.rightOf(12)
      if (c && c.solid(this.pos, true) && c.col * 32 - 10 < single(this.x + this.vx)) {
        this.vx = 0
        this.ax = 0
        this.right = !this.right
        this.x = single(c.col * 32 - 10)
      }
    }
  }

  /* on a ladder (state 5) */
  private climb(dt: number) {
    this.ax = single(single(this.mid - this.x) * single(0.05))
    this.accel(dt)
    this.slow(dt, null)
    if (0 < this.vy) {
      // down: onto the ground, or off its end
      if (this.ground(dt, false)) {
        this.state = AgentState.Idle
        this.setAnim('idle', PlayMode.Once)
        this.vy = 0
        this.y = single(single(single(cellOf(ftol(this.y - 16)) + 1) * 32) - 1)
      }
      const h = this.here(),
        b = this.below()
      if ((!h || !h.ladder()) && (!b || !b.ladder())) {
        this.state = AgentState.Fall
        this.setAnim('fall', PlayMode.Once)
      }
    } else if (0 <= this.vy) {
      this.vy = 1
      if (this.ground(dt, false)) {
        this.state = AgentState.Idle
        this.setAnim('idle', PlayMode.Once)
        this.y = single(single(cellOf(ftol(this.y - 16)) + 1) * 32)
      }
      this.vy = 0
    } else {
      // up: at the top once no ladder is under its middle (a ceiling stops it)
      this.y = single(single(this.vy + this.y) + 15)
      const h = this.here()
      const above = this.map.cell(this.col, cellOf(ftol(this.y) - 0xd) - 1)
      if (h && h.ladder() && !(above && above.solid(null, false))) {
        this.y = single(this.y - single(this.vy + 15))
        return
      }
      if (!h || !h.ladder()) {
        this.setAnim('idle', PlayMode.Once)
        this.state = AgentState.Idle
        this.onGround = true
      }
      const b = this.below()
      if (b) {
        if (!h || !h.ladder()) {
          this.vy = 0
          this.y = single(b.row << 5)
        } else {
          const d = single(this.vy + 15)
          this.vy = 0
          this.y = single(this.y - d)
        }
      }
    }
  }

  private animate(dt: number) {
    let a = this.cur
    switch (this.state) {
      case AgentState.WarpIn:
        if (!a.advance(dt, false)) {
          this.onGround = this.ground(0, true)
          if (!this.onGround) {
            this.state = AgentState.Fall
            a = this.setAnim('fall', PlayMode.Once)
          } else {
            this.state = AgentState.Idle
            a = this.setAnim('idle', PlayMode.Once)
          }
        }
        break
      case AgentState.Idle:
      case AgentState.Walk:
      case AgentState.Fall:
      case AgentState.InHole:
      case AgentState.Kick:
      case AgentState.BarsIdle:
      case AgentState.BarsWalk:
        a.advance(dt, true)
        break
      case AgentState.Land:
      case AgentState.Shove:
        if (!a.advance(dt, false)) {
          a = this.setAnim('idle', PlayMode.Once)
          this.state = AgentState.Idle
        }
        break
      case AgentState.Ladder:
        if (single(0.1) < speedOf(this)) a.advance(dt, true)
        break
      case AgentState.LadderOff:
        if (!a.advance(dt, false)) {
          this.x = single(this.right ? this.x + 32 : this.x - 32)
          const h = this.here(),
            b = this.below()
          if (!h || !h.ladder()) {
            if (b && b.solid(null, false)) {
              this.y = single(b.row * 32)
              a = this.setAnim('idle', PlayMode.Once)
              this.state = AgentState.Idle
              this.vy = 0
              this.onGround = true
              break
            }
            this.state = AgentState.Fall
            a = this.setAnim('fall', PlayMode.Once)
            this.vy = single(dt + dt)
          } else {
            this.state = AgentState.Ladder
            a = this.setAnim('up_ladder', PlayMode.Once)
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
    }
    return a
  }
}
