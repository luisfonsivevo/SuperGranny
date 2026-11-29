/* The characters' movement: BaseMovable's update (0x43c610), BaseCharacter's (message 0x42c340, update 0x42b700, its
   animation 0x4308f0, playing one 0x42b2f0) and the ladder's visit (0x43e310). Constants: a tile is 32; moveSpeed is
   an acceleration (Granny 1645); 12900 pulls a climber to the ladder's middle.
   - Each update a character's flags from the collisions are fresh: landed (+0x40, standing on something solid, set by
     its push out), ladder (+0x44, the ladder it overlaps to climb), top (+0x48, the ladder it can stand on) and bars
     (+0x4c); BaseMovable's update keeps them as the previous ones and clears them (and a character below y 816 is
     gone).
   - Its intents, LEFT RGHT "  UP" DOWN, come as messages (its keys translated by its keyboard chunk) each update one
     is held; the first update of one is its "pressed" flag. */
import { SpriteRenderChunk } from '../engine/systems.ts'
import { rand } from '../engine/sound.ts'
import { CELL, CollisionsSystem, type Vec, type CollisionChunk } from '../engine/systems.ts'
import { BaseMovable, GameObj } from './objects.ts'
import type { GameObject } from '../engine/objects.ts'
import type { SList } from '../sexp.ts'

const f = Math.fround

export class BaseCharacter extends BaseMovable {
  override readonly cls: string = 'BaseCharacter'
  landed = false // +0x40
  ladder: GameObj | null = null // +0x44
  top: GameObj | null = null // +0x48
  bars = false // +0x4c
  dropping = false // +0x4d
  landedWas = false // +0x4e
  ladderWas: GameObj | null = null // +0x50
  topWas = false // +0x54
  barsWas = false // +0x55
  climbTime = 0 // +0x58
  warped = false // +0x5c
  idleTime = 0 // +0x60
  touching = false // +100
  dead = false // +0x65
  L = false // +0x66
  R = false // +0x67
  U = false // +0x68
  D = false // +0x69
  pL = false // +0x6a
  pR = false // +0x6b
  pU = false // +0x6c
  pD = false // +0x6d
  pauseClimbOff = 0 // +0x70
  side = 0 // +0x74: stepping off a ladder, 1 left, 2 right
  sideX = 0 // +0x78
  sideY = 0 // +0x7c
  lL = false // +0x80
  lR = false // +0x81
  lU = false // +0x82
  lD = false // +0x83
  wasStanding = true // +0x84
  wasLadder = false // +0x85
  wasTop = false // +0x86
  airControl = false // +0x88
  moveSpeed = 0 // +0x8c
  busy = false // +0x90: an animation is playing out
  busyTime = 0 // +0x94
  frozen = false // +0x98: takes no intents
  override loadData(l: SList | null) {
    if (!l) return
    for (let i = 1; i < l.length; i++) {
      const e = l[i]
      if (!Array.isArray(e) || typeof e[0] !== 'string') continue
      const n = Math.fround(parseFloat(String(e[1] ?? '0')) || 0)
      if (e[0] === 'moveSpeed') this.moveSpeed = n
      else if (e[0] === 'pauseClimbOff') this.pauseClimbOff = n
    }
  }
  sprite() {
    return this.chunk<SpriteRenderChunk>('SPRT')!
  }
  /** 0x42c340 */
  override message(code: string, _param?: unknown) {
    const p = this.pos()!
    if (!this.frozen) {
      if (code === 'LEFT') {
        this.L = true
        this.pL = !this.lL
        p.facing = 0
        return
      }
      if (code === 'RGHT') {
        this.R = true
        this.pR = !this.lR
        p.facing = 1
        return
      }
      if (code === '  UP') {
        this.U = true
        this.pU = !this.lU
        return
      }
      if (code === 'DOWN') {
        this.D = true
        this.pD = !this.lD
        return
      }
    }
    if (code === 'BOG\0') {
      const n = this.newt()
      if (!this.dead && this.chunk('SPRT') && this.play('bog_die', true, true)) {
        this.dead = true
        if (n) n.useGravity = false
      }
    }
  }
  /** 0x42b2f0: an animation by name, its facing's ("_l", "_r") first, the sprite's variant's before that; `once`
      does not loop it */
  play(name: string, _a: boolean, once: boolean) {
    const s = this.sprite()
    const dir = this.pos()!.facing ? '_r' : '_l'
    const loop = !once
    if (!s.variant) {
      if (s.anim.play(name + dir, loop, false)) return true
      return s.anim.play(name, loop, false)
    }
    const v = s.variant + '_' + name
    if (s.anim.play(v + dir, loop, false)) return true
    if (s.anim.play(v, loop, false)) return true
    if (s.anim.play(name + dir, loop, false)) return true
    return s.anim.play(name, loop, false)
  }
  /** 0x43c610 */
  movableUpdate() {
    this.landedWas = this.landed
    this.ladderWas = this.ladder
    this.topWas = this.top !== null
    this.barsWas = this.bars
    this.landed = false
    this.ladder = null
    this.top = null
    this.bars = false
    return this.pos()!.y <= 816
  }
  /** 0x42b700 */
  characterUpdate(dt: number): boolean {
    if (!this.warped && dt > 0) {
      if (this.play('warp_in', true, true)) this.busy = true
      this.warped = true
    }
    this.idleTime = f(this.idleTime - dt)
    const p = this.pos()!
    const n = this.newt()
    const c = this.coli()!
    this.landed = this.landed || (this.top !== null && this.ladder === null) || this.bars
    let started = false
    if (this.dead && n) {
      n.vx = 0
      n.vy = 0
    }
    if (n) {
      if (!this.landed && !this.ladder && this.side === 0) {
        if (!this.airControl && !this.dropping) n.vx = 0
        if (n.vy < 0 && !this.dropping) n.vy = 0
      } else this.dropping = false
      if (this.landed && this.side === 0 && !this.busy) {
        const k = Math.min(n.friction, 9) / 9
        if (this.L && !this.R) n.ax = f(n.ax - this.moveSpeed * k)
        else if (this.R && !this.L) n.ax = f(n.ax + this.moveSpeed * k)
      }
      if (this.airControl && !this.landed && !this.ladder && this.side === 0 && !this.busy) {
        if (this.L && !this.R) n.ax = f(n.ax - (n.airFriction / 9) * 1645)
        else if (this.R && !this.L) n.ax = f((n.airFriction / 9) * 1645 + n.ax)
      }
      if (this.ladder || this.top) {
        let cx = CELL * 0.5 + CELL * Math.floor(p.x / CELL)
        const cy = CELL * 0.5 + CELL * Math.floor(p.y / CELL)
        let d = 0
        if (!this.ladder) {
          if (this.top && this.D && !this.U && this.side === 0) {
            d = f((this.top.pos()!.x - p.x) * 0.03125)
            n.ax = f(12900 * d)
            n.vx = f(n.vx * Math.abs(d))
          }
        } else d = f((this.ladder.pos()!.x - p.x) * 0.03125)
        if (!(this.U && !this.D && this.side === 0 && this.ladder && !this.busy) || c.top) {
          if (this.D && !this.U && this.side === 0 && !this.busy && !c.bottom) {
            n.ax = f(12900 * d)
            n.vx = f(n.vx * Math.abs(d))
            n.ay = f(n.ay + this.moveSpeed)
          } else if (this.top && !this.ladder) {
            n.vy = 0
            p.y = f(Math.floor(p.y / CELL) * CELL + Math.abs(c.y1))
          }
        } else {
          n.ax = f(12900 * d)
          n.vx = f(n.vx * Math.abs(d))
          n.ay = f(n.ay - this.moveSpeed)
        }
        if (this.ladder && !this.landed) {
          const coli = this.man.system<CollisionsSystem>('COLI')!
          let toL = false,
            toR = false
          if (this.L && !this.U && !this.D) toL = coli.at(p.x - 32, p.y).some(o => o.canClimbOn)
          if (this.R && !this.U && !this.D) toR = coli.at(p.x + 32, p.y).some(o => o.canClimbOn)
          if ((this.pL || (this.L && toL)) && !this.R && this.side === 0 && !this.busy) {
            n.vx = 0
            this.side = 1
            this.sideX = f((Math.floor((cx - 32) / CELL) + 0.5) * CELL)
            this.sideY = cy
            this.climbTime = 0
            started = true
            this.play('ladder_side', true, true)
          } else if ((this.pR || (this.R && toR)) && !this.L && this.side === 0 && !this.busy) {
            n.vx = 0
            this.side = 2
            cx = (Math.floor((cx + 32) / CELL) + 0.5) * CELL
            this.sideX = f(cx)
            this.sideY = cy
            this.climbTime = 0
            started = true
            this.play('ladder_side', true, true)
          }
        }
      }
      if (this.side === 0) {
        if (this.dropping) n.airFriction = 0
        if (!this.ladder) {
          if (!this.dropping && !this.airControl) n.airFriction = 3
        } else n.airFriction = 9
      } else {
        n.airFriction = 0
        n.friction = 0
        const dx = f((this.sideX - p.x) * 0.03125),
          dy = f((this.sideY - p.y) * 0.03125)
        const s = this.sprite()
        const a = s.anim.set?.anims.get('ladder_side_l')
        const dur = a ? a.frames.length / a.fps : 0.5
        const dir = dx < 0 ? -1 : 1
        const done = (this.side === 1 && dx >= 0) || (this.side === 2 && dx <= 0)
        if (s.anim.ended()) this.play('ladder_side_last', true, false)
        const stuck = !(started || this.climbTime <= this.pauseClimbOff || n.vx !== 0 || n.vy !== 0)
        this.climbTime = f(this.climbTime + dt)
        n.gravity = false
        n.vx = this.climbTime < this.pauseClimbOff ? 0 : f((CELL / (dur - this.pauseClimbOff)) * dir)
        n.vy = Math.abs(dy) < 0.1 ? 0 : f(dy * 350)
        if (done || stuck) {
          this.side = 0
          n.vx = 0
          n.vy = 0
          n.airFriction = 3
        }
      }
    }
    this.lL = this.L
    this.lR = this.R
    this.lU = this.U
    this.lD = this.D
    this.L = this.R = this.U = this.D = false
    this.pL = this.pR = this.pU = this.pD = false
    this.touching = false
    if (!this.dead && !this.bars && !this.wasStanding) {
      if (this.landed && this.side === 0 && n && n.lastVy > 50) {
        this.play('land', true, true)
        this.busy = true
      }
    }
    this.wasStanding = this.landed || this.ladder !== null
    this.wasLadder = this.ladder !== null
    this.wasTop = this.top !== null
    if (this.busyTime > 0) {
      this.busy = true
      this.busyTime = f(this.busyTime - dt)
      if (this.busyTime <= 0) this.busy = false
    }
    this.animate()
    return true
  }
  /** 0x4308f0 (vtable +0x98) */
  animate() {
    const s = this.chunk<SpriteRenderChunk>('SPRT')
    const n = this.newt()
    if (!s || this.dead) return
    if (this.busy) {
      if (s.anim.ended()) this.busy = false
      if (this.busy) return
    }
    if (this.side !== 0) return
    let name: string
    if (!this.bars) {
      if (this.landed || (this.top && !this.ladder)) {
        if (Math.abs(n?.vx ?? 0) <= 1) {
          const cur = s.anim.anim()?.name ?? ''
          let played = false
          if (this.idleTime < 0 && s.variant === '') {
            played = this.play('idle' + ((rand() % 3) + 1), true, true)
            if (played) this.idleTime = (rand() % 2) + 5
          }
          const idles = ['idle_l', 'idle1_l', 'idle2_l', 'idle3_l', 'idle_r', 'idle1_r', 'idle2_r', 'idle3_r']
          if ((!idles.includes(cur) || s.anim.ended()) && !played) this.play('idle', true, false)
          return
        }
        name = 'walk'
      } else if (this.ladder) {
        const vy = n?.vy ?? 0
        name = Math.abs(vy) > 1 ? (vy <= 0 ? 'up_ladder' : 'down_ladder') : 'idle_ladder'
      } else if (!this.top) {
        if (Math.abs(n?.vy ?? 0) > 50 || this.dropping || s.variant === 'umbrella') name = 'fall'
        else {
          this.play('idle', true, false)
          this.idleTime = (rand() % 2) + 5
          return
        }
      } else {
        this.idleTime = (rand() % 2) + 5
        return
      }
    } else name = Math.abs(n?.vx ?? 0) > 3 ? 'bars_walk' : 'bars_idle'
    this.play(name, true, false)
    this.idleTime = (rand() % 2) + 5
  }
  override update(dt: number) {
    if (!this.characterUpdate(dt)) return true
    return this.movableUpdate()
  }
  override collide(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v11?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
  /** 0x42a5b0 */
  override v28 = () => {
    this.touching = true
  }
}

export class Grandma extends BaseCharacter {
  override readonly cls: string = 'Grandma'
  override collide(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v10?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
}
export class Cat extends BaseCharacter {
  override readonly cls: string = 'Cat'
  override collide(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v8?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
  override collidedBy(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v23?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
}
