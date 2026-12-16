/* The characters' movement: BaseMovable's update (0x43c610), BaseCharacter's (message 0x42c340, update 0x42b700, its
   animation 0x4308f0, playing one 0x42b2f0) and the ladder's visit (0x43e310). Constants: a tile is 32; moveSpeed is
   an acceleration (Granny 1645); 12900 pulls a climber to the ladder's middle.
   - Each update a character's flags from the collisions are fresh: landed (+0x40, standing on something solid, set by
     its push out), ladder (+0x44, the ladder it overlaps to climb), top (+0x48, the ladder it can stand on) and bars
     (+0x4c); BaseMovable's update keeps them as the previous ones and clears them (and a character below y 816 is
     gone).
   - Its intents, LEFT RGHT "  UP" DOWN, come as messages (its keys translated by its keyboard chunk) each update one
     is held; the first update of one is its "pressed" flag. */
import { SpriteRenderChunk, drawFrame } from '../engine/systems.ts'
import { Player, animSet } from '../engine/anim.ts'
import { isPlaying, play as playSound, rand } from '../engine/sound.ts'
import { CELL, CollisionsSystem, MessageSystem, inRect, type Vec, type CollisionChunk } from '../engine/systems.ts'
import { BaseMovable, GameObj } from './objects.ts'
import { AIChunk } from './physics.ts'
import { pickup, type Effect, type Granny, type Powerup } from './powerups.ts'
import { mouse } from '../engine/input.ts'
import { atDepth } from '../engine/gfx.ts'
import type { GameObject } from '../engine/objects.ts'
import type { SList } from '../sexp.ts'
import { AIFlag, Facing, StepOff } from './codes.ts'

const f = Math.fround
/** 0x42b020's name with its first letter in lower case, as the sounds are named */
export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

export class BaseCharacter extends BaseMovable {
  override readonly cls: string = 'BaseCharacter'
  climbTime = 0 // +0x58
  warped = false // +0x5c
  idleTime = 0 // +0x60
  touching = false // +100
  dying = false // +0x65
  L = false // +0x66
  R = false // +0x67
  U = false // +0x68
  D = false // +0x69
  pL = false // +0x6a
  pR = false // +0x6b
  pU = false // +0x6c
  pD = false // +0x6d
  pauseClimbOff = 0 // +0x70
  side = StepOff.None // +0x74: stepping off a ladder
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
  busyTime = -1 // +0x94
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
        p.facing = Facing.Left
        return
      }
      if (code === 'RGHT') {
        this.R = true
        this.pR = !this.lR
        p.facing = Facing.Right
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
      if (!this.dying && this.chunk('SPRT') && this.play('bog_die', true, true)) {
        this.dying = true
        if (n) n.useGravity = false
      }
    }
  }
  /** 0x42b2f0: an animation by name, its facing's ("_l", "_r") first, the sprite's variant's before that; `once`
      does not loop it; `sound`: its sound may play */
  play(name: string, _a: boolean, once: boolean, sound = true) {
    const s = this.sprite()
    const dir = this.pos()!.facing === Facing.Right ? '_r' : '_l'
    const loop = !once
    if (!s.variant) {
      if (s.anim.play(name + dir, loop, false, sound)) return true
      return s.anim.play(name, loop, false, sound)
    }
    const v = s.variant + '_' + name
    if (s.anim.play(v + dir, loop, false, sound)) return true
    if (s.anim.play(v, loop, false, sound)) return true
    if (s.anim.play(name + dir, loop, false, sound)) return true
    return s.anim.play(name, loop, false, sound)
  }
  /** 0x43c610 */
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
    if (this.dying && n) {
      n.vx = 0
      n.vy = 0
    }
    if (n) {
      if (!this.landed && !this.ladder && this.side === StepOff.None) {
        if (!this.airControl && !this.dropping) n.vx = 0
        if (n.vy < 0 && !this.dropping) n.vy = 0
      } else this.dropping = false
      if (this.landed && this.side === StepOff.None && !this.busy) {
        const k = Math.min(n.friction, 9) / 9
        if (this.L && !this.R) n.ax = f(n.ax - this.moveSpeed * k)
        else if (this.R && !this.L) n.ax = f(n.ax + this.moveSpeed * k)
      }
      if (this.airControl && !this.landed && !this.ladder && this.side === StepOff.None && !this.busy) {
        if (this.L && !this.R) n.ax = f(n.ax - (n.airFriction / 9) * 1645)
        else if (this.R && !this.L) n.ax = f((n.airFriction / 9) * 1645 + n.ax)
      }
      if (this.ladder || this.top) {
        let cx = CELL * 0.5 + CELL * Math.floor(p.x / CELL)
        const cy = CELL * 0.5 + CELL * Math.floor(p.y / CELL)
        let d = 0
        if (!this.ladder) {
          if (this.top && this.D && !this.U && this.side === StepOff.None) {
            d = f((this.top.pos()!.x - p.x) * 0.03125)
            n.ax = f(12900 * d)
            n.vx = f(n.vx * Math.abs(d))
          }
        } else d = f((this.ladder.pos()!.x - p.x) * 0.03125)
        if (!(this.U && !this.D && this.side === StepOff.None && this.ladder && !this.busy) || c.top) {
          if (this.D && !this.U && this.side === StepOff.None && !this.busy && !c.bottom) {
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
          if (this.L && !this.U && !this.D) toL = coli.at(f(p.x - 32), p.y).some(o => o.canClimbOn)
          if (this.R && !this.U && !this.D) toR = coli.at(f(p.x + 32), p.y).some(o => o.canClimbOn)
          if ((this.pL || (this.L && toL)) && !this.R && this.side === StepOff.None && !this.busy) {
            n.vx = 0
            this.side = StepOff.Left
            this.sideX = f((Math.floor((cx - 32) / CELL) + 0.5) * CELL)
            this.sideY = cy
            this.climbTime = 0
            started = true
            this.play('ladder_side', true, true)
          } else if ((this.pR || (this.R && toR)) && !this.L && this.side === StepOff.None && !this.busy) {
            n.vx = 0
            this.side = StepOff.Right
            cx = (Math.floor((cx + 32) / CELL) + 0.5) * CELL
            this.sideX = f(cx)
            this.sideY = cy
            this.climbTime = 0
            started = true
            this.play('ladder_side', true, true)
          }
        }
      }
      if (this.side === StepOff.None) {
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
        // the animation's length as the file's reading keeps it (0x47b880: 1 / fps times its frames, a float)
        const dur = a ? f((1 / a.fps) * a.frames.length) : 0.5
        const dir = dx < 0 ? -1 : 1
        const done = (this.side === StepOff.Left && dx >= 0) || (this.side === StepOff.Right && dx <= 0)
        if (s.anim.ended()) this.play('ladder_side_last', true, false)
        const stuck = !(started || this.climbTime <= this.pauseClimbOff || n.vx !== 0 || n.vy !== 0)
        this.climbTime = f(this.climbTime + dt)
        n.gravity = false
        n.vx = this.climbTime < this.pauseClimbOff ? 0 : f((CELL / (dur - this.pauseClimbOff)) * dir)
        n.vy = Math.abs(dy) < 0.1 ? 0 : f(dy * 350)
        if (done || stuck) {
          this.side = StepOff.None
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
    if (!this.dying && !this.bars && !this.wasStanding) {
      if (this.landed && this.side === StepOff.None && n && n.lastVy > 50) {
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
    if (!s || this.dying) return
    if (this.busy) {
      if (s.anim.ended()) this.busy = false
      if (this.busy) return
    }
    if (this.side !== StepOff.None) return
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
  override update(dt: number): boolean | Promise<boolean> {
    if (!this.characterUpdate(dt)) return true
    return this.movableUpdate()
  }
  override collide(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v11?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
  /** 0x42a520: on monkey bars (their top within -3..1 of hers) with Down held she drops 3 below them */
  override v26 = (o: GameObj, _v: Vec, _t: CollisionChunk, m: CollisionChunk) => {
    const bc = o.coli()!
    if (!m.canMonkeyWalk) return
    const top = f(bc.pos.y + bc.y0)
    const d = f(top - f(m.pos.y + m.y0))
    if (-3 < d && d < 1 && this.D) this.pos()!.y = f(top + 3 - m.y0)
  }
  /** 0x42a5b0 */
  override v28 = () => {
    this.touching = true
  }
}

export class Grandma extends BaseCharacter {
  override readonly cls: string = 'Grandma'
  powerupKind = '' // +0xa8: her powerup's kind (WATR, DOOR)
  powerup: Effect | null = null // +0xac
  /** 0x4275b0 */
  constructor() {
    super()
    this.moveSpeed = 1644
  }
  /** 0x42a600: with the watercan she waters a vine she meets by its "   2" box: it grows, and the watercan is used */
  override v14 = (o: GameObj, _v: Vec, t: CollisionChunk) => {
    const vine = o as GameObj & { growing: boolean; grow(): void }
    if (t.id !== '   2' || this.powerupKind !== 'WATR' || vine.growing) return
    const levs = this.man.system<import('./levelsystem.ts').LevelSystem>('LEVS')!
    if (levs.showOnWvin !== 0) {
      levs.showTutorial(levs.showOnWvin)
      levs.showOnWvin = 0
    }
    vine.grow()
    if (this.powerup) this.powerup.timer = -1
  }
  /** 0x4300f0: an enemy she meets (not its helper box) while her powerup protects her: BANG with the purse or the
      atom, else KICK */
  override v24 = (o: GameObj, _v: Vec, t: CollisionChunk) => {
    if (!this.powerup || !this.powerup.protects() || t.helper) return
    ;(o as GameObj & { attacker: GameObject | null }).attacker = this
    const k = this.powerup.kind()
    this.man
      .system<MessageSystem>('MSGS')!
      .post(o as unknown as import('../engine/systems.ts').Receiver, k !== 'PAN\0' && k !== 'ATOM' ? 'KICK' : 'BANG', 0)
  }
  /** 0x42cb10: a powerup she meets */
  override v21 = (o: GameObj) => pickup(this as unknown as Granny, o as Powerup)
  /** 0x42a5c0: a door with no switch opens for her key, which is then used up */
  override v19 = (o: GameObj) => {
    const d = o as GameObj & { switchId: number; openIt(): boolean }
    if (this.powerupKind === 'DOOR' && d.switchId === 0 && d.openIt() && this.powerup) this.powerup.timer = -1
  }
  reminder = 60 // +0xb0: a waiting granny's "<name>_reminder" every 60 seconds
  activeTime = 0 // +0xb4: since she was switched to or teleported
  fromX = 0 // +0xb8
  fromY = 0 // +0xbc
  trail = new Player() // +0xc0: gfx/interface/ui_arrows.ani
  pending: Promise<unknown>[] = [
    animSet('gfx/interface/ui_arrows.ani').then(a => {
      if (a) this.trail.setFile(a)
    }),
  ]
  /** 0x42c6a0: for 1.5 seconds after she was switched to or teleported, rings ("big_game") about her, 21 of them
      growing by 0.15 each, the bigger ones the first to fade (over 0.2 seconds each, at most 0.3 alpha); for the first
      quarter second they come from where she was */
  override draw() {
    const a = this.trail
    a.play('big_game', true, false)
    a.update(0)
    if (!(0.009999999776482582 < this.activeTime) || !(this.activeTime < 1.5)) return
    const p = this.pos()!
    const dx = f(p.x - this.fromX),
      dy = f(p.y - this.fromY)
    for (let i = 0; i <= 20; i++) {
      let x = p.x,
        y = p.y
      if (this.activeTime < 0.25) {
        const k = f(this.activeTime * 4)
        x = f(f(k * dx) + this.fromX)
        y = f(this.fromY + f(k * dy))
      }
      const scale = f(0.15000000596046448 * i)
      const t = f((1 - i * 0.05000000074505806) * 0.5)
      if (t < this.activeTime) {
        let al = f((1 - (this.activeTime - t) * 5) * 0.30000001192092896)
        if (!(0 <= al)) al = 0
        // at depth 8 (0x4f42f0)
        if (0 < al) atDepth(8, () => drawFrame(a, x, y, 0, al, scale, 1, 0, 0xffffff))
      }
    }
  }
  /** 0x42cf20: a teleporter sends her to its target: there at once, standing, still; the teleporter and the target
      play her name's animation, and she is unseen for 0.27 seconds */
  override v18 = (o: GameObj) => {
    const levs = this.man.system<import('./levelsystem.ts').LevelSystem>('LEVS')!
    const target = levs.teleporters.find(
      t => (t as unknown as { targetNo: number }).targetNo === (o as unknown as { targetId: number }).targetId,
    ) as GameObj | undefined
    if (!target) return
    const n = this.newt()!,
      tp = target.pos()!,
      p = this.pos()!
    this.fromX = p.x
    this.activeTime = f(0.01)
    this.fromY = p.y
    p.x = tp.x
    p.y = tp.y
    this.landed = true
    this.ladder = null
    this.top = null
    n.vx = 0
    n.vy = 0
    const who = this.name === 'Granny' ? 'granny' : this.name === 'Kamila' ? 'kamila' : this.name === 'Mavis' ? 'mavis' : ''
    if (who) {
      const ts = o.chunk<SpriteRenderChunk>('SPRT')!
      ts.anim.setBack('idle')
      ts.anim.play(who, false, true)
      target.chunk<SpriteRenderChunk>('SPRT')!.anim.play(who, false, true)
    }
    const delay = f(0.2666666805744171)
    this.sprite().delay = delay
    this.busyTime = delay
  }
  /** 0x42cce0: an air jet blows her up with an open umbrella (not stunned): "<name>_airblow" as it starts, no gravity,
      moved up 50 */
  override v20 = () => {
    if (this.powerup?.kind() !== 'UMBR') return
    const cur = this.sprite().anim.anim()?.name ?? ''
    if (cur === 'stunned_l' || cur === 'stunned_r') return
    const n = this.newt()!
    if (n.lastMoveY === 0 && !this.airControl) playSound(lowerFirst(this.name) + '_airblow')
    n.gravity = false
    n.moveY = -50
    this.dropping = false
  }
  /** 0x430080: a toggle switch she touches is sent ACTV */
  override v15 = (o: GameObj) => {
    this.man.system<MessageSystem>('MSGS')!.post(o as unknown as import('../engine/systems.ts').Receiver, 'ACTV', 0)
  }
  exiting = false // +0xa3
  noDig = false // +0x140: a tutorial's BDIG (till UDIG)
  /** 0x42c920: a cat she meets follows her (in a single-player level, the main granny) */
  override v23 = (o: GameObj) => {
    const ai = o.chunk<AICatChunk>('AISY')
    if (!ai) return
    const levs = this.man.system<import('./levelsystem.ts').LevelSystem>('LEVS')!
    this.powerup?.onCat(o)
    const t = ai.target
    if (t && t.cls === 'Grandma') {
      if (t === levs.granny || t === this || levs.multi || this !== levs.granny) return
      ai.target = null
      ai.timer = -1
    }
    if (ai.timer < 0) {
      if (ai.target !== this) ai.timer = 3
      ai.target = this
    }
    o.chunk<SpriteRenderChunk>('SPRT', 'LAST')?.anim.play('empty', true, true)
    levs.catFollows()
    playSound('kitty_follow')
  }
  /** 0x42d3a0: an open exit takes her in */
  override v17 = (o: GameObj) => {
    if (!(o as { open?: boolean }).open || this.exiting) return
    this.exiting = true
    this.sprite().visible = false
    this.busyTime = 0.4
    this.busy = true
    ;(this.man.system('LEVS') as { grannyIn?: (g: GameObject) => void }).grannyIn?.(this)
    // the exit plays her name's animation, for Granny, Kamila or Mavis
    const who = this.name === 'Granny' ? 'granny' : this.name === 'Kamila' ? 'kamila' : this.name === 'Mavis' ? 'mavis' : ''
    const facing = this.pos()!.facing === Facing.Right ? '_r' : '_l'
    if (who) o.chunk<SpriteRenderChunk>('SPRT')?.anim.play(who + facing, false, true)
  }
  act = false // +0xa0: ACTV this update
  digging = false // +0xa1
  use = false // +0xa2
  actWas = false // +0xa4
  /** 0x42c4a0 */
  override message(code: string, param?: unknown) {
    super.message(code, param)
    if (code === 'ACTV' && !this.dying) this.act = true
    else if (code === 'USE\0' && !this.dying) this.use = true
    else if (code === 'KICK') {
      // kicked: dead, unless her powerup protects her
      if (this.dying || (this.powerup && this.powerup.protects())) return
      this.act = false
      this.busy = false
      this.dying = true
      this.play('die', true, true)
    } else if (code === 'PUSH') {
      if (!this.busy && !this.dying) {
        this.play('stunned', true, true)
        this.busy = true
      }
    } else if (code === 'LMBD') {
      // a click on her: she is the one played (0x454c10)
      if (this.coli()!.contains(mouse.x, mouse.y)) {
        const levs = this.man.system<import('./levelsystem.ts').LevelSystem>('LEVS')!
        if (this !== levs.granny && !levs.multi && levs.grannies.length > 1)
          levs.selectGranny(Math.max(0, levs.grannies.indexOf(this)))
      }
    }
  }
  /** 0x42f6c0 (its dig): the tile below beside her, on her facing's side, dug while the key is held, when it can be
      dug (canDig1) and nothing solid that cannot be dug under is beside her there; else her "cannot dig" sound */
  private dig(): boolean {
    const p = this.pos()!,
      c = this.coli()!
    const coli = this.man.system<CollisionsSystem>('COLI')!
    const cx = Math.trunc(Math.floor(p.x / CELL)),
      cy = Math.trunc(Math.floor(p.y / CELL))
    const sx = p.facing === Facing.Left ? cx - 1 : cx + 1
    const px = p.facing === Facing.Left ? f(f(p.x + c.x0) - 14) : f(f(p.x + c.x1) + 14)
    const py = (cy + 1 + 0.5) * CELL
    let best: CollisionChunk | null = null,
      far = 0
    for (const o of coli.at(px, py)) {
      if (o.helper) continue
      const d = Math.abs(f(p.x - f((f(o.pos.x + o.x1) + f(o.pos.x + o.x0)) * 0.5)))
      if (far < d) {
        far = d
        best = o
      }
    }
    // 0x42f6c0: nothing to dig there, or what is there cannot be dug: she stops digging; with nothing there her
    // "cannot dig" only on the update the key was pressed (+0xa0 and not +0xa4), with what cannot be dug the rock one
    // whenever the key was not down the update before (+0xa4); neither started again while it still plays
    const who = lowerFirst(this.name)
    const say = (snd: string) => {
      if (!isPlaying(snd)) playSound(snd)
    }
    if (!best || !best.canDig1) {
      this.digging = false
      if (!best) {
        if (this.act && !this.actWas) say(who + '_cannotdig')
      } else if (!this.actWas) say(who + '_cannotdig_rock')
      return false
    }
    // something solid that cannot be dug under beside her there: the plain "cannot dig" as above (still digging)
    if (sx < 25 && cy < 17 && sx >= 0 && cy >= 0)
      for (const o of coli.cell(sx, cy))
        if (!o.helper && o.solid && !o.canDigUnder) {
          if (this.act && !this.actWas) say(who + '_cannotdig')
          return false
        }
    ;(best.obj as { digger?: GameObject }).digger = this
    this.man.system<MessageSystem>('MSGS')!.post(best.obj, 'DIG1', 0)
    this.busy = true
    this.play('dig', true, true)
    return true
  }
  override update(dt: number): boolean | Promise<boolean> {
    const levs = this.man.system<import('./levelsystem.ts').LevelSystem>('LEVS')!
    if (this.exiting) {
      this.busyTime = f(this.busyTime - dt)
      this.busy = this.busyTime > 0
      if (!this.busy) return levs.finish().then(() => true)
      return true
    }
    if (this.bars) {
      this.act = false
      this.use = false
      this.digging = false
    }
    if (!this.powerup) {
      const t = this.chunk<import('../engine/systems.ts').TextRenderChunk>('TEXT')
      if (t) t.text = ''
    } else if (!this.powerup.update(dt)) {
      this.powerup.end()
      this.powerup = null
    }
    if (this.dying) {
      const n = this.newt()
      this.busy = true
      if (n) {
        n.vy = 0
        n.gravity = false
      }
      if (this.sprite().anim.ended()) {
        this.dead = true
        return levs.grannyDied(this).then(() => false)
      }
    }
    const c = this.coli()!
    if (this.landed || this.bars) {
      c.canStandOnLadder = true
      c.canClimb = true
      c.canMonkeyWalk = true
    }
    if (!this.characterUpdate(dt)) return true
    if (!this.landed) this.act = this.use = this.digging = false
    if (this.act && !this.noDig) {
      this.digging = true
      this.newt()!.vx = 0
    }
    if (this.lU || this.lD || this.lL || this.lR) {
      this.digging = false
      this.chunk<SpriteRenderChunk>('SPRT', 'GARR')?.anim.play('hidden', true, true)
    }
    // a dig not started this update frees her if the key was down the update before (0x42fdb9)
    const dug = this.digging && this.dig()
    if (!dug && this.actWas) this.busy = false
    this.actWas = this.act
    this.act = this.use = false
    const died = this.movableUpdate() ? null : levs.grannyDied(this)
    // moving along the ground starts the level's clock (0x44ff50)
    const then = () => {
      const n = this.newt()!
      if (Math.abs(n.lastVy) < f(0.1) && f(0.1) < Math.abs(n.vx)) levs.clockOn = true
      return true
    }
    // the granny played (or both, with two players): her time as it; a waiting one: her light under her and every
    // 60 seconds her reminder
    const tail = () => {
      if (levs.granny === this || levs.multi) {
        this.reminder = 60
        if (this.activeTime === 0) {
          const from = levs.granny2 ? levs.granny2.chunk<import('../engine/systems.ts').PositionChunk>('POSI')! : this.pos()!
          this.fromX = from.x
          this.fromY = from.y
        }
        this.activeTime = f(this.activeTime + dt)
      } else {
        const s = this.chunk<SpriteRenderChunk>('SPRT', 'GARR')
        if (s) {
          s.anim.play('underlight', true, false)
          if (this.reminder < f(59.9900016784668)) s.alpha = 1
          s.scale = 1
          s.visible = true
        }
        this.reminder = f(this.reminder - dt)
        if (this.reminder < 0) {
          playSound(lowerFirst(this.name) + '_reminder')
          this.idleTime = -1
          this.reminder = 60
        }
        this.activeTime = 0
      }
      return true
    }
    return died ? died.then(then).then(tail) : (then(), tail())
  }
  override collide(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v10?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
}
export class Cat extends BaseCharacter {
  override readonly cls: string = 'Cat'
  exited = false // +0xa0
  exitPlayed = false // +0xa1
  startX = 0 // +0xa4
  startY = 0 // +0xa8
  respawn = false // +0xac
  ai() {
    return this.chunk<AICatChunk>('AISY')!
  }
  /** 0x42aa10: where it starts (its own entries' position), and its moveSpeed up to 10% more or less at random */
  override loadData(l: SList | null) {
    super.loadData(l)
    const p = this.pos()
    if (p) {
      this.startX = p.x
      this.startY = p.y
    }
    const r = rand() % 1000
    this.moveSpeed = f(((r / 1000) * 0.20000000298023224 - 0.10000000149011612) * this.moveSpeed + this.moveSpeed)
  }
  /** 0x42d620: after its fall or its death, a cat is back where it started, following no one; in the cat door it
      plays "exit" and then is gone */
  override update(dt: number) {
    const s = this.sprite(),
      n = this.newt()!,
      ai = this.ai()
    if (!this.exited) {
      const ok = this.characterUpdate(dt)
      const p = this.pos()!
      const alive = this.movableUpdate()
      if (this.dying && s.anim.ended()) this.respawn = true
      if (!alive || !ok || this.respawn) {
        p.x = this.startX
        p.y = this.startY
        ai.target = null
        this.dying = false
        n.useGravity = true
        this.respawn = false
      }
      if (!this.exited) return true
    } else if (!this.exitPlayed) {
      this.exitPlayed = true
      playSound('cat_exited')
      this.play('exit', true, true)
      this.busy = true
      ai.timer = -1
      ai.target = null
    }
    return !s.anim.ended()
  }
  /** 0x42ad10: within 4 of the cat door's middle, in */
  override v22 = (o: GameObj, v: Vec) => {
    if (this.exited) return
    if (Math.abs(v.x) >= 4) return
    this.pos()!.x = o.pos()!.x
    this.exited = true
    const t = this.ai().target
    ;(o as { catIn?: (g: GameObject | null) => void }).catIn?.(t && t.cls === 'Grandma' ? t : null)
  }
  override collide(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v8?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
  override collidedBy(o: GameObject, v: Vec, t: import('../engine/objects.ts').Chunk, m: import('../engine/objects.ts').Chunk) {
    ;(o as GameObj).v23?.(this, v, m as CollisionChunk, t as CollisionChunk)
  }
}

/** AICatChunk (ctor: +0x2c -1, active +0x3a; think 0x426ac0): a cat following a granny keeps near her, some way behind
    (a random 5..15 behind her facing, chosen again every 5..10 seconds or when she turns; none while either is on a
    ladder or she rides something), sending itself LEFT/RGHT, and "  UP"/DOWN on a ladder towards her height */
export class AICatChunk extends AIChunk {
  target: BaseCharacter | null = null // +0x24
  carrier: { cats: GameObject[] } | null = null // +0x28: the kitty carrier it is in
  /** 0x429760: deleted, its cat is out of the carrier's (0x46bbf0) */
  override destroyed() {
    if (this.carrier) {
      const i = this.carrier.cats.indexOf(this.obj)
      if (i >= 0) this.carrier.cats.splice(i, 1)
    }
  }
  timer = -1 // +0x2c
  turnTime = -1 // +0x30
  offset = 0 // +0x34
  facing = Facing.Left // +0x38
  aligned = false // +0x39
  active = true // +0x3a
  /** 0x4266c0: the granny it follows removed, it follows nobody */
  override removed(o: GameObject) {
    if (o === this.target) this.target = null
  }
  override think(dt: number) {
    if (!this.active) return
    const cat = this.obj as BaseCharacter
    const n = cat.newt()!,
      p = cat.pos()!,
      c = cat.coli()!
    const coli = cat.man.system<CollisionsSystem>('COLI')!
    this.timer = f(this.timer - dt)
    // the rectangles' sides floats (0x426ac0)
    const bx = f(f(p.x + c.x0) + 4),
      bw = f(c.x1 - c.x0 - 8)
    let onLadder = false,
      downOnly = false
    for (const o of inRect(coli, bx, f(f(p.y + c.y0) + 1), bw, f(c.y1 - c.y0 - 2)))
      if (o.ai & AIFlag.Climb) {
        onLadder = true
        downOnly = (o.ai & AIFlag.DownOnly) !== 0
        break
      }
    let ladderBelow = false,
      groundBelow = false
    for (const o of inRect(coli, bx, f(f(p.y + c.y1) + 10), bw, f(c.y1 - c.y0 - 20))) {
      if (o.helper) continue
      if (o.ai & AIFlag.Climb) {
        ladderBelow = true
        break
      }
      if (o.ai !== AIFlag.None && !(o.ai & AIFlag.Climb)) groundBelow = true
    }
    const g = this.target
    if (!g) return
    const gp = g.pos()!
    this.turnTime = f(this.turnTime - dt)
    if (this.turnTime < 0 || this.facing !== gp.facing) {
      this.offset = f(((rand() % 1000) / 1000) * 10 + 5)
      this.turnTime = f(5 + ((rand() % 1000) / 1000) * 5)
      if (gp.facing) this.offset = -this.offset
      this.facing = gp.facing
    }
    const gn = g.newt()
    const riding = g.wasStanding && (gn?.lastMoveY ?? 0) !== 0
    if (g.wasLadder || g.wasTop || cat.wasLadder || cat.wasTop || cat.ladder || riding) this.offset = 0
    // its height off hers is tested against 16 as a float, otherwise unrounded (0x426f1d)
    const dy = gp.y - p.y,
      ady = Math.abs(f(dy))
    let left = false,
      right = false
    if (ady >= 16) {
      if (ady > 16) {
        if (this.aligned) {
          this.aligned = false
          p.facing = p.x < gp.x ? Facing.Right : Facing.Left
        }
        if (p.facing === Facing.Left) left = true
        else right = true
      }
    } else {
      const k = riding ? 2 : 8
      if (riding) n.vx = 0
      const d = f(this.offset + gp.x) - p.x
      if (d < -k && gp.x - p.x < -k) {
        if (p.facing === Facing.Right) n.vx = 0
        p.facing = Facing.Left
        left = true
      }
      if (d <= k || gp.x - p.x <= k) this.aligned = true
      else {
        if (p.facing === Facing.Left) n.vx = 0
        p.facing = Facing.Right
        right = true
        this.aligned = true
      }
    }
    const down = dy > 16 && ((onLadder && !groundBelow) || ladderBelow)
    const up = dy < -16 && onLadder && !downOnly
    const send = (code: string) => cat.message(code)
    if (left && (!cat.ladderWas || cat.landedWas || !cat.lL) && !up && !down) send('LEFT')
    if (right && (!cat.ladderWas || cat.landedWas || !cat.lR)) {
      if (up) send('  UP')
      else if (down) send('DOWN')
      else send('RGHT')
    } else {
      if (up) send('  UP')
      if (down) send('DOWN')
    }
  }
}
