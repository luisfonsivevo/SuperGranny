/* Enemies: the generic Agent class (vtable "Agent", 50 slots) and SuperAgent (the bulldog), ported from prog.exe.
   Every walking enemy shares Agent; a kind overrides only a few slots (see notes). Stats, art and sounds come from the level
   skin in the archive (/levelskin/<skin>/superagent ...). Where the decompiled code was unclear and not yet settled from the
   assembly, a comment says so. */
import { single, ftol, cellOf, rand } from './float.ts'
import { AnimSet } from './anim.ts'
import { Character, type Grandma } from './actors.ts'
import type { GameMap, MapObject, LandTile, GameObject } from './world.ts'
import type { Rect } from './geom.ts'
import { vector } from './fx.ts'
import { ActorKind, AgentMode, CharState, CrumbleState, GrannySub, Item, Move, TileType } from './codes.ts'

const COLS = 20,
  ROWS = 14

export type AgentDef = {
  set: string
  sound?: string
  walk: number
  run?: number
  climbDown: number
  climbUp: number
  msg: string
  name?: string
}

export class Agent extends Character {
  /** slot 13 0x402610 (every agent: dogs, poodles, monkeys, robots too): the character's rect (0x46b2e0) 1 px shorter at the top */
  getRect(): Rect {
    const r = super.getRect()
    return { x: r.x, y: single(r.y + 1.0), w: r.w, h: single(r.h - 1.0) }
  }
  mode = AgentMode.Normal // +0xe14
  respawnT = single(-1) // +0xe20
  unusedClock = single(450) // +0xe0c
  spotted = false // +0xe34
  bumped = false // +0x92
  killed = false // +0x91
  randOnce = false // +0xe55
  found = false // +0xe54: the last chase found a route
  inCage = false // +0xe57
  eaten = false // +0xe56: eaten by a killer tomato (slot 45 0x4025b0): its next update removes it from the game
  spawn: MapObject
  hole: LandTile | null = null
  def: AgentDef
  /* pathfinder tables (0x46a000 clears them) */
  moves = new Uint8Array(COLS * ROWS) // +0x960: per cell, the Move it is reached by
  link = new Int16Array(COLS * ROWS * 2)

  constructor(spawn: MapObject, def: AgentDef) {
    super()
    this.spawn = spawn
    this.def = def
  }
  /** Agent init 0x401770: sets from the definition, walk 0.75 (constant), climb speeds, random facing, warp-in at the spawn,
      climbs (+0x2b), does not report touches (+0x31 = 0), +0x30. `ownInit`: a class whose own init (slot 0) does not call this
      one and draws only the facing's rand(), not the second one for +0xe24 */
  init(map: GameMap, ownInit = false) {
    const s = this.game.data.sets[this.def.set]
    this.left = new AnimSet(
      s.anims,
      s.left.map(k => this.game.img(k)),
      true,
      s.sound,
    ) // +0xde0 art_left, flipped, with the sounds
    this.right = new AnimSet(
      s.anims,
      s.right.map(k => this.game.img(k)),
      false,
    ) // +0xde4 art_right
    this.walk = single(0.75)
    this.climbDown = single(this.def.climbDown)
    this.climbUp = single(this.def.climbUp)
    this.unusedClock = single(450)
    this.facing = 0.5 < rand() / 32767
    this.state = CharState.WarpIn
    this.setAnim('warpin')
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.setMap(map)
    if (!ownInit) rand() // +0xe24 = rand * 300 (a timer the bulldog does not use)
    this.respawnT = single(-1)
    this.canClimb = true
    this.reportsTouches = false
    this.canLeaveLadderSideways = true
  }
  touch(o: GameObject) {
    o.touchedByAgent?.(this)
  }

  /* ---------------- pathfinding 0x46a110 ---------------- */
  private cell(c: number, r: number) {
    return this.map!.col.cell(c, r)
  }
  /** slot 0x94: the solid flag (+0x2d) */
  private solid(o: MapObject | null) {
    return !!o && o.solidQ()
  }
  /** slot 0x98 (LandTile 0x445580): solid, or a dug hole / tile types 200, 201, 204 -- a hole still counts as floor for routes */
  private floor(o: MapObject | null) {
    return !!o && o.floorQ()
  }
  private ladder(o: MapObject | null) {
    return !!o && o.isLadder
  }
  private barsAt(o: MapObject | null) {
    return !!o && this.usesMonkeyBars && o.typeId() === TileType.MonkeyBars
  }
  /** a diagonal floor counts as missing when it is not solid, not a ladder, and the rect inside it (x,y + 3*dt, w,h - 6*dt) is free
      (asm 0x46a4f0..0x46a572: the same cell for the solid and ladder tests; the rect's start is passed) */
  private noFloor(d: MapObject | null) {
    if (!d) return true
    const R = d.getRect(),
      k = this.lastDt
    const inset = { x: single(R.x + k * 3), y: single(R.y + k * 3), w: single(R.w - k * 6), h: single(R.h - k * 6) }
    return !this.floor(d) && !this.ladder(d) && this.map!.col.isFree(inset, true) // asm 0x46a561: push 1 (the start-cell check pushes 0)
  }
  findPath(tx: number, ty: number, startType: Move): boolean {
    this.moves.fill(0)
    this.link.fill(-1)
    // asm 0x46a126..: cells from x and (y - 16), truncated then >> 5 (cellOf), for both the agent and the target
    const sc = cellOf(ftol(this.x)),
      sr = cellOf(ftol(single(this.y - 16.0))),
      gc = cellOf(ftol(tx)),
      gr = cellOf(ftol(single(ty - 16.0)))
    if (sc < 0 || sr < 0 || gc < 0 || gr < 0 || sc > 19 || sr > 13 || gc > 19 || gr > 13) return false
    const below = this.cell(sc, sr + 1),
      here = this.cell(sc, sr)
    const hereOpen = !here || (!this.solid(here) && !this.ladder(here))
    let belowOpen = !below || (!this.floor(below) && !this.ladder(below)) // the floor below uses slot 0x98
    if (belowOpen) belowOpen = this.map!.col.isFree({ x: sc * 32 + 1, y: sr * 32 + 33, w: 30, h: 30 })
    let st = startType
    if (hereOpen && belowOpen) st = Move.Fall
    else if (st === Move.Ladder && ((below && (this.floor(below) || this.ladder(below))) || hereOpen)) st = Move.Walk
    if (this.usesMonkeyBars && here && here.typeId() === TileType.MonkeyBars) st = Move.Bars
    const idx = (c: number, r: number) => r + c * ROWS
    this.moves[idx(sc, sr)] = st
    const q: number[] = [sc, sr]
    const add = (c: number, r: number, from: number, t: Move) => {
      this.moves[idx(c, r)] = t
      this.link[idx(c, r) * 2] = (from % 0x10000) >> 8
      this.link[idx(c, r) * 2 + 1] = from & 0xff
      q.push(c, r)
    }
    let found = false
    while (q.length) {
      const c = q.shift()!,
        r = q.shift()!
      if (c === gc && r === gr) {
        found = true
        break
      }
      const me = (c << 8) | r,
        t = this.moves[idx(c, r)]
      const L = this.cell(c - 1, r),
        R = this.cell(c + 1, r),
        DL = this.cell(c - 1, r + 1),
        DR = this.cell(c + 1, r + 1)
      const D = this.cell(c, r + 1),
        DD = this.cell(c, r + 2),
        H = this.cell(c, r),
        U = this.cell(c, r - 1)
      if (t === Move.Walk || t === Move.Ladder || t === Move.Bars) {
        for (const [nc, side, diag] of [
          [c - 1, L, DL],
          [c + 1, R, DR],
        ] as [number, MapObject | null, MapObject | null][]) {
          if (nc < 0 || nc > 19 || this.moves[idx(nc, r)]) continue
          if (side && this.solid(side) && !this.barsAt(side) && !this.ladder(side)) continue
          let mt: Move = Move.Walk
          let open = this.noFloor(diag)
          if (!open && r === gr && diag?.typeId() === TileType.Lava && side?.typeId() === TileType.MonkeyBars) open = true
          if (open) {
            if (this.barsAt(side)) mt = Move.Bars
            else if (this.canClimb && this.ladder(side)) mt = Move.Ladder
            else if (this.plansFalls) mt = Move.Fall
            else continue
          }
          add(nc, r, me, mt)
        }
      }
      if (t === Move.Walk || t === Move.Ladder) {
        if (r - 1 >= 0 && !this.moves[idx(c, r - 1)] && this.ladder(H) && this.canClimb) {
          const UU = U
          add(c, r - 1, me, !UU || (!this.solid(UU) && !this.ladder(UU)) ? Move.Walk : Move.Ladder)
        }
        if (r + 1 < ROWS && !this.moves[idx(c, r + 1)] && (this.ladder(H) || this.ladder(D)) && !this.solid(D)) {
          let mt: Move = Move.None
          if (!DD || (!this.solid(DD) && !this.ladder(DD))) mt = Move.Fall
          else if (this.solid(DD)) mt = Move.Walk
          else if (this.canClimb) mt = Move.Ladder
          if (mt) add(c, r + 1, me, mt)
        }
      }
      if (t === Move.Bars && r + 1 < ROWS && !this.moves[idx(c, r + 1)]) {
        let mt: Move = Move.None
        if (D && D.typeId() === TileType.MonkeyBars) mt = Move.Bars
        else if (D && this.ladder(D)) mt = Move.Ladder
        else if (DD && this.solid(DD)) mt = Move.Walk
        else if (!D || !this.solid(D)) mt = Move.Fall
        if (mt) add(c, r + 1, me, mt)
      }
      if (t === Move.Fall && r + 1 < ROWS && !this.moves[idx(c, r + 1)] && (!D || (!this.solid(D) && !this.ladder(D)))) {
        let mt: Move = Move.Fall
        if (this.usesMonkeyBars && D && D.typeId() === TileType.MonkeyBars) mt = Move.Bars
        else if (DD && this.solid(DD)) mt = Move.Walk
        else if (DD && this.ladder(DD)) mt = Move.Ladder
        add(c, r + 1, me, mt)
      }
    }
    if (!found) return false
    // reverse the chain so each cell points at the next one toward the target
    let c = gc,
      r = gr,
      nextC = gc,
      nextR = gr
    while (c !== sc || r !== sr) {
      const i = idx(c, r),
        pc = this.link[i * 2],
        pr = this.link[i * 2 + 1]
      this.link[i * 2] = nextC
      this.link[i * 2 + 1] = nextR
      nextC = c
      nextR = r
      c = pc
      r = pr
    }
    this.link[idx(sc, sr) * 2] = nextC
    this.link[idx(sc, sr) * 2 + 1] = nextR
    return true
  }

  /* ---------------- readInput 0x401a50 (chase) / 0x4026b0 (wander) ---------------- */
  readInput() {
    this.inL = false
    this.inR = false
    this.inU = false
    this.inD = false
    // 0x469ec0: the cell it stands in (x, y - 16) has a cage on it (+0x44): it stands still (+0xe57)
    const here = this.map!.col.cell(Math.trunc(ftol(this.x) / 32), Math.trunc((ftol(this.y) - 16) / 32))
    if (here && here.caged >= 0) {
      this.setState(CharState.Idle)
      this.inCage = true
      return
    }
    this.inCage = false
    const gr = this.game.granny
    if (!gr) return
    let ok = false
    const d = Math.sqrt((gr.x - this.x) ** 2 + (gr.y - this.y) ** 2 + (gr.z - this.z) ** 2)
    if (16 < single(d)) ok = this.findPath(gr.x, gr.y, this.state === CharState.Ladder ? Move.Ladder : Move.Walk)
    this.found = ok // +0xe54
    if (this.mode === AgentMode.InHole) return
    if (!ok) {
      this.wander()
      return
    }
    // asm 0x401b69..: own cell = (ftol(x * 0.03125), ftol((y - 16) * 0.03125)); next cell's target point = (col*32 + 16, row*32 + 32)
    const sc = ftol(single(this.x * 0.03125)),
      sr = ftol(single(single(this.y - 16.0) * 0.03125)),
      i = sr + sc * ROWS
    const nx = single(this.link[i * 2] * 32 + 16),
      ny = single(this.link[i * 2 + 1] * 32 + 32)
    if (ny > this.y + 1.0) this.inD = true
    else if (ny < this.y - 1.0) this.inU = true
    if (this.state !== CharState.Ladder || (!this.inD && !this.inU)) {
      if (nx > this.x) this.inR = true
      else if (nx < this.x) this.inL = true
    }
  }
  /** 0x4026b0 wander: on a ladder, head toward Granny's height; otherwise walk the way it faces, turning (for this frame only)
      when that way is blocked and the other is not */
  wander() {
    const gr = this.game.granny!
    if (this.state === CharState.Ladder) {
      if (this.y <= gr.y) this.inD = true
      else this.inU = true
      return
    }
    const canGo = (right: boolean) => this.canGo(right)
    if (!canGo(this.facing)) {
      if (!canGo(!this.facing)) return
      this.facing = !this.facing
      return
    }
    if (this.facing) this.inR = true
    else this.inL = true
  }

  /** 0x401cb0 canGo: the rect one width ahead (y + 1, h - 4) is free and either the same rect one height lower is not (a floor)
      or the cell below-ahead is a ladder; or it uses monkey bars and the cell 12 px ahead is bars. Going left, nothing within
      12 px of the left edge counts as bars. */
  canGo(right: boolean): boolean {
    const R = this.getRect()
    const aheadY = single(R.y + 1.0),
      aheadH = single(R.h - 4.0)
    const ax = right ? single(R.x + R.w) : single(R.x - R.w)
    const A = { x: ax, y: aheadY, w: R.w, h: aheadH }
    const B = { x: ax, y: single(aheadH + aheadY), w: R.w, h: aheadH }
    const col = this.map!.col
    const cellAt = (d: number, below: boolean) => {
      const r = Math.trunc((ftol(this.y) - 16) / 32) + (below ? 1 : 0)
      return col.cell(Math.trunc(ftol(right ? this.x + d : this.x - d) / 32), r)
    }
    const below = cellAt(ftol(R.w), true)
    let ahead = cellAt(12, false)
    if (!right && !(0 < single(this.x - 12.0))) ahead = null
    if (col.isFree(A)) {
      if (!col.isFree(B)) return true
      if (below && below.isLadder) return true
    }
    return this.usesMonkeyBars && !!ahead && ahead.typeId() === TileType.MonkeyBars
  }

  /* ---------------- slots ---------------- */
  /** the map's respawn points for this kind: Agent uses map+0x4dc, filled by 0x448670 with typeId 12 tiles (AgentRespawn) */
  respawnPoints(): MapObject[] {
    return this.map!.objects.filter(o => o.typeId() === TileType.AgentRespawn)
  }
  /** slot 47 (Agent 0x4019b0 / SuperAgent 0x4721a0): velocity and acceleration cleared, then a random respawn point
      (rand() % count, 0x448170 / 0x4481a0) or, when the map has none, the agent's own spawn */
  respawn() {
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.ax = 0
    this.ay = 0
    this.az = 0
    const pts = this.respawnPoints()
    const at = pts.length ? pts[rand() % pts.length] : this.spawn
    const p = at.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
  }
  /** slot 49: after the warp-in (Agent 0x4016d0: nothing) */
  warpedIn() {}
  /** slot 31 0x402400: fell into a dug hole -> held there, centred, "hold" */
  trapIn(tile: LandTile) {
    tile.setOccupant(this)
    const R = tile.getRect()
    this.x = single(R.w * 0.5 + R.x)
    this.y = (tile.row + 1) * 32
    this.hole = tile
    this.state = CharState.Action
    this.mode = AgentMode.InHole
    this.setAnim('hold')
  }
  /** slot 44 0x403230: the hole refilled on it */
  squish() {
    if (this.mode === AgentMode.Squished) return
    this.state = CharState.Action
    this.mode = AgentMode.Squished
    this.setAnim('squished')
    this.collidesWithSolids = false
    this.reportsTouches = false
    if (!this.randOnce) {
      this.randOnce = true
      rand()
    }
  }
  /** slot 46 0x4022c0 */
  canKill() {
    return !(
      this.state === CharState.WarpIn ||
      this.state === CharState.Die ||
      this.state === CharState.Dead ||
      this.mode === AgentMode.InHole ||
      this.mode === AgentMode.Squished
    )
  }
  /** slot 29 0x4024b0 -> slot 48 0x4022f0: Granny touched it; within 6 px of her height it catches her */
  touchedByGranny(g: GameObject) {
    if (this.mode === AgentMode.DogBone) return
    const gr = g as Grandma
    if (this.canKill() && Math.abs(this.y - gr.y) < 6) gr.caught(this, this.def.msg)
  }
  /** 0x4023c0: Granny caught -> "shove" */
  shove() {
    this.state = CharState.Action
    this.mode = AgentMode.Shove
    this.setAnim('shove')
  }
  /** slot 4: the kind the bomb's blast (0x414360) looks for */
  kind() {
    return ActorKind.Agent
  }
  /** slot 30 0x4025c0: a falling crate lands on it ("bog_die", no longer solid, colliding or touched) */
  crushed() {
    this.state = CharState.Action
    this.mode = AgentMode.Bog
    this.setAnim('bog_die')
    this.isSolid = false
    this.collidesWithSolids = false
    this.reportsTouches = false
  }
  /** slot 24 0x46c110: sinking in the bog */
  bogged(_t: LandTile) {
    this.setState(CharState.Bog)
  }
  /** 0x4024d0: a "bang" over it */
  bang() {
    this.game.animEffect('bang', vector(this.x, single(this.y - 5.0), this.z), vector(), vector())
  }
  /** slot 23 0x403010: knocked out by Granny (her pan, or the bag's throwable): "die"; swung at with the pan (sub 7) it flies
      off instead, 12 px/tick away from her and up, "fall" + "long_fall", with a bang; the whistle (sub 10) shows a cat fight */
  whacked(by: GameObject) {
    if (this.state === CharState.Die || this.state === CharState.Dead) return
    const gr = by as Grandma
    this.mode = AgentMode.Normal
    this.setState(CharState.Die)
    this.reportsTouches = false
    if (gr.sub === GrannySub.Whistle)
      this.game.animEffect('catfight', vector(single(this.x - 32.0), single(this.y - 32.0), 0), vector(), vector())
    if (gr.sub === GrannySub.PanSwing) {
      this.state = CharState.Action
      this.mode = AgentMode.Flung
      this.setAnim('fall')
      if (this.left?.sound) this.game.sfxFrom(this.left.sound, 'long_fall')
      this.vx = gr.x < this.x ? single(12) : single(-12)
      this.vy = single(-12)
      if (!this.randOnce) {
        this.randOnce = true
        rand()
      }
      this.bang()
    }
    if (gr.item === Item.Atom) this.bang()
  }

  boneT = single(150) // +0xe60: its spotlight while the bone is new
  /** slot 3 0x402250: during the bone's spotlight it is drawn again over the dimmed screen */
  drawOverSpotlight(g: CanvasRenderingContext2D) {
    if (!this.game.power.bone || !(0 < this.boneT) || this.state === CharState.WarpIn) return
    this.facingSet().draw(g, ftol(this.x), ftol(this.y))
  }

  /* ---------------- update 0x402b80 ---------------- */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    // 0x402b80: once eaten it returns false (0x402bbb: xor al, al), so Game::update takes it off the game's list and deletes it;
    // then (with Granny on the map) a bomb's blast (+0x91) puts it at y 620, dead
    this.dampX = 0
    this.dampY = 0
    if (this.eaten) return false
    if (this.state !== CharState.Action) this.mode = AgentMode.Normal
    if (!this.game.granny) return true
    if (this.killed) {
      this.state = CharState.Die
      this.killed = false
      this.y = single(620)
      return true
    }
    const walking =
      this.state === CharState.Idle ||
      this.state === CharState.Walk ||
      this.state === CharState.BarsIdle ||
      this.state === CharState.BarsWalk ||
      this.state === CharState.Ladder
    if (this.bumped && walking) {
      this.vx = 0
      this.vy = 0
      this.ax = 0
      this.ay = 0
      this.setState(CharState.Idle)
    }
    if (this.state === CharState.Die && !this.randOnce) {
      this.randOnce = true
      rand()
    }
    if (0 < this.respawnT) {
      if (!this.game.enemiesFrozen) this.respawnT = single(this.respawnT - dt)
      if (0 < this.respawnT) return true
      this.respawn()
      this.state = CharState.WarpIn
      this.setAnim('warpin')
      this.collidesWithSolids = true
      this.reportsTouches = true
    }
    this.unusedClock = single(this.unusedClock - dt)
    this.ax = 0
    this.ay = 0
    this.az = 0
    if (
      this.mode !== AgentMode.InHole &&
      this.mode !== AgentMode.Squished &&
      this.mode !== AgentMode.Bog &&
      this.mode !== AgentMode.Flung
    ) {
      this.charUpdate(dt)
      if (this.game.enemiesFrozen) {
        this.ax = 0
        this.vx = 0
      } // game+0x4a0: enemies do not move
      this.integrate(dt)
    }
    // one agent per cell (game+0x24 grid); a second walking one bumps the first
    const c = cellOf(ftol(this.x)),
      r = cellOf(ftol(this.y))
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) {
      const i = r + c * ROWS,
        first = this.game.agentGrid[i]
      if (!first) this.game.agentGrid[i] = this
      else if (walking) first.bumped = true
    }
    this.bumped = false
    const gr = this.game.granny
    if (gr) {
      const dy = Math.abs(this.y - gr.y)
      if (dy < 16 && this.mode !== AgentMode.Flung && this.mode !== AgentMode.Bog) {
        if (!this.spotted) {
          if (this.left?.sound) this.game.sfxFrom(this.left.sound, 'spotgranny')
          this.spotted = true
        }
      } else if (32 < dy) this.spotted = false
    }
    if (this.mode === AgentMode.Flung) {
      this.vy = single(1.5 * dt + this.vy)
      this.x = single(this.vx * dt + this.x)
      this.y = single(this.y + dt * this.vy)
      if (680 < this.x || this.x < -40 || 500 < this.y) this.respawnT = single(300)
    }
    if (!this.draw(g, dt)) this.respawnT = single(300)
    // 0x402e5x: with the bone out, the screen dims for this agent's 150 ticks
    if (this.state !== CharState.WarpIn && this.game.power.bone) {
      this.game.dimOn()
      this.boneT = single(this.boneT - dt)
      if (this.boneT < 0) this.game.dimOff()
    }
    return true
  }

  /* ---------------- draw 0x401df0 ---------------- */
  draw(g: CanvasRenderingContext2D, dt: number): boolean {
    const set = this.facingSet()
    if (this.mode === AgentMode.Normal) {
      if (this.state !== CharState.WarpIn) return this.charDraw(g, dt)
      if (!this.advance(dt, false)) {
        if (this.game.power.bone) {
          // the shop's Dog Bone (DAT_004ef708): it sits ("idle", mode 10) and a bone drops on it from the top of the screen
          // in 100 ticks (an animeffect of the 0x528 list, timed 100)
          this.state = CharState.Action
          this.mode = AgentMode.DogBone
          this.setAnim('idle')
          this.game.animEffect('bone', vector(this.x, 0, 0), vector(0, single(this.y / 100.0), 0), vector(), 100, true)
        } else this.state = CharState.Free
        this.warpedIn()
        this.reportsTouches = true
      } else if (0 < dt && 0.9 < rand() / 32767) {
        const px = single(single(single((rand() / 32767) * 32.0) - 16.0) + this.x)
        const ay = single((rand() / 32767) * -0.1)
        this.game.animEffect('smoke_up', vector(px, this.y, this.z), vector(0, -0.5, 0), vector(0, ay, 0))
      }
      set.draw(g, ftol(this.x), ftol(this.y))
      return true
    }
    switch (this.mode) {
      case AgentMode.InHole:
      case AgentMode.Flung:
        this.advance(dt, true)
        break
      case AgentMode.Squished:
        if (!this.advance(dt, false)) this.respawnT = single(300)
        break
      case AgentMode.Shove:
        if (!this.advance(dt, false)) this.state = CharState.Free
        break
      case AgentMode.Bog:
        this.advance(dt, false)
        break
      case AgentMode.DogBone:
        this.advance(dt, true)
        break
    }
    set.draw(g, ftol(this.x), ftol(this.y))
    return true
  }
}

/** SuperAgent (the bulldog): Agent with slots 0, 1, 4, 34, 47, 49 replaced (4 and 34 are empty in both). */
export class SuperAgent extends Agent {
  /** slot 4 0x44bbe0 */
  kind() {
    return ActorKind.SuperAgent
  }
  /** SuperAgent ctor 0x471f20: as Agent, but walk = walk_speed * 0.75 (asm 0x472009 / 0x472162), reports touches (+0x31),
      uses monkey bars (+0x2e) */
  init(map: GameMap) {
    super.init(map)
    this.walk = single(this.def.walk * 0.75)
    this.reportsTouches = true
    this.usesMonkeyBars = true
  }
  /** slot 47 picker 0x4481a0: the map's bulldog respawn tiles (SuperAgentRespawn, type 14, map+0x4e8) */
  respawnPoints(): MapObject[] {
    return this.map!.objects.filter(o => o.type === TileType.SuperAgentRespawn)
  }
  /** slot 49 0x472240: the one-time "/tips/tips/bulldog" tip */
  warpedIn() {
    this.game.showTipOnce('/tips/tips/bulldog')
  }
}

/** Dog (vtable 0x4c4d8c, ctor 0x408000, init 0x408040 from tiles.txt <10><spawn>): no ladders, bars or route drops; runs at
    run_speed * 0.75 while it has a route to Granny at her height, else walks at walk_speed * 0.75 ("walk_idle") and wanders */
export class Dog extends Agent {
  /** slot 4 0x408020 */
  kind() {
    return ActorKind.Dog
  }
  init(map: GameMap) {
    super.init(map)
    this.walk = single((this.def.run ?? 1) * 0.75)
    this.spotted = false
    this.collidesWithSolids = true
    this.canClimb = false
    this.usesMonkeyBars = false
    this.canLeaveLadderSideways = false
    this.reportsTouches = true
    this.plansFalls = false
  }
  /** slot 35 0x408270 */
  readInput() {
    this.walk = single((this.def.run ?? 1) * 0.75)
    this.walkAnim = 'walk'
    super.readInput()
    const gr = this.game.granny
    if (!(this.found && gr && !(16 < Math.abs(this.y - gr.y)))) {
      this.inR = false
      this.inL = false
      this.walk = single(this.def.walk * 0.75)
      this.walkAnim = 'walk_idle'
      this.wander()
    }
    this.inU = false
    this.inD = false
  }
  /** slot 47 0x408320: back to its own spawn point (velocity kept) */
  respawn() {
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
  }
  /** slot 49 0x408350 */
  warpedIn() {
    this.game.showTipOnce('/tips/tips/dog')
  }
}

/** DemonPoodle (vtable 0x4c4f94, ctor 0x408a60, init 0x408a90 from tiles.txt <104><spawn>): a chaser like the bulldog at
    walk_speed * 0.75, climbing. Its demon eyes (slot 3 0x408cd0) are drawn only with the lights off (game+0x4e0 != 1), which no
    pirate level has. */
export class DemonPoodle extends Agent {
  /** slot 0 0x408a90 (its own init: one rand(), for the facing) */
  init(map: GameMap) {
    super.init(map, true)
    this.walk = single(this.def.walk * 0.75)
    this.collidesWithSolids = true
    this.canClimb = true
    this.usesMonkeyBars = false
    this.canLeaveLadderSideways = true
    this.reportsTouches = true
  }
  /** slot 47 picker 0x448200: the poodle respawn tiles (108, map+0x500), else its own spawn; velocity and acceleration cleared */
  respawnPoints(): MapObject[] {
    return this.map!.objects.filter(o => o.type === TileType.DemonPoodleRespawn)
  }
  /** slot 49 0x408e30 */
  warpedIn() {
    this.game.showTipOnce('/tips/tips/demon_poodle')
  }
  /** slot 3 0x408cd0: with the lights off, its eyes (demon_eyes at (x - 16, y - 32)) when Granny is over 127 away and it is out */
  drawOverSpotlight(g: CanvasRenderingContext2D) {
    super.drawOverSpotlight(g)
    const gr = this.game.granny
    if (this.game.lights === 1 || !gr || !this.game.images.has('demon_eyes')) return
    const d = single(Math.sqrt((this.y - gr.y) ** 2 + (this.x - gr.x) ** 2 + (this.z - gr.z) ** 2))
    if (127 < d && !(0 < this.respawnT)) g.drawImage(this.game.img('demon_eyes').el, ftol(this.x - 16.0), ftol(this.y - 32.0))
  }
}

/** SkeletonPoodle (tile 106 SkeletonPoodleSpawn, vtable 0x4c50b4, ctor 0x408ea0, init 0x408ed0 from tiles.txt <106><spawn>): an
    agent that does not die. Knocked out (slot 23 0x4090b0) or buried by a refilled hole (slot 44 0x4092b0) it falls apart
    ("crumbling", then "crumbled") and pulls itself together again where it is; meanwhile it cannot catch Granny (slot 46
    0x409280). It reads no speeds and no message from the data: walk 1.2 (0x4c517c) and the Character's climb speeds. */
export class SkeletonPoodle extends Agent {
  crumble = CrumbleState.Whole // +0xe68
  /** slot 0 0x408ed0: the art (left with the sounds), a random facing, the warp-in at its spawn, at rest; walk 1.2; climbs,
      no bars, does not leave ladders sideways, reports touches. Nothing else of Agent's init (0x401770): its respawn clock
      +0xe20 is never set (the Character's +0xe0c / +0xe24 neither) */
  init(map: GameMap) {
    const s = this.game.data.sets[this.def.set]
    this.left = new AnimSet(
      s.anims,
      s.left.map(k => this.game.img(k)),
      true,
      s.sound,
    )
    this.right = new AnimSet(
      s.anims,
      s.right.map(k => this.game.img(k)),
      false,
    )
    this.facing = 0.5 < rand() / 32767
    this.state = CharState.WarpIn
    this.setAnim('warpin')
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.setMap(map) // the spawn's slot 15 (0x44f810), before the init
    this.onGround = false // slot 32 (0, 1) -> +0xddc: no contacts yet
    this.walk = single(1.2)
    this.collidesWithSolids = true
    this.canClimb = true
    this.usesMonkeyBars = false
    this.canLeaveLadderSideways = false
    this.reportsTouches = true
  }
  /** slot 2 0x409250: out of state 1 it is whole again, then Agent's update */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    if (this.state !== CharState.Action) this.crumble = CrumbleState.Whole
    return super.update(g, dt)
  }
  /** 0x4092b0 / 0x4090b0: "crumbling"; the first time, rand() % 4 + 1 calls of an empty function (0x402b50) */
  private fallApart() {
    this.state = CharState.Action
    this.crumble = CrumbleState.Crumbling
    this.setAnim('crumbling')
    if (!this.randOnce) {
      this.randOnce = true
      rand()
    }
  }
  /** slot 23 0x4090b0: knocked out by Granny -- it falls apart instead (not while dying or already in pieces) */
  whacked(_by: GameObject) {
    if (
      this.state === CharState.Die ||
      this.state === CharState.Dead ||
      this.crumble === CrumbleState.Crumbling ||
      this.crumble === CrumbleState.Crumbled
    )
      return
    this.fallApart()
  }
  /** slot 44 0x4092b0: the hole refilled on it */
  squish() {
    this.fallApart()
  }
  /** slot 46 0x409280 */
  canKill() {
    return super.canKill() && this.crumble !== CrumbleState.Crumbled && this.crumble !== CrumbleState.Crumbling
  }
  /** slot 47 0x409080: back to its own spawn point (velocity kept) */
  respawn() {
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
  }
  /** slot 38 0x409160: in pieces, only the facing's animation runs, once: "crumbling" then "crumbled", then state 0 and
      setState(CharState.Idle) */
  draw(g: CanvasRenderingContext2D, dt: number): boolean {
    if (this.crumble === CrumbleState.Whole) return super.draw(g, dt)
    const set = this.facingSet()
    if (this.crumble === CrumbleState.Crumbling) {
      if (!set.advance(dt, false)) {
        this.crumble = CrumbleState.Crumbled
        this.setAnim('crumbled')
      }
    } else if (this.crumble === CrumbleState.Crumbled) {
      if (!set.advance(dt, false)) {
        this.state = CharState.Free
        this.setState(CharState.Idle)
      }
    }
    set.draw(g, ftol(this.x), ftol(this.y))
    return true
  }
}
