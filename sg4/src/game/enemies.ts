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
import { BaseCharacter } from './character.ts'
import { GameObj, BaseMovable } from './objects.ts'
import { AIChunk, AISystem } from './physics.ts'
import { spawn } from './powerups.ts'
import type { Effect } from './powerups.ts'
import type { LevelSystem } from './levelsystem.ts'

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
  override think() {
    const ch = this.ch()
    const p = ch.pos()!
    const x = p.x,
      y = p.y
    let L = false,
      R = false,
      U = false,
      D = false
    const mode = ch.ladderWas === null ? 2 - (ch.landedWas ? 1 : 0) : 3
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
      const d = f(Math.sqrt(f(f((y - this.wy) * (y - this.wy)) + f((x - this.wx) * (x - this.wx)))))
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
      else if ((lc.ai & 0x20) === 0) {
        out.U = true
        return out
      }
    }
    if (!out.U && !out.D) {
      if (this.canStep(p.facing !== 0)) {
        if (p.facing === 0) out.L = true
        else out.R = true
        return out
      }
      if (!this.canStep(p.facing === 0)) return out
      p.facing = p.facing === 0 ? 1 : 0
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
    const ground = (below & 1) !== 0 && (below & 8) === 0
    return (((side & 1) === 0 || (side & 2) !== 0) && (side & 8) === 0 && ground) || ((side & 4) !== 0 && c.canMonkeyWalk)
  }
  /** 0x428760: breadth first over the cells from its own (reached as `mode`: 1 walking, 2 falling, 3 climbing, 4
      hanging) to the target's; found, the cells of the path each lead to the next */
  path(tX: number, tY: number, mode: number) {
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
    if (t & 0x10 && canFall) t = (t & ~0x10) | 1
    if ((t & 1 && !(t & 2)) || sx < 0 || tx < 0 || sy < 0 || ty < 0 || sx > 24 || tx > 24 || sy > 16 || ty > 16) return false
    let below = map(sx, sy + 1),
      here = map(sx, sy)
    if (below & 0x10) below = (below & ~0x10) | 1
    if (here & 0x10) here = (here & ~0x10) | 1
    const hereFree = !(here & 1) && !(here & 2)
    if (!hereFree || below & 1) {
      if (mode === 3 && (below & 1 || below & 3 || hereFree)) mode = 1
    } else mode = 2
    if (canMonkey && here & 4) mode = 4
    const set = (x: number, y: number, m: number, px: number, py: number) => {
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
        const fix = (v: number) => (v & 0x10 ? (v & ~0x10) | 1 : v)
        L = fix(L)
        R = fix(R)
        LB = fix(LB)
        RB = fix(RB)
        B = fix(B)
        BB = fix(BB)
        Hh = Hh & ~0x10
        Up = fix(Up)
      }
      q.shift()
      const m = how[ix(x, y)]
      if (m === 1 || m === 3 || m === 4) {
        const side = (nx: number, S: number, SB: number) => {
          if (nx < 0 || nx > 24 || how[ix(nx, y)] !== 0) return
          if (!(!(S & 1) || (canMonkey && S & 4) || S & 2)) return
          let r = 0
          if (!(SB & 1) && !(SB & 2)) {
            if (!canMonkey) {
              if (sy !== ty || !(SB & 8) || !(S & 4)) r = !canClimb || !(S & 2) ? (canFall ? 2 : 0) : 3
              else r = 1
            } else if (!(S & 4)) r = !canClimb || !(S & 2) ? (canFall ? 2 : 0) : 3
            else r = 4
          } else r = 1
          if (r === 0) return
          set(nx, y, r, x, y)
          q.push([nx, y])
        }
        side(x - 1, L, LB)
        side(x + 1, R, RB)
      }
      if (m === 1 || m === 3) {
        if (y - 1 >= 0 && how[ix(x, y - 1)] === 0 && Hh & 2 && canClimb) {
          if (!(Up & 1) && !(Up & 2)) how[ix(x, y - 1)] = 1
          else if (Up & 2 && !(Up & 0x20)) how[ix(x, y - 1)] = 3
          if (how[ix(x, y - 1)] !== 0) {
            q.push([x, y - 1])
            parent[ix(x, y - 1) * 2] = x
            parent[ix(x, y - 1) * 2 + 1] = y
          }
        }
        if (y + 1 < 17 && how[ix(x, y + 1)] === 0 && (Hh & 2 || B & 2) && (!(B & 1) || B & 2)) {
          if (!canFall || BB & 1 || BB & 2) {
            if (!(BB & 1) || B & 2) {
              if (canClimb) how[ix(x, y + 1)] = 3
            } else how[ix(x, y + 1)] = 1
          } else how[ix(x, y + 1)] = 2
          if (how[ix(x, y + 1)] !== 0) {
            q.push([x, y + 1])
            parent[ix(x, y + 1) * 2] = x
            parent[ix(x, y + 1) * 2 + 1] = y
          }
        }
      }
      if (m === 4 && y + 1 < 17 && how[ix(x, y + 1)] === 0) {
        if (!(B & 4)) {
          if (!(B & 2)) {
            if (!(BB & 1) && !(BB & 2)) {
              if (canFall && !(B & 1)) how[ix(x, y + 1)] = 2
            } else how[ix(x, y + 1)] = 1
          } else how[ix(x, y + 1)] = 3
        } else how[ix(x, y + 1)] = 4
        if (how[ix(x, y + 1)] !== 0) {
          q.push([x, y + 1])
          parent[ix(x, y + 1) * 2] = x
          parent[ix(x, y + 1) * 2 + 1] = y
        }
      }
      if (m === 2 && y + 1 < 17 && how[ix(x, y + 1)] === 0 && !(B & 1) && !(B & 2)) {
        if (!canMonkey || !(B & 4)) {
          if (!(BB & 1)) {
            if (!canClimb || !(BB & 2)) {
              if (canFall) how[ix(x, y + 1)] = 2
            } else how[ix(x, y + 1)] = 3
          } else how[ix(x, y + 1)] = 1
        } else how[ix(x, y + 1)] = 4
        if (how[ix(x, y + 1)] !== 0) {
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
  spawnTime = 0 // +0xc0
  attacker: GameObject | null = null // +0xc4
  pending: Promise<unknown>[] = [animSet('gfx/fx/warp_in.ani'), animSet('gfx/fx/bang.ani')]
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
  override v10 = (o: GameObj, v: Vec) => {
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
        const d = f(Math.sqrt(f(f((gp.y - p.y) ** 2) + f((gp.x - p.x) ** 2))))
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
      const d = f(Math.sqrt(f(f((tp.y - p.y) ** 2) + f((tp.x - p.x) ** 2))))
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
        if (Array.isArray(e) && typeof e[0] === 'string' && e[0].slice(1) === 'runSpeed'.slice(1) && e[0].length === 8)
          this.runSpeed = f(parseFloat(String(e[1] ?? '0')) || 0)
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
