/* The enemies: Enemy (BaseCharacter's kind; MiB, Masked, DemonMouse its templates) and its own kinds, their AI
   (AISY ENEM: AIFollowerChunk, its think 0x429320 and path search 0x428760), and what knocks them out (KnockOutFX,
   Throwable).
   - An enemy warps in (its "warp_in", or a gfx/fx/warp_in.ani FxAnim), frozen for 2 seconds; it follows the granny
     played (with two players the nearer one): its AI is aimed at her each update, and with a path to her it warns her
     once (its WARN sprite "warn_granny", "<name>_wander") when within 175 of her. Touching her from the ground (within
     15 of her middle, while she is not protected) it kicks her (KICK; "attack").
   - KICK (a throwable, the whistle) knocks it down ("die"; then 0x42a660), BANG (the purse, the atom) knocks it out
     (KnockOutFX), BLOW and BURY get rid of it; gone, it is back where it started 15 seconds later (0x42a6f0),
     warping in again. HOLD holds it still (a cage tutorial's BMOE). */
import { GameObject } from '../engine/objects.ts'
import type { Chunk } from '../engine/objects.ts'
import {
  SpriteRenderChunk,
  PositionChunk,
  MessageSystem,
  type CollisionChunk,
  type Vec,
  type Receiver,
} from '../engine/systems.ts'
import { animSet, loadedSet } from '../engine/anim.ts'
import { play as playSound, isPlaying, rand } from '../engine/sound.ts'
import { BaseCharacter, AICatChunk } from './character.ts'
import { GameObj, BaseMovable } from './objects.ts'
import { AIChunk, AISystem } from './physics.ts'
import { spawn } from './powerups.ts'
import type { Effect } from './powerups.ts'
import type { LevelSystem } from './levelsystem.ts'
import { AIFlag, AttackStep, Facing, Move } from './codes.ts'

const f = Math.fround
const W = 32,
  H = 32

/* the path search's tables (DAT_00530710: how each cell is reached; DAT_00530db8: each cell's parent, after the
   search each cell of the path its next one; DAT_00531b00: the queue) */
const how = new Int32Array(425)
const parent = new Int32Array(850)
const ix = (x: number, y: number) => x * 17 + y

/** AIFollowerChunk (ctor 0x44da10): follows its target (+0x2c, +0x30) by the cells' map */
export class AIFollowerChunk extends AIChunk {
  wx = -1 // +0x24: the waypoint
  wy = 0 // +0x28
  tx = 0 // +0x2c
  ty = 0 // +0x30
  found = false // +0x34: a path to the target
  ai(): AISystem {
    return this.sys as AISystem
  }
  private ch() {
    return this.obj as BaseCharacter
  }
  private send(code: string) {
    this.ch().message(code, 0)
  }
  /** 0x429320 */
  override think(_dt: number) {
    const ch = this.ch()
    const p = ch.pos()!
    const x = p.x,
      y = p.y
    let L = false,
      R = false,
      U = false,
      D = false
    const mode = ch.ladderWas === null ? (ch.landedWas ? Move.Walk : Move.Fall) : Move.Climb
    this.found = this.path(this.tx, this.ty, mode)
    const left = () => {
      if (ch.ladderWas === null || ch.landedWas || !ch.lL) this.send('LEFT')
    }
    const right = () => {
      if (ch.ladderWas === null || ch.landedWas || !ch.lR) this.send('RGHT')
    }
    if (!this.found) {
      const w = this.wander()
      L = w.L
      R = w.R
      U = w.U
      D = w.D
      this.wx = -1
      if (L) left()
      if (R) right()
    } else {
      const dx = f(x - this.wx),
        dy = f(y - this.wy)
      const d = f(Math.sqrt(f(dy * dy + dx * dx)))
      if (d < 8 || this.wx < 0) {
        const c = ix(Math.trunc(x / W), Math.trunc(y / H))
        this.wx = f((parent[c * 2] + 0.5) * W)
        this.wy = f((parent[c * 2 + 1] + 0.5) * H)
      }
      if (y + 8 < this.wy) D = true
      else if (this.wy < y - 8) U = true
      const horizontal = () => {
        if (x + 2 < this.wx) right()
        else if (this.wx < x - 2) left()
      }
      if (ch.ladderWas === null) horizontal()
      else if (!D && !U) horizontal()
    }
    if (U) this.send('  UP')
    if (D) this.send('DOWN')
  }
  /** 0x4265d0: no path: on a ladder, up or down to the target's height (up while the ladder goes on up); else on
      along the ground while it may (0x426460), else turned round */
  private wander() {
    const ch = this.ch()
    const p = ch.pos()!
    const out = { L: false, R: false, U: false, D: false }
    if (ch.ladderWas !== null && !ch.landedWas) {
      const lc = ch.ladderWas.coli()!
      if (p.y <= this.ty) out.D = true
      else if ((lc.ai & AIFlag.DownOnly) === 0) {
        out.U = true
        return out
      }
    }
    if (!out.U && !out.D) {
      if (this.canStep(p.facing !== Facing.Left)) {
        if (p.facing === Facing.Left) out.L = true
        else out.R = true
        return out
      }
      if (!this.canStep(p.facing === Facing.Left)) return out
      p.facing = p.facing === Facing.Left ? Facing.Right : Facing.Left
    }
    return out
  }
  /** 0x426460: the cell beside it, that way, can be walked into (not a wall unless a ladder, not dangerous, ground
      under it), or hung from */
  private canStep(right: boolean) {
    const ch = this.ch()
    const p = ch.pos()!,
      c = ch.coli()!
    const s = this.ai()
    const x = Math.trunc(p.x / W) + (right ? 1 : -1),
      y = Math.trunc(p.y / H)
    const side = s.at(x, y),
      below = s.at(x, y + 1)
    const ground = (below & AIFlag.WalkOn) !== 0 && (below & AIFlag.Dangerous) === 0
    return (
      (((side & AIFlag.WalkOn) === 0 || (side & AIFlag.Climb) !== 0) && (side & AIFlag.Dangerous) === 0 && ground) ||
      ((side & AIFlag.Monkey) !== 0 && c.canMonkeyWalk)
    )
  }
  /** 0x428760: breadth first over the cells from its own (reached as `mode`) to the target's; found, the cells of the path each lead to the next */
  path(tX: number, tY: number, mode: Move) {
    const ch = this.ch()
    const p = ch.pos()!,
      c = ch.coli()!
    const canClimb = c.canClimb,
      canMonkey = c.canMonkeyWalk,
      canFall = c.canFall
    how.fill(0)
    parent.fill(-1)
    const s = this.ai()
    const map = (x: number, y: number) => s.at(x, y)
    const sx = Math.trunc(p.x / W),
      sy = Math.trunc(p.y / H),
      tx = Math.trunc(tX / W),
      ty = Math.trunc(tY / H)
    let t = tx >= 0 && tx < 25 && ty >= 0 && ty < 17 ? map(tx, ty) : 0
    if (t & AIFlag.WalkOnSmart && canFall) t = (t & ~AIFlag.WalkOnSmart) | AIFlag.WalkOn
    if (
      (t & AIFlag.WalkOn && !(t & AIFlag.Climb)) ||
      sx < 0 ||
      tx < 0 ||
      sy < 0 ||
      ty < 0 ||
      sx > 24 ||
      tx > 24 ||
      sy > 16 ||
      ty > 16
    )
      return false
    let below = map(sx, sy + 1),
      here = map(sx, sy)
    if (below & AIFlag.WalkOnSmart) below = (below & ~AIFlag.WalkOnSmart) | AIFlag.WalkOn
    if (here & AIFlag.WalkOnSmart) here = (here & ~AIFlag.WalkOnSmart) | AIFlag.WalkOn
    const hereFree = !(here & AIFlag.WalkOn) && !(here & AIFlag.Climb)
    if (!hereFree || below & AIFlag.WalkOn) {
      if (mode === Move.Climb && (below & AIFlag.WalkOn || below & (AIFlag.WalkOn | AIFlag.Climb) || hereFree)) mode = Move.Walk
    } else mode = Move.Fall
    if (canMonkey && here & AIFlag.Monkey) mode = Move.Monkey
    const set = (x: number, y: number, m: Move, px: number, py: number) => {
      how[ix(x, y)] = m
      parent[ix(x, y) * 2] = px
      parent[ix(x, y) * 2 + 1] = py
    }
    set(sx, sy, mode, sx, sy)
    const q: [number, number][] = [[sx, sy]]
    let found = false
    while (q.length) {
      const [x, y] = q[0]
      if (x === tx && y === ty) {
        found = true
        break
      }
      let L = map(x - 1, y),
        R = map(x + 1, y),
        LB = map(x - 1, y + 1),
        RB = map(x + 1, y + 1),
        B = map(x, y + 1),
        BB = map(x, y + 2),
        Hh = map(x, y),
        Up = map(x, y - 1)
      if (canFall) {
        const fix = (v: number) => (v & AIFlag.WalkOnSmart ? (v & ~AIFlag.WalkOnSmart) | AIFlag.WalkOn : v)
        L = fix(L)
        R = fix(R)
        LB = fix(LB)
        RB = fix(RB)
        B = fix(B)
        BB = fix(BB)
        Hh = Hh & ~AIFlag.WalkOnSmart
        Up = fix(Up)
      }
      q.shift()
      const m = how[ix(x, y)]
      if (m === Move.Walk || m === Move.Climb || m === Move.Monkey) {
        const side = (nx: number, S: number, SB: number) => {
          if (nx < 0 || nx > 24 || how[ix(nx, y)] !== Move.None) return
          if (!(!(S & AIFlag.WalkOn) || (canMonkey && S & AIFlag.Monkey) || S & AIFlag.Climb)) return
          let r = Move.None
          if (!(SB & AIFlag.WalkOn) && !(SB & AIFlag.Climb)) {
            if (!canMonkey) {
              if (sy !== ty || !(SB & AIFlag.Dangerous) || !(S & AIFlag.Monkey))
                r = !canClimb || !(S & AIFlag.Climb) ? (canFall ? Move.Fall : Move.None) : Move.Climb
              else r = Move.Walk
            } else if (!(S & AIFlag.Monkey)) r = !canClimb || !(S & AIFlag.Climb) ? (canFall ? Move.Fall : Move.None) : Move.Climb
            else r = Move.Monkey
          } else r = Move.Walk
          if (r === Move.None) return
          set(nx, y, r, x, y)
          q.push([nx, y])
        }
        side(x - 1, L, LB)
        side(x + 1, R, RB)
      }
      if (m === Move.Walk || m === Move.Climb) {
        if (y - 1 >= 0 && how[ix(x, y - 1)] === Move.None && Hh & AIFlag.Climb && canClimb) {
          if (!(Up & AIFlag.WalkOn) && !(Up & AIFlag.Climb)) how[ix(x, y - 1)] = Move.Walk
          else if (Up & AIFlag.Climb && !(Up & AIFlag.DownOnly)) how[ix(x, y - 1)] = Move.Climb
          if (how[ix(x, y - 1)] !== Move.None) {
            q.push([x, y - 1])
            parent[ix(x, y - 1) * 2] = x
            parent[ix(x, y - 1) * 2 + 1] = y
          }
        }
        if (
          y + 1 < 17 &&
          how[ix(x, y + 1)] === Move.None &&
          (Hh & AIFlag.Climb || B & AIFlag.Climb) &&
          (!(B & AIFlag.WalkOn) || B & AIFlag.Climb)
        ) {
          if (!canFall || BB & AIFlag.WalkOn || BB & AIFlag.Climb) {
            if (!(BB & AIFlag.WalkOn) || B & AIFlag.Climb) {
              if (canClimb) how[ix(x, y + 1)] = Move.Climb
            } else how[ix(x, y + 1)] = Move.Walk
          } else how[ix(x, y + 1)] = Move.Fall
          if (how[ix(x, y + 1)] !== Move.None) {
            q.push([x, y + 1])
            parent[ix(x, y + 1) * 2] = x
            parent[ix(x, y + 1) * 2 + 1] = y
          }
        }
      }
      if (m === Move.Monkey && y + 1 < 17 && how[ix(x, y + 1)] === Move.None) {
        if (!(B & AIFlag.Monkey)) {
          if (!(B & AIFlag.Climb)) {
            if (!(BB & AIFlag.WalkOn) && !(BB & AIFlag.Climb)) {
              if (canFall && !(B & AIFlag.WalkOn)) how[ix(x, y + 1)] = Move.Fall
            } else how[ix(x, y + 1)] = Move.Walk
          } else how[ix(x, y + 1)] = Move.Climb
        } else how[ix(x, y + 1)] = Move.Monkey
        if (how[ix(x, y + 1)] !== Move.None) {
          q.push([x, y + 1])
          parent[ix(x, y + 1) * 2] = x
          parent[ix(x, y + 1) * 2 + 1] = y
        }
      }
      if (m === Move.Fall && y + 1 < 17 && how[ix(x, y + 1)] === Move.None && !(B & AIFlag.WalkOn) && !(B & AIFlag.Climb)) {
        if (!canMonkey || !(B & AIFlag.Monkey)) {
          if (!(BB & AIFlag.WalkOn)) {
            if (!canClimb || !(BB & AIFlag.Climb)) {
              if (canFall) how[ix(x, y + 1)] = Move.Fall
            } else how[ix(x, y + 1)] = Move.Climb
          } else how[ix(x, y + 1)] = Move.Walk
        } else how[ix(x, y + 1)] = Move.Monkey
        if (how[ix(x, y + 1)] !== Move.None) {
          parent[ix(x, y + 1) * 2] = x
          parent[ix(x, y + 1) * 2 + 1] = y
          q.push([x, y + 1])
        }
      }
    }
    if (!found) return false
    // the path turned round: each of its cells now leads to the next
    let cx = tx,
      cy = ty
    let px = parent[ix(tx, ty) * 2],
      py = parent[ix(tx, ty) * 2 + 1]
    while (!(cx === sx && cy === sy)) {
      const i = ix(px, py)
      const nx = parent[i * 2],
        ny = parent[i * 2 + 1]
      parent[i * 2] = cx
      parent[i * 2 + 1] = cy
      cx = px
      cy = py
      px = nx
      py = ny
    }
    return true
  }
}

/** AIMouseChunk (AISY MOUS): a follower that, with a cat after it (+0x3c), runs back to where it was put, the cat
    let go (0x4295b0) when the 10 seconds are up or it is back (within 3) */
export class AIMouseChunk extends AIFollowerChunk {
  time = 0 // +0x38
  cat: GameObject | null = null // +0x3c
  override think(dt: number) {
    const p = this.obj!.chunk<PositionChunk>('POSI')!
    this.time = f(this.time - dt)
    if (!(0 <= this.time) || !(3 <= Math.abs(f(p.x - p.x0)))) letGo(this)
    if (this.cat) {
      this.tx = p.x0
      this.ty = p.y0
    }
    super.think(dt)
  }
  /** 0x4266e0 */
  override removed(o: GameObject) {
    if (this.cat === o) this.cat = null
  }
}
/** the mouse's cat let go: it follows nobody */
function letGo(m: AIMouseChunk) {
  if (m.cat) {
    const ai = m.cat.chunk<AICatChunk>('AISY')!
    ai.timer = -1
    ai.target = null
  }
  m.cat = null
}

/** Enemy (BaseCharacter; LoadData 0x42aa90, message 0x431240, update 0x42d850, animation 0x430e50) */
export class Enemy extends BaseCharacter {
  override readonly cls: string = 'Enemy'
  startX = 0 // +0xa4
  startY = 0 // +0xa8
  hunting = false // +0xac: its AI has a path to her
  lastTarget: GameObject | null = null // +0xb0
  warned: GameObject | null = null // +0xb4
  newTarget = false // +0xb8
  warnPending = false // +0xb9
  held = false // +0xba
  knocked = false // +0xbb
  gone = -1 // +0xbc: the time till it is back
  spawnTime = -1 // +0xc0
  attacker: GameObject | null = null // +0xc4
  pending: Promise<unknown>[] = [animSet('gfx/fx/warp_in.ani'), animSet('gfx/fx/bang.ani')]
  /** 0x4277f0 */
  constructor() {
    super()
    this.moveSpeed = 800
  }
  override loadData(l: import('../sexp.ts').SList | null) {
    super.loadData(l)
    const p = this.pos()
    if (p) {
      this.startX = p.x
      this.startY = p.y
    }
  }
  levs() {
    return this.man.system<LevelSystem>('LEVS')!
  }
  warnSprite() {
    return this.chunk<SpriteRenderChunk>('SPRT', 'WARN')
  }
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    ;(o as GameObj).v9?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    ;(o as GameObj).v24?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
  /** 0x431240 */
  override message(code: string, param?: unknown) {
    const w = this.warnSprite()
    if (code === 'HOLD') {
      const n = this.newt()!
      n.vy = 0
      n.gravity = false
      n.vx = 0
      if (!this.held) this.levs().holdCaught()
      this.held = true
      w?.anim.play('empty', true, true)
    } else if (code === 'BURY') {
      this.coli()!.collides = false
      this.defeat(this.attacker)
    } else if (code === 'BLOW') {
      this.defeat(this.attacker)
      w?.anim.play('empty', true, true)
    } else if (code === 'KICK') {
      if (!this.dying && !this.knocked) {
        this.dying = true
        this.knocked = true
        this.busy = false
        this.play('die', true, true)
        w?.anim.play('empty', true, true)
      }
    } else if (code === 'BANG') {
      if (!this.dying && !this.knocked) {
        this.bang(this.attacker)
        w?.anim.play('empty', true, true)
      }
    } else if (code === 'BOG\0') {
      this.knocked = true
      super.message(code, param)
      w?.anim.play('empty', true, true)
    } else super.message(code, param)
  }
  /** 0x42a660: knocked out: counted (0x450370), unseen, its AI off, back in 15 seconds */
  defeat(by: GameObject | null) {
    if (this.gone > 0) return
    this.levs().enemyDispatched(by)
    this.attacker = null
    this.sprite().visible = false
    const ai = this.chunk<AIChunk>('AISY')
    if (ai) ai.enabled = false
    this.gone = 15
    this.busy = false
    this.coli()!.collides = false
  }
  /** 0x42a6f0: back where it started, warping in */
  respawn() {
    this.sprite().visible = true
    const ai = this.chunk<AIChunk>('AISY')
    if (ai) ai.enabled = true
    this.held = false
    const p = this.pos()!
    p.x = this.startX
    p.y = this.startY
    this.dying = false
    this.coli()!.collides = true
    this.newt()!.useGravity = true
    this.warped = false
  }
  /** 0x430f00: the purse's or the atom's hit: a KnockOutFX flings it off (away from the granny played), a bang (one of
      gfx/fx/bang.ani's "bang1".."bang4"), "pan_hit" and "pan_fall" */
  bang(by: GameObject | null) {
    const c = this.coli()!
    if (!c.collides) return
    c.collides = false
    const gp = this.levs().granny?.chunk<PositionChunk>('POSI')
    const p = this.pos()!
    const k = spawn<KnockOutFX>(this.man, 'KnockOutFX')
    k.target = this
    k.by = by
    k.right = gp ? 0 < f(p.x - gp.x) : false
    const fx = spawn<GameObj>(this.man, 'FxAnim')
    const fp = fx.pos()!
    fp.x = p.x
    fp.y = p.y
    const s = fx.chunk<SpriteRenderChunk>('SPRT')!
    const n = (rand() & 3) + 1
    const set = loadedSet('gfx/fx/bang.ani')
    if (set) s.anim.setFile(set)
    s.anim.play('bang' + n, false, false)
    s.z = 10
    playSound('pan_hit')
    playSound('pan_fall')
  }
  /** 0x430190: a granny touching it (from the ground, within 15 of its middle, it standing) is kicked, unless her
      powerup protects her */
  override v10 = (o: GameObj, v: Vec, _t: CollisionChunk, _m: CollisionChunk) => this.kick(o, v)
  kick(o: GameObj, v: Vec) {
    const levs = this.levs()
    const g = o as GameObj & { dying: boolean; powerup: Effect | null }
    if (!this.warped || !(this.spawnTime < 0) || g.dying || this.dying || !this.wasStanding) return
    if (!(Math.abs(v.x) < 15) || !(o === levs.granny || levs.multi)) return
    if (g.powerup && g.powerup.protects()) return
    this.man.system<MessageSystem>('MSGS')!.post(o as unknown as Receiver, 'KICK', 0)
    this.busy = true
    this.play('attack', true, true)
  }
  /** 0x430e50 */
  override animate() {
    if (!this.held) super.animate()
    else this.play('hold', false, false)
  }
  /** 0x42d850's warp in: its "warp_in", or (with none) an FxAnim of gfx/fx/warp_in.ani; frozen 2 seconds */
  warpIn(dt: number) {
    if (this.warped || !(0 < dt)) return
    if (!this.play('warp_in', true, true)) {
      const p = this.pos()!
      this.spawnTime = 2
      const fx = spawn<GameObj>(this.man, 'FxAnim')
      const fp = fx.pos()!
      fp.x = p.x
      fp.y = p.y
      const s = fx.chunk<SpriteRenderChunk>('SPRT')!
      const set = loadedSet('gfx/fx/warp_in.ani')
      if (set) s.anim.setFile(set)
      s.anim.play('idle', false, false)
      s.z = 10
    } else {
      this.busy = true
      this.spawnTime = 2
    }
    this.warped = true
  }
  /** 0x42d850 */
  override update(dt: number): boolean | Promise<boolean> {
    this.warpIn(dt)
    if (this.spawnTime > 0) {
      this.frozen = true
      this.spawnTime = f(this.spawnTime - dt)
    } else this.frozen = false
    const s = this.sprite()
    const levs = this.levs()
    let target = levs.granny
    if (levs.multi) {
      const p = this.pos()!
      let best = 1e9
      for (const g of levs.grannies) {
        const gp = g.chunk<PositionChunk>('POSI')!
        const dx = f(gp.x - p.x),
          dy = f(gp.y - p.y)
        const d = f(Math.sqrt(f(dy * dy + dx * dx)))
        if (d < best) {
          best = d
          target = g
        }
      }
    }
    if (target) {
      const tp = target.chunk<PositionChunk>('POSI')!
      const ai = this.chunk<AIFollowerChunk>('AISY')
      if (ai) {
        ai.tx = tp.x
        ai.ty = tp.y
      }
      if (ai?.found) {
        if (this.newTarget) {
          this.lastTarget = target
          this.newTarget = false
        }
        if (this.warnPending) {
          const w = this.warnSprite()!
          w.anim.setBack('empty')
          w.anim.play(this.name === 'DemonMouse' || this.name === 'Dog' ? 'warn_granny_low' : 'warn_granny', false, true)
          const snd = this.name + '_wander'
          if (!isPlaying(snd)) playSound(snd)
          this.warned = target
          this.warnPending = false
        }
      }
      if (this.lastTarget !== target) this.newTarget = true
      const p = this.pos()!
      const dx = f(tp.x - p.x),
        dy = f(tp.y - p.y)
      const d = f(Math.sqrt(f(dy * dy + dx * dx)))
      if (d < 175 && !(0 < this.gone) && !(0 < this.spawnTime) && this.name !== 'RegularMouse' && !this.held) {
        if (this.warned !== target) this.warnPending = true
      } else this.warned = null
      this.hunting = !!ai?.found
    }
    if (0 < this.gone && levs.f186) {
      this.newt()!.gravity = false
      this.gone = f(this.gone - dt)
      if (this.gone <= 0) this.respawn()
    }
    if (this.knocked && s.anim.ended()) {
      this.defeat(this.attacker)
      this.knocked = false
    }
    const w = this.warped
    this.characterUpdate(dt)
    this.warped = w
    if (!this.movableUpdate()) this.defeat(null)
    return true
  }
}

/** Dog (LoadData 0x42ab10: runSpeed; update 0x42f370): runs ("run" variant, runSpeed) while it has a path to her */
export class Dog extends Enemy {
  override readonly cls: string = 'Dog'
  runSpeed = 0 // +0xcc
  walkSpeed = 0 // +0xd0
  override loadData(l: import('../sexp.ts').SList | null) {
    super.loadData(l)
    if (l)
      for (let i = 1; i < l.length; i++) {
        const e = l[i]
        if (Array.isArray(e) && e[0] === 'runSpeed') this.runSpeed = f(parseFloat(String(e[1] ?? '0')) || 0)
      }
    this.walkSpeed = this.moveSpeed
  }
  override update(dt: number) {
    const ai = this.chunk<AIFollowerChunk>('AISY')!
    const s = this.sprite()
    if (!ai.found) {
      s.variant = ''
      this.moveSpeed = this.walkSpeed
    } else {
      s.variant = 'run'
      this.moveSpeed = this.runSpeed
    }
    return super.update(dt)
  }
}

/** Punk (update 0x42ea40, v10 0x430410): wanders to cells at random (a new one when there is no path or it is in
    its cell), not after the grannies; dances ("dance", twice over) every 5 to 15 seconds, warning (within 175 of the
    granny played) half a second before; while dancing it kicks the granny played that touches it, whatever her
    powerup */
export class Punk extends Enemy {
  override readonly cls: string = 'Punk'
  dance = 0 // +0xcc: the time till it dances
  pathing = false // +0xd0
  /** 0x427d30: its first dance within 5 seconds */
  constructor() {
    super()
    this.dance = f((rand() % 1000) / 200)
  }
  override v10 = (o: GameObj) => {
    const levs = this.levs()
    if (0 <= this.dance) return
    if (o === levs.granny && this.gone < 0 && this.spawnTime < 0 && !this.dying)
      this.man.system<MessageSystem>('MSGS')!.post(o as unknown as Receiver, 'KICK', 0)
  }
  private nextDance() {
    this.dance = f((rand() % 1000) / 100 + 5)
  }
  override update(dt: number) {
    const p = this.pos()!,
      s = this.sprite()
    const levs = this.levs()
    if (!this.warped && 0 < dt) {
      if (!this.play('warp_in', true, true)) {
        this.spawnTime = 2
        const fx = spawn<GameObj>(this.man, 'FxAnim')
        const fp = fx.pos()!
        fp.x = p.x
        fp.y = p.y
        const fs = fx.chunk<SpriteRenderChunk>('SPRT')!
        const set = loadedSet('gfx/fx/warp_in.ani')
        if (set) fs.anim.setFile(set)
        fs.anim.play('idle', false, false)
        fs.z = 10
        this.nextDance()
      } else {
        this.busy = true
        this.spawnTime = 2
      }
      this.warped = true
    }
    if (0 < this.spawnTime) {
      this.frozen = true
      this.spawnTime = f(this.spawnTime - dt)
    } else this.frozen = false
    let d = 100000
    if (levs.granny) {
      const gp = levs.granny.chunk<PositionChunk>('POSI')!
      const dx = f(gp.x - p.x),
        dy = f(gp.y - p.y)
      d = f(Math.sqrt(f(dx * dx + dy * dy)))
    }
    this.dance = f(this.dance - dt)
    if (1.5 < this.dance && this.dance < 2 && d < 175 && !this.held) {
      const w = this.warnSprite()!
      w.anim.setBack('empty')
      w.anim.play('warn_granny', false, true)
      const snd = this.name + '_wander'
      if (!isPlaying(snd)) playSound(snd)
    }
    if (this.dance < 0 && this.gone < 0 && !this.held && this.spawnTime < 0 && !this.dying) {
      if (s.anim.ended()) {
        this.busy = false
        this.nextDance()
      }
      this.busy = true
      // its dance's sound only with her within 175
      this.play('dance', true, true, d < 175)
    }
    const ai = this.chunk<AIFollowerChunk>('AISY')!
    if (!ai.found || (Math.trunc(ai.tx / 32) === Math.trunc(p.x / 32) && Math.trunc(ai.ty / 32) === Math.trunc(p.y / 32))) {
      ai.tx = f(32 * f((rand() % 25) + 0.5))
      ai.ty = f(f((rand() % 17) + 0.5) * 32)
      this.pathing = false
    } else this.pathing = true
    this.characterUpdate(dt)
    if (0 < this.gone) {
      this.newt()!.gravity = false
      this.gone = f(this.gone - dt)
      if (this.gone <= 0) {
        this.respawn()
        this.nextDance()
      }
    }
    if (this.knocked && s.anim.ended()) {
      this.defeat(this.attacker)
      this.knocked = false
    }
    if (!this.movableUpdate()) this.defeat(null)
    return true
  }
}

/** Diver (update 0x42e500, v10 0x430370): a granny in its sight (its "   2" box) has it shoot ("shot"), 2 seconds
    apart: a Harpoon (hostile) off 32 ahead of it, 100 a second its way, without gravity or friction */
export class Diver extends Enemy {
  override readonly cls: string = 'Diver'
  shooting = false // +0xcc
  reload = 2 // +0xd0
  sees = false // +0xd4
  override v10 = (o: GameObj, v: Vec, t: CollisionChunk, m: CollisionChunk) => {
    if (m.id === '   2') {
      this.sees = true
      return
    }
    this.kick(o, v)
  }
  override update(dt: number) {
    const s = this.sprite(),
      c = this.coli()!
    if (!this.sees || 0 < this.gone || !c.collides) {
      this.shooting = false
      this.busy = false
    } else if (!this.shooting && !this.busy && !this.dying) {
      this.reload = f(this.reload - dt)
      if (this.reload < 0) {
        this.busy = true
        this.play('shot', true, true)
        this.shooting = true
      }
    } else if (s.anim.ended() && this.shooting && !this.dying && c.collides) {
      this.reload = 2
      this.busy = false
      this.shooting = false
      const h = spawn<Throwable>(this.man, 'Harpoon')
      h.hostile = true
      const n = h.newt()!,
        hp = h.pos()!,
        p = this.pos()!,
        hs = h.chunk<SpriteRenderChunk>('SPRT')!
      if (p.facing === Facing.Left) {
        hp.x = f(p.x - 32)
        hs.anim.play('harpoon_l', true, false)
      } else {
        hp.x = f(p.x + 32)
        hs.anim.play('harpoon_r', true, false)
      }
      hp.y = p.y
      n.vx = p.facing === Facing.Left ? -100 : 100
      n.useGravity = false
      n.airFriction = 0
      n.friction = 0
    }
    this.sees = false
    return super.update(dt)
  }
}

/** Mummy (update 0x42e7e0, v10 0x430390): lies hidden ("hidden", frozen) till a granny comes in its sight (its
    "   2" box): then it turns to her and wakes ("warp_in"), and is an enemy once that has played */
export class Mummy extends Enemy {
  override readonly cls: string = 'Mummy'
  wake = false // +0xcc
  awake = false // +0xcd
  constructor() {
    super()
    this.busy = true
  }
  override v10 = (o: GameObj, v: Vec, t: CollisionChunk, m: CollisionChunk) => {
    if (m.id !== '   2') {
      this.kick(o, v)
      return
    }
    if (!this.awake) {
      const p = this.pos()!
      p.facing = p.x < t.pos.x ? Facing.Right : Facing.Left
    }
    this.wake = true
  }
  override update(dt: number) {
    if (!this.warped && 0 < dt && !this.awake) {
      this.play('hidden', false, false)
      this.warped = true
      this.spawnTime = 1
    }
    const s = this.sprite()
    if (this.wake && !this.awake) {
      this.play('warp_in', true, true)
      this.awake = true
    }
    if (s.anim.name === 'warp_in' || !this.awake) this.spawnTime = 1
    this.wake = false
    return super.update(dt)
  }
}

/** Magician (LoadData 0x42a770, update 0x42e170, v10 0x4302d0): no AI moves it, nor gravity; hidden ("hidden") till a
    granny (the one played, with one player) comes in its sight (its "   2" box): it turns to her, comes in
    ("warpin") and throws rabbits ("attack_start", "attack_cont" throwing a Throwable, hostile, 600 a second her way
    and 100 up, "attack_end", over again) while she is in it; then it goes ("warpout") */
export class Magician extends Enemy {
  override readonly cls: string = 'Magician'
  sees = false // +0xcc
  saw = false // +0xcd
  throwing = false // +0xce
  step: AttackStep = AttackStep.Start // +0xd0
  override loadData() {
    this.sees = false
  }
  override v10 = (o: GameObj, v: Vec, _t: CollisionChunk, m: CollisionChunk) => {
    if (m.id === '   2') {
      const levs = this.levs()
      if (levs.multi || o === levs.granny) {
        const p = this.pos()!
        p.facing = o.pos()!.x < p.x ? Facing.Left : Facing.Right
        this.sees = true
      }
    } else this.kick(o, v)
  }
  override update() {
    const s = this.sprite()
    const done = () => {
      this.saw = this.sees
      this.sees = false
      return true
    }
    if (this.dying) {
      this.coli()!.collides = false
      return done()
    }
    if (!this.sees) {
      this.throwing = false
      if (!this.saw) {
        if (s.anim.ended()) this.play('hidden', false, false)
      } else this.play('warpout', true, true)
      return done()
    }
    if (!this.saw) {
      this.play('warpin', true, true)
      this.step = AttackStep.Start
      return done()
    }
    if (this.throwing) {
      const r = spawn<Throwable>(this.man, 'Throwable')
      r.hostile = true
      const n = r.newt()!,
        rp = r.pos()!,
        p = this.pos()!,
        rs = r.chunk<SpriteRenderChunk>('SPRT')!
      if (p.facing === Facing.Left) {
        rs.anim.play('rabbit_l', true, false)
        rp.x = f(p.x - 0)
      } else {
        rs.anim.play('rabbit_r', true, false)
        rp.x = f(p.x + 0)
      }
      rp.y = p.y
      n.vx = p.facing === Facing.Left ? -600 : 600
      n.vy = -100
      this.throwing = false
    }
    if (!s.anim.ended()) return done()
    if (this.step === AttackStep.Start) this.play('attack_start', true, true)
    else if (this.step === AttackStep.Throw) {
      this.throwing = true
      this.play('attack_cont', true, true)
    } else if (this.step === AttackStep.End) this.play('attack_end', true, true)
    this.step = (this.step + 1) % 3
    return done()
  }
}

/** RegularMouse (update 0x42e9a0): kicks nobody; a cat touching it (v23 0x42a780: it about, no cat after it, the cat
    following somebody else, 2 seconds since the last) follows it for 10 seconds ("kitty_follow_mouse",
    "RegularMouse_wander") */
export class RegularMouse extends Enemy {
  override readonly cls: string = 'RegularMouse'
  lure = 0 // +0xcc
  override v10 = () => {}
  override v23 = (o: GameObj) => {
    if (!(this.gone <= 0)) return
    const cai = o.chunk<AICatChunk>('AISY')!
    const ai = this.chunk<AIMouseChunk>('AISY')!
    if (ai.cat !== null || cai.target === null || cai.target === (this as unknown) || !(this.lure < 0)) return
    if (!follow(cai, this)) return
    ai.time = 10
    ai.cat = o
    this.lure = 2
    playSound('kitty_follow_mouse')
    playSound('RegularMouse_wander')
  }
  override update(dt: number) {
    const ai = this.chunk<AIMouseChunk>('AISY')!
    this.lure = f(this.lure - dt)
    const ty = ai.ty,
      tx = ai.tx
    const r = super.update(dt)
    if (ai.cat) {
      ai.tx = tx
      ai.ty = ty
    }
    if (0 < this.gone && ai.cat) letGo(ai)
    return r
  }
}
/** 0x4263a0: a cat to follow `t` (not while it turns to somebody: its 3 seconds) */
function follow(ai: AICatChunk, t: BaseCharacter | null) {
  if (0 <= ai.timer && t) return false
  if (ai.target !== t && t) ai.timer = 3
  ai.target = t
  if (!t) ai.timer = -1
  return true
}

/** Bat (BaseCharacter; LoadData 0x42aad0, update 0x42f180, v10 0x4304a0): flies across ("flying"), turning back at the
    level's sides and at walls (v28 0x42a850); a granny it meets (unless her powerup is the atom) is pushed (PUSH),
    can no longer climb or hang till she lands, and drops off the bars (4 down) */
export class Bat extends BaseCharacter {
  override readonly cls: string = 'Bat'
  turned = false // +0xa0
  speed = 0 // +0xa4
  override loadData(l: import('../sexp.ts').SList | null) {
    super.loadData(l)
    this.speed = this.newt()!.vx
    this.busy = false
  }
  override v28 = () => {
    this.turned = true
  }
  /** 0x427ee0: what it meets is visited through +0x14, which no object handles: nothing stops or holds it (a wall
      only turns it, through its v28) */
  override collide() {}
  override v10 = (o: GameObj, _v: Vec, t: CollisionChunk) => {
    const g = o as GameObj & { powerup: Effect | null; bars: boolean; landed: boolean; wasStanding: boolean }
    if (g.powerup && g.powerup.kind() === 'ATOM') return
    this.man.system<MessageSystem>('MSGS')!.post(o as unknown as Receiver, 'PUSH', 0)
    const c = o.coli()!,
      n = o.newt()!
    c.canStandOnLadder = false
    c.canClimb = false
    c.canMonkeyWalk = false
    if (g.bars) {
      t.pos.y = f(t.pos.y + 4)
      g.bars = false
      g.landed = false
      g.wasStanding = false
      n.gravity = true
    }
    if (!this.busy) {
      this.play('attack', true, true)
      this.busy = true
    }
  }
  override update() {
    const n = this.newt()!,
      p = this.pos()!,
      c = this.coli()!,
      s = this.sprite()
    if (f(p.x + c.x0) <= 0) {
      this.turned = true
      n.vx = -this.speed
      p.x = -c.x0
    }
    if (800 <= f(p.x + c.x1)) {
      this.turned = true
      n.vx = this.speed
      p.x = f(800 - c.x1)
    }
    if (this.turned) {
      n.vx = -n.vx
      p.facing = 0 < n.vx ? Facing.Right : Facing.Left
    }
    p.facing = 0 < n.vx ? Facing.Right : Facing.Left
    let play = true
    if (this.busy) {
      if (!s.anim.ended()) n.moveX = f(n.vx * -0.6000000238418579)
      else this.busy = false
      if (this.busy) play = false
    }
    if (play) this.play('flying', false, false)
    this.turned = false
    this.movableUpdate()
    return true
  }
}

/** KnockOutFX (ctor 0x42a040, update 0x43e020): its enemy flung up (200) and aside (200 a second), spinning (3000 degrees
    a time) and growing (to 5 times) over 5 seconds; then knocked out (0x42a660) */
export class KnockOutFX extends GameObj {
  override readonly cls: string = 'KnockOutFX'
  t = 0 // +0x44
  time = 5 // +0x48
  by: GameObject | null = null // +0x4c
  target: Enemy | null = null // +0x50
  right = false // +0x54
  override update(dt: number) {
    const e = this.target!
    const p = e.pos()!,
      s = e.sprite(),
      n = e.newt()!
    if (this.t === 0) n.vy = -200
    this.t = f(dt + this.t)
    if (this.time < this.t) {
      s.scale = 1
      s.alpha = 1
      p.rot = 0
      e.defeat(this.by)
      return false
    }
    const k = f(this.t / this.time)
    s.scale = f(k * 4 + 1)
    p.rot = f(k * 3000)
    p.x = f(dt * (this.right ? 200 : -200) + p.x)
    return true
  }
}

/** Throwable (ctor 0x445cb0, update 0x43d9b0; BagThrowable its template): flies till off the level or stopped; an
    enemy it meets (v9 0x4433b0) is kicked (its attacker the thrower), a hostile one kicks the granny played (v10) */
export class Throwable extends BaseMovable {
  override readonly cls: string = 'Throwable'
  thrower: GameObject | null = null // +0x5c
  hostile = false // +0x60
  override collide(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    ;(o as GameObj).v6?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
  override v9 = (o: GameObj) => {
    this.man.system<MessageSystem>('MSGS')!.post(o as unknown as Receiver, 'KICK', 0)
    ;(o as GameObj & { attacker: GameObject | null }).attacker = this.thrower
    this.dead = true
  }
  override v10 = (o: GameObj) => {
    const levs = this.man.system<LevelSystem>('LEVS')!
    if (!this.hostile || !(o === levs.granny || levs.multi)) return
    this.man.system<MessageSystem>('MSGS')!.post(o as unknown as Receiver, 'KICK', 0)
    this.dead = true
  }
  override update() {
    const p = this.pos()!,
      n = this.newt()!
    return 0 <= p.x && p.x <= 800 && p.y <= 544 && n.vx !== 0
  }
}
