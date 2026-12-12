/* Moving objects, Character, Grandma and Cat, ported from prog.exe (see /home/claude/notes/port.md for the trace). */
import { single, ftol, cellOf, rand } from './float.ts'
import type { Rect, Vec } from './geom.ts'
import { AnimSet } from './anim.ts'
import { FadingParticleEffect, vector } from './fx.ts'
import { GameObject, MapObject, LandTile, type GameMap } from './world.ts'
import { playTable } from '../audio.ts'
import { ActorKind, CatSub, CharState, GrannySub, Item, Key, Side, TileType } from './codes.ts'

/** MovingGameObject 0x46e8c0 + Character 0x46e9a0-ish fields. */
export class MovingObject extends GameObject {
  vx = 0
  vy = 0
  vz = 0 // +0x78..+0x80
  ext = { x: 0, y: 0, z: 0 } // +0x60..+0x68 external velocity (platforms), cleared after each integrate
  lastExt = { x: 0, y: 0, z: 0 } // +0x6c..+0x74 the one used in the last integrate step (slot 21, 0x401630)
  ax = 0
  ay = 0
  az = 0 // +0x84..+0x8c
  dampX = 0
  dampY = 0 // damping x / y
  impX = 0
  impY = 0 // +0xdc8/+0xdcc one-frame position impulse
  constructor() {
    super()
    this.ridesPlatforms = true
    this.collidesWithSolids = true
    this.canLeaveLadderSideways = true
  }
  getVel(): Vec {
    return { x: this.vx, y: this.vy, z: this.vz }
  }
  /** slot 19 0x4015e0 */
  addVel(v: Vec) {
    this.vx = single(this.vx + v.x)
    this.vy = single(v.y + this.vy)
    this.vz = single(v.z + this.vz)
  }
  /** slot 20 0x401610 */
  setExt(v: Vec) {
    this.ext = { x: v.x, y: v.y, z: v.z }
  }
  /** slot 15 0x4015c0: join the map and the collision vector */
  setMap(m: GameMap) {
    this.map = m
    m.col.dyn.push(this)
  }

  /** 0x46d7b0 MovingGameObject::update */
  mgoUpdate(dt: number) {
    this.lastDt = dt
    this.blockedSideways = false
    this.contacts = []
    this.blockedU = false
    this.blockedR = false
    this.blockedL = false
    this.blockedD = false
    this.map!.col.gather(this, dt)
    if (!(this.impX === 0 && this.impY === 0)) {
      this.x = single(this.x + dt * this.impX)
      this.y = single(dt * this.impY + this.y)
      this.impX = 0
      this.impY = 0
    }
  }

  /** 0x46b0d0 integrate: sub-steps of at most 0.5 tick. */
  integrate(dt: number) {
    if (dt > 0) {
      let rem = dt
      do {
        const h = 0.5 <= rem ? 0.5 : rem
        this.vx = single(this.vx + h * this.ax)
        this.vy = single(this.ay * h + this.vy)
        this.vz = single(this.az * h + this.vz)
        let k = -this.dampX * h
        if (k < -1) k = -1
        this.vx = single(k * this.vx + this.vx)
        k = -this.dampY * h
        if (k < -1) k = -1
        const vy = single(k * this.vy + this.vy)
        this.vy = vy
        if (this.blockedSideways) this.vx = 0
        if (this.blockedL && this.vx < 0) this.vx = 0
        if (this.blockedR && this.vx > 0) this.vx = 0
        if (this.blockedD && vy > 0) this.vy = 0
        this.lastExt = { x: this.ext.x, y: this.ext.y, z: this.ext.z }
        this.x = single((this.vx + this.ext.x) * h + this.x)
        this.y = single((this.ext.y + this.vy) * h + this.y)
        this.z = single((this.ext.z + this.vz) * h + this.z)
        if (Math.abs(this.vx) < 1e-6) this.vx = 0
        if (Math.abs(this.vy) < 1e-6) this.vy = 0
        rem = single(rem - h)
      } while (0.0001 <= Math.abs(rem) && 0 < rem)
    }
    this.ext = { x: 0, y: 0, z: 0 }
  }
}

/** Transition table at 0x4ed508 (from -> to). */
const T = [
  '.xxxxxxxxxxxxxx',
  'x............x.',
  '.xxx.xx.x.xxxx.',
  '.xxx.xx.x.xxxx.',
  '.x..........xx.',
  '.xxxx.x.x.xxxx.',
  '.xxxx...x.xxxx.',
  '.xx..........x.',
  '.xxx.....xxxxx.',
  '.xxx.xx...xx.x.',
  '.xxx.xx.x.xxxx.',
  '.xxx.xx.x.xxxx.',
  '.x............x',
  '..............x',
  '...............',
]

export class Character extends MovingObject {
  plansFalls = true // +0x33: set by the Character ctor 0x46ef30 (agents may plan routes that drop down a ledge)
  state = CharState.Free // +0xdd0
  halfW = 8 // +0xdd4
  height = 32 // +0xdd8
  walk = 0 // +0xde8
  climbUp = single(1.3333334) // +0xdec
  climbDown = 2 // +0xdf0
  facing = false // +0x90 (true = right)
  left: AnimSet | null = null // +0xde0
  right: AnimSet | null = null // +0xde4
  animName = '' // +0x48
  walkAnim = 'walk' // +0xdfc
  fallStart = 0 // +0xe04
  follower: GameObject | null = null // +0xdf8
  inL = false
  inR = false
  inU = false
  inD = false // +0xdc0..+0xdc3
  onLadder = false
  onGround = false
  ladderBelow = false
  bars = false // +0xddd, +0xddc, +0xddf, +0xdde

  getRect(): Rect {
    const w = single(this.halfW + this.halfW)
    return { x: single(this.x - w * 0.5), y: single(this.y - this.height), w, h: this.height }
  }
  setRight(v: number) {
    const r = this.getRect()
    this.x = single(v - r.w * 0.5)
  }
  setLeft(v: number) {
    const r = this.getRect()
    this.x = single(r.w * 0.5 + v)
  }
  setTop(v: number) {
    const r = this.getRect()
    this.y = single(r.h + v)
  }
  setBottom(v: number) {
    this.y = single(v)
  }

  readInput() {}
  /** slot 40 0x401690: the cat gate it is at (only Granny's says) */
  gateQ(): GameObject | null {
    return null
  }
  /** slot 36 0x46b640 (plain names only; the powerup variants never occur in tutorial 1) */
  setAnim(name: string) {
    const cur = this.left?.cur
    if (!cur || cur.name !== name) {
      this.left?.play(name)
      this.right?.play(name)
    }
    this.animName = name
  }
  /** slot 37 0x46b320 */
  setState(n: CharState) {
    if (n > CharState.Dead || this.state > CharState.Dead) return
    if (T[this.state][n] !== 'x') return
    switch (n) {
      case CharState.Idle:
      case CharState.Walk:
        if (2.0 < this.vy && this.state !== CharState.Ladder) {
          this.setAnim('land')
          this.vy = 0
          this.state = CharState.Land
          this.ay = 0
          return
        }
        if (Math.abs(this.vx) <= 0.1) {
          this.setAnim('idle')
          this.state = CharState.Idle
          return
        }
        this.setAnim(this.walkAnim)
        this.state = CharState.Walk
        return
      case CharState.Fall:
        this.setAnim('fall')
        this.fallStart = this.y
        this.state = CharState.Fall
        return
      case CharState.Action:
        this.state = CharState.Action
        return
      case CharState.Thrown:
        this.setAnim('fall')
        this.state = CharState.Thrown
        return
      case CharState.Ladder:
        this.setAnim('up_ladder')
        this.state = CharState.Ladder
        return
      case CharState.LadderSide:
        this.setAnim('ladder_side')
        this.state = CharState.LadderSide
        return
      case CharState.BarsWalk:
        if (Math.abs(this.vx) <= 0.5) {
          if (this.state !== CharState.BarsIdle) {
            this.setAnim('bars_idle')
            this.state = CharState.BarsIdle
          }
        } else if (this.state !== CharState.BarsWalk) {
          this.setAnim('bars_walk')
          this.state = CharState.BarsWalk
        }
        return
      case CharState.Bog:
        this.setAnim('bog_die')
        this.state = CharState.Bog
        return
      case CharState.Die:
        this.setAnim('die')
        this.state = CharState.Die
        return
    }
  }

  /** slot 32 / 0x46d650 */
  hasSolidContact(side: Side) {
    return this.contacts.some(c => c.other.isSolid && c.side === side)
  }
  /** 0x46d4f0 */
  onLadderQ() {
    for (const c of this.contacts) {
      if (!c.other.isLadder) continue
      if (!(c.other.lastDt * 4.0 <= c.otherB)) continue
      const t = c.other.getRect(),
        s = c.self.getRect()
      if (single(Math.abs(single(t.w * 0.5 + t.x - (s.w * 0.5 + s.x)))) < 16) return true
    }
    return false
  }
  /** 0x46d3e0 */
  ladderBelowQ() {
    return this.contacts.some(c => c.other.isLadder && c.other.lastDt * 4.0 > c.otherB)
  }
  /** 0x46d460 */
  barsQ() {
    return this.contacts.some(c => c.other.isMonkeyBars && Math.abs(c.b - 3.0) < 3)
  }
  /** slot 33 0x46ae10 */
  groundSpeed() {
    let best = 100000,
      other = 0,
      found = false
    for (const c of this.contacts) {
      if (!c.other.isSolid && !(c.other.isLadder && c.side === Side.Bottom)) continue
      found = true
      if (c.side === Side.Bottom) {
        const g = c.other.groundFactor()
        if (g < best) best = g
      } else other = c.other.groundFactor()
    }
    if (!found) return 0
    return best <= other ? other : best
  }
  isFree(R: Rect) {
    return this.map!.col.isFree(R)
  }

  /** 0x46d890 Character::update */
  charUpdate(dt: number) {
    this.lastDt = dt
    this.mgoUpdate(dt)
    this.dampY = 0
    this.dampX = 0
    this.ax = 0
    this.ay = 0
    this.az = 0
    this.readInput()
    this.onLadder = this.onLadderQ()
    this.onGround = this.hasSolidContact(Side.Bottom)
    this.ladderBelow = this.ladderBelowQ()
    if (this.onLadder && !this.canClimb) this.onLadder = false
    const bars = this.barsQ() && this.usesMonkeyBars
    this.bars = bars
    if (this.ladderBelow && !this.onLadder && !this.inD) {
      this.vy = 0
      this.y = single(cellOf(ftol(this.y) + 3) * 32.0)
    }
    let flag = false
    let toL2e = false
    if (!this.onGround && !this.onLadder && !this.ladderBelow) {
      if (bars) {
        this.vy = 0
        this.setState(CharState.BarsWalk)
      } else if (this.state === CharState.Bog) toL2e = true
      else if (this.state === CharState.Thrown) this.ay = single(this.ay + 1.0)
      else {
        this.setState(CharState.Fall)
        this.vx = 0
        this.ay = single(this.ay + 2.0)
      }
    } else if (bars) {
      this.vy = 0
      this.setState(CharState.BarsWalk)
    } else toL2e = true
    if (toL2e) {
      if (!this.onGround) {
        if (this.ladderBelow && !this.onLadder) this.setState(CharState.Walk)
        else if (this.onLadder) {
          flag = this.state !== CharState.Ladder
          if (
            !this.ladderBelow ||
            this.state === CharState.Ladder ||
            this.state === CharState.LadderSide ||
            this.state === CharState.Free
          )
            this.setState(CharState.Ladder)
          else this.setState(CharState.Walk)
        }
      } else {
        if (this.onLadder && !this.ladderBelow) this.vy = 0
        this.setState(CharState.Walk)
      }
    }
    if (this.canClimb) {
      if ((this.onLadder && this.onGround) || this.ladderBelow) {
        const R = this.getRect()
        R.y = single(R.h / 3.0 + R.y)
        if ((this.inU && (!this.ladderBelow || this.onLadder)) || (this.inD && this.isFree(R))) {
          flag = flag || this.state !== CharState.Ladder
          this.setState(CharState.Ladder)
          if (this.ladderBelow) this.vx = 0
        }
      }
      if (this.state === CharState.Ladder && this.canLeaveLadderSideways && !flag) {
        let R = this.getRect()
        R = { x: single(R.x - 25.0), y: single(R.y + 10.0), w: 25, h: single(R.h - 20.0) }
        if (this.inL && !this.inU && !this.inD && this.isFree(R)) {
          this.setState(CharState.LadderSide)
          this.facing = false
          this.vy = 0
        } else {
          const Q = this.getRect()
          R = { x: single(Q.x + 25.0), y: single(Q.y + 10.0), w: 25, h: single(Q.h - 20.0) }
          if (this.inR && !this.inU && !this.inD && this.isFree(R)) {
            this.setState(CharState.LadderSide)
            this.facing = true
            this.vy = 0
          }
        }
      }
    }
    if (this.bars && this.inD) {
      const R = this.getRect()
      R.y = single(R.h - 4.0 + R.y)
      if (this.isFree(R)) {
        this.state = CharState.Free
        this.vx = 0
        this.y = single(dt * 14.0 + this.y)
      }
    }
    if (this.state === CharState.Ladder) {
      if (this.inD) {
        this.ay = single(this.climbDown * 0.75 + this.ay)
        if (this.animName !== 'down_ladder') this.setAnim('down_ladder')
      }
      if (this.inU) {
        this.ay = single(this.ay - this.climbUp * 0.75)
        if (this.animName !== 'up_ladder') this.setAnim('up_ladder')
      }
    }
    const st = this.state
    if (st === CharState.Idle || st === CharState.Walk || st === CharState.BarsIdle || st === CharState.BarsWalk) {
      let g = this.groundSpeed()
      if (this.bars) g = single(0.3)
      if (this.inL) {
        this.facing = false
        const q = g / 0.3 // fdiv qword [0x4cc088] = 0.3
        this.ax = single(this.ax - this.walk * (1 <= q ? 1 : q))
      } else if (this.inR) {
        this.facing = true
        const q = g / 0.3 // fdiv qword [0x4cc088] = 0.3
        this.ax = single((1 <= q ? 1 : q) * this.walk + this.ax)
      }
    }
    if (this.state === CharState.Ladder && (this.inU || this.inD)) {
      this.ax = single(((cellOf(ftol(this.x)) << 5) + 16 - this.x) * 0.05)
    }
    if (!this.onGround) {
      if (!this.ladderBelow && !this.onLadder && !this.bars) {
        if (this.state !== CharState.Thrown) {
          this.dampX = single(0.3)
          this.dampY = single(0.3)
        } else this.dampY = single(0.05)
      } else {
        this.dampY = single(0.3)
        this.dampX = single(0.3)
      }
    } else {
      const d = this.bars ? single(0.3) : this.groundSpeed()
      this.dampY = d
      this.dampX = d
    }
    // 0x46d890: a fall over 100 px plays "fall_long" from its sound set (+0xde0), once (the start is moved to 700)
    if (this.state === CharState.Fall && this.y - this.fallStart > 100) {
      this.fallStart = 700
      if (this.right?.sound) playTable(this.right.sound, 'fall_long', rand)
    }
  }

  /** |v| as used by the ladder animation gate (0x4111a0) */
  speed() {
    return Math.sqrt(this.vx * this.vx + this.vy * this.vy + this.vz * this.vz)
  }
  advance(dt: number, loop: boolean) {
    const a = this.left!.advance(dt, loop)
    const b = this.right!.advance(dt, loop)
    return this.facing ? b : a
  }
  facingSet() {
    return this.facing ? this.right! : this.left!
  }

  /** 0x46ccb0 Character::draw (also advances the animation and applies end-of-animation transitions) */
  charDraw(g: CanvasRenderingContext2D, dt: number): boolean {
    let set = this.facingSet()
    switch (this.state) {
      case CharState.Land:
        if (!this.advance(dt, false)) {
          this.setAnim('idle')
          this.state = CharState.Idle
        }
        break
      case CharState.WarpIn:
        if (!this.advance(dt, false)) {
          this.state = CharState.Idle
          this.setAnim('idle')
        } else if (0 < dt && 0.9 < rand() / 32767) {
          // a puff of "smoke_up" while warping in: x +- 16, rising at 0.5 px/tick and speeding up
          const px = single(single(single((rand() / 32767) * 32.0) - 16.0) + this.x)
          const ay = single((rand() / 32767) * -0.1)
          this.game.animEffect('smoke_up', vector(px, this.y, this.z), vector(0, -0.5, 0), vector(0, ay, 0))
        }
        break
      case CharState.Ladder:
        if (this.speed() <= 0.1) break
      // falls through
      case CharState.Idle:
      case CharState.Walk:
      case CharState.Fall:
      case CharState.Thrown:
      case CharState.BarsIdle:
      case CharState.BarsWalk:
        this.advance(dt, true)
        break
      case CharState.LadderSide:
        if (!this.advance(dt, false)) {
          this.x = single(this.facing ? this.x + 32.0 : this.x - 32.0)
          this.setAnim('idle')
          this.state = CharState.Free
        }
        break
      case CharState.Bog:
      case CharState.Die:
        if (!this.advance(dt, false)) {
          this.state = CharState.Dead
          return false
        }
        break
      case CharState.Dead:
        return false
    }
    set = this.facingSet()
    set.draw(g, ftol(this.x), ftol(this.y))
    return true
  }
}

/* ---------------- Grandma ---------------- */

export class Grandma extends Character {
  /** her <font>: the item's time over her */
  font: string | undefined = undefined
  sub = GrannySub.None // +0xe10
  keys = 0 // +0xe88
  digKey = false // +0xe92
  digCooldown = 0 // +0xe8c
  digTile: LandTile | null = null // +0xe40
  digCount = 0 // +0xe84
  cancelDig = false // +0xe93
  canFail = true // +0xe7e
  arrowT = single(90) // +0xe30
  deathMsg: string | null = null // +0xe5c: the message of whatever caught her (a dog's is empty)
  item = Item.None // +0xe14: the item she carries (a Powerup's id)
  itemSpawner: import('./items.ts').PowerupSpawn | null = null // +0xe44
  itemTime = 0 // +0xe4c: ticks left (shown as seconds over her head)
  sparkT = 0 // +0xe54: the carried item's sparkles
  pressL = false
  pressR = false
  pressU = false
  pressD = false // +0xdc4..+0xdc7: the direction went down this frame
  /** 0x417000 + Grandma::update: caught by an agent -> "die", the agent shoves; the page shows the agent's message */
  caught(by: { shove(): void }, msg: string) {
    // 0x417000: only records it (+0xe95, +0xe98, the message); Grandma::update decides
    if (this.state === CharState.Die || this.state === CharState.Dead || 0 < this.invuln) return
    this.caughtFlag = true
    this.caughtBy = by
    this.deathMsg = msg
  }
  /** 0x417130: struck (a bat): "stunned" (sub 11) for 60 ticks, unless dying, in the grace, already stunned, holding the atom
      (item 11) or in the cat fight (sub 10); the Shield takes it instead (gone, 150 ticks of grace, "shield"). True when stunned. */
  stun(): boolean {
    if (this.state === CharState.Die || this.state === CharState.Dead) return false
    if (0 < this.invuln || this.sub === GrannySub.Stunned || this.item === Item.Atom || this.sub === GrannySub.Whistle)
      return false
    if (!this.game.power.shield) {
      this.sub = GrannySub.Stunned
      this.state = CharState.Action
      this.setAnim('stunned')
      this.atomT = single(60)
      return true
    }
    this.game.power.shield = false
    this.invuln = single(150)
    this.snd('shield')
    return false
  }
  gate: GameObject | null = null // +0xe78: the cat gate she touched
  gateNow = false
  gateLast = false // +0xe7c this frame, +0xe7d last frame
  /** slot 40 0x41c310 */
  override gateQ() {
    return this.gateLast ? this.gate : null
  }
  caughtFlag = false // +0xe95
  caughtBy: { shove(): void } | null = null // +0xe98
  invuln = 0 // +0xe9c (the shield's grace after a catch)
  shieldT = single(150) // +0xf7c: the shield's spotlight (150 ticks of dimmed screen)
  safe = false // +0xe94: an agent touched her while she swung the pan (0x418710)
  inWater = false
  wasWater = false // +0xf94, +0xe91
  onIce = false
  wasIce = false // +0xf95, +0xe90
  rockWarned = false // +0xe7f: "digissues_superrock" said
  jackDepth = 0 // +0xe50: how far the jackhammer has gone down
  splashT = 0 // +0xe58
  trailT = 0 // +0xf78: the sneakers' trail
  trail: { c: HTMLCanvasElement; x: number; y: number; z: number }[] = [] // +0xf28.. / +0xf48..
  warpinSaid = false // +0xe1c
  key: AnimSet | null = null // +0xf80 the key over her head
  atomT = 0 // +0xe20
  alive = true

  constructor() {
    super()
    this.reportsTouches = true
    this.ridesPlatforms = true
    this.canClimb = true
    this.isLadder = false
    this.usesMonkeyBars = true
    this.isMonkeyBars = false
    this.pushesCrates = true
    this.walk = single(1.5)
    this.digCooldown = single(-1)
  }
  init(spawn: MapObject, map: GameMap) {
    // her spawn tile's <granny><font> (the item's time)
    this.font = this.game.data.types[spawn.tile]?.fonts?.['granny/font']
    // her spawn tile's <granny><animator> (tiles.txt <8>)
    const sets = this.game.data.sets[this.game.data.types[spawn.tile]?.extra?.['granny/animator'] ?? '']
    // 0x41ca60: +0xde0 from the art_left list built flipped, +0xde4 from art_right unflipped
    this.left = new AnimSet(
      sets.anims,
      sets.left.map(k => this.game.img(k)),
      true,
    )
    this.right = new AnimSet(
      sets.anims,
      sets.right.map(k => this.game.img(k)),
      false,
      sets.sound,
    ) // one set carries the sounds
    this.facing = true
    this.sub = GrannySub.None
    this.state = CharState.WarpIn
    this.setAnim('warpin')
    const p = spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = 0
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.setMap(map)
    // +0xf80 the key carried over her head (tiles.txt <8><granny><keyanim>)
    const k = this.game.data.sets[this.game.data.types[spawn.tile]?.extra?.['granny/keyanim'] ?? '']
    if (k) {
      this.key = new AnimSet(
        k.anims,
        k.art.map(x => this.game.img(x)),
        false,
      )
      this.key.play('idle', false)
    }
  }
  /** 0x418670: no velocity or acceleration, state 0 */
  halt() {
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.ax = 0
    this.ay = 0
    this.az = 0
    this.state = CharState.Free
    this.sub = GrannySub.None
  }
  /** slot 35 0x418470: the held directions (opposite keys cancel) and the ones newly pressed this frame */
  readInput() {
    if (this.sub === GrannySub.Whistle) {
      this.inR = false
      this.inL = false
      this.inU = false
      this.inD = false
      return
    }
    const k = this.keys
    let was = this.inD
    this.inD = (k & Key.D) !== 0 && (k & Key.U) === 0
    this.pressD = !was && this.inD
    was = this.inU
    this.inU = (k & Key.U) !== 0 && (k & Key.D) === 0
    this.pressU = !was && this.inU
    was = this.inL
    this.inL = (k & Key.L) !== 0 && (k & Key.R) === 0
    this.pressL = !was && this.inL
    was = this.inR
    this.inR = (k & Key.R) !== 0 && (k & Key.L) === 0
    this.pressR = !was && this.inR
    this.digKey = (k & Key.Dig) !== 0
  }
  /** slot 36 0x417250: carrying an item swaps in its variant of idle/walk/ladder (the key has no ladder variants; the
      jackhammer also has fall/ladder_side/bars/land ones, the atom has every one) */
  setAnim(name: string) {
    const it = this.item
    const PRE: Record<number, string> = {
      1: 'key_',
      2: 'umbrella_',
      3: 'watercan_',
      4: 'jackhammer_',
      5: 'purse_',
      6: 'bomb_',
      8: 'bag_',
      9: 'walker_',
    }
    if (it === Item.Atom) name = 'atom_' + name
    else if (
      it === Item.Jackhammer &&
      (name === 'fall' || name === 'ladder_side' || name === 'bars_idle' || name === 'bars_walk' || name === 'land')
    )
      name = 'jackhammer_' + name
    else if (it !== Item.None && (name === 'idle' || name === 'walk' || name === 'up_ladder' || name === 'down_ladder')) {
      if (it === Item.Key) {
        if (name !== 'up_ladder' && name !== 'down_ladder') name = 'key_' + name
      } else if (PRE[it]) name = PRE[it] + name
    }
    super.setAnim(name)
  }
  /** 0x41b7e0: take an item (dropping the one she has, which goes back to its spawn point); always succeeds */
  pickup(id: Item, spawner: import('./items.ts').PowerupSpawn, time: number): boolean {
    if (this.item !== Item.None) this.dropItem(true)
    this.itemTime = time
    this.item = id
    this.itemSpawner = spawner
    if (id === Item.Sneakers) {
      this.walk = single(2.25)
      this.climbUp = single(2)
      this.climbDown = single(3)
    } // the sneakers
    this.game.itemPicked(id) // 0x423640
    const SND: Record<number, string> = {
      1: 'pickup_key',
      2: 'pickup_umbrella',
      3: 'pickup_watercan',
      4: 'pickup_jackhammer',
      5: 'pickup_purse',
      6: 'pickup_bomb',
      8: 'pickup_shoppingbag',
      9: 'pickup_walker',
      11: 'pickup_atom',
    }
    if (SND[id]) this.game.sfxFrom(this.right?.sound, SND[id]) // FUN_004038b0 on +0xde0: a sound only
    return true
  }
  /** 0x418c10: let go of the item (back to its spawn point when asked), and drop its idle/walk variant */
  dropItem(respawn: boolean) {
    const it = this.item
    if (it === Item.None) return
    if (it === Item.Sneakers) {
      this.walk = single(1.5)
      this.climbUp = single(1.3333334)
      this.climbDown = single(2)
    } else if (it === Item.Jackhammer) this.digCooldown = single(30)
    this.item = Item.None
    if (respawn) this.itemSpawner?.respawn()
    if (this.state === CharState.Idle) {
      this.setAnim('idle')
      return
    }
    if (this.state !== CharState.Walk && this.sub !== GrannySub.Unused1) {
      if (this.sub === GrannySub.UmbrellaFloat || this.sub === GrannySub.UmbrellaUnfold) {
        this.state = CharState.Walk
        this.sub = GrannySub.None
        this.setState(CharState.Fall)
        this.vx = 0
      }
      return
    }
    this.setAnim('walk')
  }
  /** the carried item's sparkles (0x418d30, timer +0xe54): every 0..2 ticks while she moves faster than 1 px/tick */
  private sparkle(dt: number) {
    this.sparkT = single(this.sparkT - dt)
    if (this.item === Item.None || !(this.sparkT < 0)) return
    if (!(1 < single(this.speed()))) return
    let img: string | null = null
    switch (this.item) {
      case Item.Key:
        img = 'fx_yellow'
        break
      case Item.Umbrella:
      case Item.Jackhammer:
      case Item.Bomb:
        img = 'fx_white'
        break
      case Item.WateringCan:
        img = 'fx_blue'
        break
      case Item.Pan:
        img = rand() / 32767 <= 0.5 ? 'fx_blue' : 'fx_yellow'
        break
    }
    if (img) {
      if (0.8 < rand() / 32767) img = 'fx_white'
      if (0 < dt) {
        const sx = rand() / 32767 <= 0.5 ? 4 : 0
        const sy = rand() / 32767 <= 0.5 ? 4 : 0
        const ry = rand(),
          rx = rand()
        const px = single(single(this.x - 8.0) + single((rx / 32767) * 16.0))
        const py = single(single(this.y - 24.0) + single((ry / 32767) * 16.0))
        this.game.addParticle(
          new FadingParticleEffect(
            this.game.img(img),
            { x: sx, y: sy, w: 4, h: 4 },
            vector(px, py, 0),
            vector(single(this.vx * 0.25), -1, 0),
            vector(0, 0.1, 0),
            10,
            0,
            1,
          ),
        )
      }
    }
    const r = rand()
    this.sparkT = single(r / 32767 + r / 32767)
  }
  /** after drawing (0x41a5ec): the item's time runs out (not while stepping off a ladder); its seconds show over her head */
  private itemTimer(dt: number) {
    if (this.item === Item.None) return
    this.itemTime = single(this.itemTime - dt)
    if (this.state === CharState.LadderSide) return
    if (this.itemTime < 0) {
      this.game.itemTimeout() // 0x423700
      this.dropItem(true)
      if (this.sub !== GrannySub.Jackhammer) {
        this.setAnim('item_disappear')
        this.state = CharState.Action
        this.sub = GrannySub.ItemVanish
      }
      return
    }
    const off = 49 <= this.y ? 49 : 0
    const s = String(ftol(this.itemTime / 30.0))
    const t = this.game.text
    this.game.text.draw(s, ftol(this.x - Math.trunc(t.width(s, this.font) / 2)), ftol(this.y - off), 1, undefined, this.font)
  }
  /** slot 25 0x41c2f0 */
  touch(o: GameObject) {
    o.touchedByGranny(this)
  }
  /** slot 4 0x41c2e0 */
  kind() {
    return ActorKind.Granny
  }
  /** slot 28 0x418710: an agent touched her. Swinging the pan (sub 7) she knocks it out and is safe this frame ("pan_hit");
      otherwise she is not safe, unless she wears the sneakers (which leave +0xe94 alone). (DAT_004ef708, a shop item that skips
      all of this, and the atom, 11, are not ported.) */
  touchedByAgent(a: GameObject) {
    if (this.game.power.bone) return // 0x418710: nothing while the Dog Bone is out
    if (this.sub === GrannySub.PanSwing) {
      ;(a as unknown as { whacked(by: GameObject): void }).whacked(this)
      this.safe = true
      this.caughtFlag = false
      this.snd('pan_hit')
      return
    }
    if (this.item === Item.Atom) {
      // the atom: the agent is knocked out ("hard_hit"), she is safe
      const ag = a as unknown as { state: number; left?: AnimSet | null; whacked(by: GameObject): void }
      if (ag.state !== CharState.Dead && ag.state !== CharState.Die && ag.left?.sound)
        this.game.sfxFrom(ag.left.sound, 'hard_hit')
      ag.whacked(this)
      this.safe = true
      this.caughtFlag = false
      return
    }
    if (this.item !== Item.Sneakers) this.safe = false
  }
  /** 0x4186b0: the whistle: still, "whistle" (sub 10); when it ends every other object is whacked (0x414550) */
  whistle() {
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.ax = 0
    this.ay = 0
    this.az = 0
    this.state = CharState.Action
    this.sub = GrannySub.Whistle
    this.setAnim('whistle')
  }
  /** slot 24 0x41b520: into the bog: the item goes, "bog_die" */
  bogged(_t: LandTile) {
    this.dropItem(false)
    this.setState(CharState.Bog)
  }

  /** a sound of her sound set only (0x4038b0 on +0xde0) */
  snd(name: string, idx = -1) {
    if (this.right?.sound) playTable(this.right.sound, name, rand, idx)
  }
  /** the cell (dc, dr) away from hers: column ftol(x) / 32, row (ftol(y) - 16) / 32 (0x469d40 / 0x469d80 / 0x469f40) */
  cellRel(dc: number, dr: number) {
    const r = cellOf(ftol(this.y) - 16) + dr
    return this.map!.col.cell(cellOf(ftol(this.x)) + dc, r) as LandTile | null
  }

  /** 0x418d30 Grandma::update. Not ported: the replay (app+0xf2c5), the atom power's orbiting effects (DAT_004ef7fc, item 11),
      the shop's shield (DAT_004ef6f4) and the cat gate (+0xe7c/+0xe7d). */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    if (this.inWater && !this.wasWater) this.snd('water')
    this.wasWater = this.inWater
    if (this.onIce && !this.wasIce) this.snd('ice')
    this.wasIce = this.onIce
    this.onIce = false
    this.inWater = false
    if (this.state !== CharState.Action && this.state !== CharState.Fall && this.sub !== GrannySub.ItemVanish)
      this.sub = GrannySub.None
    // 0x419357: a catch recorded this frame (+0xe95) kills her when the timer +0xe9c is below 0, unless state 13/14, +0xe94,
    // or sub 13/10; the DAT_004ef6f4 branch (resets the timer, plays 'shield') is not ported: nothing ported sets it
    this.invuln = single(this.invuln - dt)
    if (
      this.caughtFlag &&
      this.state !== CharState.Die &&
      this.state !== CharState.Dead &&
      !this.safe &&
      this.sub !== GrannySub.Inside &&
      this.sub !== GrannySub.Whistle
    ) {
      if (!this.game.power.shield) {
        if (this.invuln < 0) {
          this.state = CharState.Die
          this.setAnim('die')
          this.caughtBy?.shove()
        }
      } else {
        // the shop's Shield (DAT_004ef6f4) takes the catch: gone, 150 ticks of grace, "shield"
        this.game.power.shield = false
        this.invuln = single(150)
        this.snd('shield')
      }
    }
    this.caughtFlag = false
    this.safe = false
    this.digKey = false
    this.digCooldown = single(this.digCooldown - dt)
    // 0x419xxx: while the Shield is new, the screen dims (game+0x4bf) for its 150 ticks
    if (this.state !== CharState.WarpIn && this.game.power.shield && 0 < this.shieldT) {
      this.game.dimOn()
      this.shieldT = single(this.shieldT - dt)
      if (this.shieldT < 0) this.game.dimOff()
    }
    this.charUpdate(dt)
    this.gateLast = this.gateNow
    this.gateNow = false // 0x419xxx: +0xe7d = +0xe7c, +0xe7c = 0
    if (this.sub === GrannySub.Inside) this.drawArrow(g, dt) // (inside an exit or a teleport the arrow's clock runs twice)
    if (this.digTile && this.cancelDig) {
      this.digTile.refill()
      this.digTile = null
      this.cancelDig = false
    }
    // the umbrella opens when she starts to fall, and steers while it floats
    if (
      this.state === CharState.Fall &&
      this.item === Item.Umbrella &&
      this.sub !== GrannySub.UmbrellaFloat &&
      this.sub !== GrannySub.UmbrellaUnfold &&
      this.sub !== GrannySub.JetUnfold
    ) {
      this.sub = GrannySub.UmbrellaUnfold
      this.setAnim('umbrella_unfold')
    }
    if (!this.onGround && !this.ladderBelow && !this.bars && !this.onLadder && this.sub === GrannySub.UmbrellaFloat) {
      if (this.inL) {
        this.facing = false
        this.ax = single(this.ax - this.walk * 4.0)
      } else if (this.inR) {
        this.facing = true
        this.ax = single(this.walk * 4.0 + this.ax)
      }
      this.dampY = single(0.9)
    }
    this.sparkle(dt)
    this.splash(dt)
    if (
      (this.onGround ||
        (this.ladderBelow && !this.onLadder) ||
        (this.onLadder && (this.state === CharState.Walk || this.state === CharState.Idle))) &&
      !this.bars
    ) {
      if (this.state === CharState.Action && this.sub === GrannySub.Dig) {
        if (this.inL || this.inR || this.inU || this.inD) {
          this.state = CharState.Free
          this.cancelDig = true
        }
      } else if (
        !this.digKey ||
        this.state === CharState.Die ||
        this.state === CharState.Dead ||
        this.sub === GrannySub.Stunned
      ) {
        this.canFail = true
        this.rockWarned = false
      } else this.useItem()
    }
    if (this.x < 10) {
      this.x = 10
      this.vx = 0
    }
    if (630 < this.x) {
      this.x = 630
      this.vx = 0
    }
    if (640 < this.y && this.state !== CharState.Die && this.state !== CharState.Dead) {
      this.state = CharState.Die
      this.deathMsg = this.game.str('strings/fallen')
      this.game.fell(this.deathMsg)
      this.snd('offscreen')
    }
    if (this.state === CharState.Action && this.sub === GrannySub.ItemVanish) {
      this.dampX = 0
      this.dampY = 0
    } // +0x50/+0x54: no damping while the item vanishes
    this.integrate(dt)
    this.trailT = single(this.trailT - dt)
    if (!this.draw(g, dt)) {
      this.alive = false
      if (this.state === CharState.Dead) this.game.fell(this.deathMsg ?? '')
      return false
    }
    this.drawArrow(g, dt)
    this.itemTimer(dt)
    // the level's first warp-in line, once she has warped in (+0xe1c): a random one of sfx granny/warpin_<world>; entry 0 (silence)
    // while Dr. Meow is still to speak (0x413cc0) or in a tutorial (game+0x4cd)
    if (this.state !== CharState.WarpIn && !this.warpinSaid) {
      if (!this.game.drMeowCanPlay() && !this.game.data.tutorial) this.snd('warpin_' + this.game.world)
      else this.snd('warpin_' + this.game.world, 0)
      this.warpinSaid = true
    }
    return true
  }

  /** the dig key with an item (0x419e08..0x41a05f): the jackhammer digs down, the pan swings, the bomb is put down, the bag is
      thrown; anything else digs (0x41a05f) */
  useItem() {
    const it = this.item
    if (it === Item.Jackhammer) {
      let below = this.cellRel(0, 1)
      const bl = this.cellRel(-1, 1),
        br = this.cellRel(1, 1)
      if (bl && bl.typeId() === TileType.Lava) below = null
      if (!(br && br.typeId() === TileType.Lava) && below) {
        const t = below.typeId()
        if (t === 2 || t === 1) {
          if (t === 1 && below.hasOcc()) below.refill()
          if (this.sub !== GrannySub.Jackhammer) {
            this.jackDepth = 0
            this.state = CharState.Action
            this.sub = GrannySub.Jackhammer
            this.setAnim('jackhammer_dig')
          }
        } else if (t === 0x3c && !this.rockWarned) {
          this.snd('digissues_superrock')
          this.rockWarned = true
        }
      }
      this.digCooldown = single(-1)
    } else if (it === Item.Pan) {
      if (this.sub !== GrannySub.PanSwing) {
        this.state = CharState.Action
        this.sub = GrannySub.PanSwing
        this.setAnim('purse_swing')
      }
      this.digCooldown = single(-1)
    } else if (it === Item.Bomb) {
      this.sub = GrannySub.PlaceBomb
      this.state = CharState.Action
      this.setAnim('bomb_placing')
      this.digCooldown = single(30)
    } else if (it === Item.ShoppingBag) {
      if (this.digCooldown < 0) {
        this.sub = GrannySub.BagThrow
        this.state = CharState.Action
        this.setAnim('bag_throw')
        this.digCooldown = single(30)
      }
    } else if (this.digCooldown < 0) this.startDig()
  }

  /** 0x419b00..: while she moves in water, a white splash every 0..2 ticks (only when it is drawn does the clock restart) */
  private splash(dt: number) {
    this.splashT = single(this.splashT - dt)
    if (!this.inWater || !(this.splashT < 0)) return
    if (!(1 < single(this.speed())) || !(0 < dt)) return
    const sx = rand() / 32767 <= 0.5 ? 4 : 0
    const sy = rand() / 32767 <= 0.5 ? 4 : 0
    const ry = rand(),
      rx = rand()
    const px = single(single(this.x - 8.0) + single((rx / 32767) * 16.0))
    const py = single(single(this.y - 8.0) + single((ry / 32767) * 8.0))
    this.game.addParticle(
      new FadingParticleEffect(
        this.game.img('fx_white'),
        { x: sx, y: sy, w: 4, h: 4 },
        vector(px, py, 0),
        vector(single(this.vx * 0.1), single(-0.6), 0),
        vector(0, single(0.1), 0),
        15,
        0,
        1,
      ),
    )
    const r = rand()
    this.splashT = single(r / 32767 + r / 32767)
  }

  /** dig start, 0x41a05f..0x41a403 */
  startDig() {
    const saved = this.x
    const col = cellOf(ftol(this.x))
    let off: number
    if (this.facing) {
      if (cellOf(ftol(this.x + 20.0)) === col) this.x = single(col * 32.0 + 16.0)
      off = 20
    } else {
      if (cellOf(ftol(this.x - 20.0)) === col) this.x = single(col * 32.0 + 16.0)
      off = -20
    }
    const m = this.map!.col
    let target = m.cell(cellOf(ftol(this.x + off)), cellOf(ftol(this.y - 16.0)) + 1) as LandTile | null
    const front = m.cell(cellOf(ftol(this.x + off)), cellOf(ftol(this.y - 16.0))) as LandTile | null
    if ((608 < this.x && this.facing) || (!(32 <= this.x) && !this.facing)) target = null
    if (!(front && front.solidQ()) && target && target.canDig()) {
      this.keys = 0
      this.digCount = 0
      this.setState(CharState.Action)
      this.sub = GrannySub.Dig
      this.setAnim('dig')
      if (front && front.typeId() === TileType.BonusFlower)
        (front as unknown as { trample(t: number): void }).trample(single(300))
      this.digTile = target
      target.setStage(1, 11)
      return
    }
    if (!this.canFail) return
    this.x = saved
    if (!target) {
      if (!(front && front.solidQ())) return
      this.snd('digissues_ledge')
    } else if (!front || !front.solidQ()) {
      const t = target.typeId()
      if (target.solidQ() && (t === 1 || t === 200) && target.hasOcc()) this.snd('digissues_enemy')
      else if (target.solidQ() && t === 2) this.snd('digissues_rock')
    } else this.snd('digissues_ledge')
    this.setAnim('dig')
    this.state = CharState.Action
    this.sub = GrannySub.DigFail
    this.keys = 0
    this.canFail = false
  }

  /** 0x41aa50 Grandma::draw, then (its spotlight over) the shield bubble 0x4185c0 */
  draw(g: CanvasRenderingContext2D, dt: number): boolean {
    this.graceSeen = this.invuln
    const r = this.drawBody(g, dt)
    if (r && this.sub !== GrannySub.Stunned && this.sub !== GrannySub.Inside && !(0 < this.shieldT)) this.shieldBubble(g)
    return r
  }
  graceSeen = 0 // +0xdf4: the grace timer as the draw saw it
  /** 0x4185c0: with the Shield or in its grace, granny_shield at (x - 22, y - 36); during the grace it blinks (fmod(t, 5) < 2.5) */
  shieldBubble(g: CanvasRenderingContext2D) {
    if (!this.game.power.shield && !(0 < this.invuln)) return
    if (0 <= this.graceSeen && !(this.graceSeen % 5 < 2.5)) return
    g.drawImage(this.game.img('shield').el, ftol(this.x - 22.0), ftol(this.y - 36.0))
  }
  /** slot 3 0x41a9e0: during the spotlight she is drawn again over the dimmed screen, with the bubble */
  drawOverSpotlight(g: CanvasRenderingContext2D) {
    if (!this.game.power.shield || !(0 < this.shieldT) || this.state === CharState.WarpIn) return
    this.facingSet().draw(g, ftol(this.x), ftol(this.y))
    this.shieldBubble(g)
  }
  private drawBody(g: CanvasRenderingContext2D, dt: number): boolean {
    const set = this.facingSet()
    if (this.sub === GrannySub.None) {
      if (this.item === Item.Sneakers) this.drawTrail(g, set)
      else
        for (const t of this.trail) {
          t.x = -100
          t.y = -100
          t.z = 0
        }
      if (!this.charDraw(g, dt)) return false
      if (this.item === Item.Key && this.state !== CharState.LadderSide && this.key)
        this.key.draw(g, ftol(this.x), ftol(this.y) - 24)
      return true
    }
    switch (this.sub) {
      case GrannySub.Dig:
        if (!this.advance(dt, false)) {
          this.digCount++
          if (this.digCount === 3) {
            if (this.digTile) {
              if (this.digTile.canDig()) this.digTile.finishDig()
              this.digTile = null
            }
            this.state = CharState.Free
            this.setState(CharState.Idle)
          } else {
            this.setAnim('idle')
            this.setAnim('dig')
            if (this.digTile) this.digTile.setStage(this.digCount + 1, 11)
          }
        }
        break
      case GrannySub.Jackhammer: {
        // the jackhammer: 2 px per tick down into the cell below (its dig stage min(depth / 5, 3)); at 32 px the cell is dug
        // through and she drops into it
        set.advance(dt, true)
        this.jackDepth = single(dt + dt + this.jackDepth)
        if (this.jackDepth <= 32) {
          const below = this.cellRel(0, 1)
          if (below && below.canDig(1)) below.setStage(Math.min(Math.trunc(ftol(this.jackDepth) / 5), 3), 10)
          set.draw(g, ftol(this.x), ftol(this.y) + ftol(this.jackDepth))
          return true
        }
        const below = this.cellRel(0, 1)
        if (below && below.canDig(1)) below.finishDig()
        this.state = CharState.Free
        this.y = single(this.y + 32.0)
        break
      }
      case GrannySub.UmbrellaFloat:
        this.advance(dt, true)
        break
      case GrannySub.UmbrellaUnfold:
        if (!this.advance(dt, false)) {
          this.setAnim('umbrella_float')
          this.sub = GrannySub.UmbrellaFloat
        }
        break
      case GrannySub.JetUnfold:
        if (!this.advance(dt, false)) {
          this.setAnim('umbrella_float')
          this.state = CharState.Fall
          this.sub = GrannySub.UmbrellaFloat
        }
        break
      case GrannySub.PanSwing:
      case GrannySub.DigFail:
        if (!this.advance(dt, false)) this.state = CharState.Free
        break
      case GrannySub.PlaceBomb:
        // the bomb is down: /tiles/57/bomb (a Powerup, id 7) on the middle of her cell, owned by the bomb's spawn point
        if (!this.advance(dt, false)) {
          const spawner = this.itemSpawner
          this.dropItem(false)
          if (spawner)
            this.game.placeBomb(spawner, single(cellOf(ftol(this.x)) * 32.0 + 16.0), single(32.0 * cellOf(ftol(this.y))))
          this.setAnim('idle')
          this.state = CharState.Free
        }
        break
      case GrannySub.BagThrow:
        // the bag's throwable, from her hand (32 px ahead when facing right, 8 px up), at its own speed in her direction
        if (!this.advance(dt, false)) {
          this.game.throwBag(this)
          this.halt()
        }
        break
      case GrannySub.Whistle:
        // the whistle's end: every other object of the game is whacked by her (0x414550), then she stands (0x418670)
        if (!this.advance(dt, false)) {
          for (const o of [...this.game.objects])
            if (o !== this) (o as unknown as { whacked?: (by: GameObject) => void }).whacked?.(this)
          this.halt()
        } else this.vx = this.vy = this.vz = this.ax = this.ay = this.az = 0
        break
      case GrannySub.Stunned:
        this.advance(dt, true)
        this.atomT = single(this.atomT - dt)
        if (this.atomT < 0) this.state = CharState.Free
        break
      case GrannySub.ItemVanish:
        if (!this.advance(dt, false)) {
          this.state = CharState.Free
          this.sub = GrannySub.None
        }
        break
      case GrannySub.Inside:
        return true // inside the exit flower or a teleport: not drawn
    }
    set.draw(g, ftol(this.x), ftol(this.y))
    return true
  }

  /** the sneakers' trail (0x41aac4): every tick the frame she shows is copied into the oldest of four 68x34 buffers (drawn at
      (33, 33)), which becomes the newest; the three older ones are drawn at opacity 50, 100, 150 (of 255) at (x - 34, y - 33) */
  private drawTrail(g: CanvasRenderingContext2D, set: AnimSet) {
    while (this.trail.length < 4) {
      const c = document.createElement('canvas')
      c.width = 68
      c.height = 34
      this.trail.push({ c, x: -100, y: -100, z: 0 })
    }
    if (this.trailT < 0) {
      const t = this.trail.shift()!
      this.trail.push(t)
      const cx = t.c.getContext('2d')!
      cx.clearRect(0, 0, 68, 34)
      set.draw(cx, 33, 33)
      this.trailT = 1
      t.x = this.x
      t.y = this.y
      t.z = this.z
    }
    for (let i = 0; i < 3; i++) {
      const t = this.trail[i]
      const y = ftol(t.y - 33.0),
        x = ftol(t.x - 34.0)
      g.globalAlpha = (50 * (i + 1)) / 255
      g.drawImage(t.c, x, y)
      g.globalAlpha = 1
    }
  }

  /** 0x416f50: the blinking arrow over Granny for the first 90 ticks */
  drawArrow(g: CanvasRenderingContext2D, dt: number) {
    this.arrowT = single(this.arrowT - dt)
    if (!(0 < this.arrowT)) return
    if ((ftol(this.arrowT / 10.0) & 1) === 0) return
    const y = this.y - 64.0
    if (0 <= y) g.drawImage(this.game.img('granny_arrow').el, ftol(this.x) + 16, ftol(y))
    else g.drawImage(this.game.img('granny_rotated_arrow').el, ftol(this.x) - 32, ftol(this.y))
  }
}

/* ---------------- Cat ---------------- */

export class Cat extends Character {
  sub = CatSub.Waiting // +0xe38
  target: Character | null = null // +0xe44
  doorX = single(-1) // +0xe08
  offX = 0
  offY = 0 // +0xe14, +0xe18
  retarget = 0 // +0xe28
  foundT = 0 // +0xe48
  cryT = 0 // +0xe0c: the last stationary cat's cry clock (0 at init: the first cry comes at once)
  randomWait = 0 // +0xe30: rand() * 5000 at init, never read by the cat
  fallT = single(-1) // +0xe10 respawn timer
  spawn: MapObject
  seek = false // +0xe3c

  constructor(spawn: MapObject) {
    super()
    this.spawn = spawn
    this.halfW = 6
  }
  getRect(): Rect {
    const w = single(this.halfW + this.halfW)
    return { x: single(this.x - w * 0.5), y: single(this.y - 16.0), w, h: 16 }
  }
  /** slot 0 0x404420 */
  init(setName: string, map: GameMap) {
    const s = this.game.data.sets[setName]
    // the cat XML swaps the names: +0xde4 is built from art_left (unflipped), +0xde0 from art_right (flipped)
    this.right = new AnimSet(
      s.anims,
      s.left.map(k => this.game.img(k)),
      false,
      s.sound,
    )
    this.left = new AnimSet(
      s.anims,
      s.right.map(k => this.game.img(k)),
      true,
    )
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = 0
    this.setMap(map)
    this.randomWait = single((rand() / 32767) * 5000.0)
    this.offX = single((rand() / 32767) * 32.0 - 16.0)
    this.offY = 0
    this.retarget = 0
    this.sub = CatSub.Waiting
    this.state = CharState.Action
    this.cryT = 0
    this.setAnim('idle')
    this.game.idleCats++
    let r = rand()
    this.right.advance(single((r / 32767) * this.right.length()), true)
    r = rand()
    this.left.advance(single((r / 32767) * this.left.length()), true)
    this.facing = 0.5 < r / 32767
    this.halfW = 6
    this.reportsTouches = true
    this.collidesWithSolids = true
    this.canClimb = true
    this.canLeaveLadderSideways = false
    this.walk = single((rand() / 32767) * 0.75 + 1.25)
    this.foundT = 0
    this.doorX = single(-1)
  }
  /** slot 25 0x404390 */
  touch(o: GameObject) {
    o.touchedByCat(this)
  }
  /** slot 4 0x404380 */
  kind() {
    return ActorKind.Cat
  }
  /** slot 24 0x46c110: sinking in the bog */
  bogged(_t: LandTile) {
    this.setState(CharState.Bog)
  }
  /** slot 29 0x404cd0 */
  touchedByGranny(gr: GameObject) {
    if (this.target !== gr && this.follow(gr as Character, true)) {
      this.state = CharState.Idle
      if (this.right?.sound) playTable(this.right.sound, 'found', rand)
    } // 0x46c180 "found"
    ;(gr as Character).follower = this
  }
  /** 0x404c10 */
  follow(t: Character | null, force: boolean): boolean {
    if (t && this.target !== t) {
      if ((t.follower && !force) || t.state === CharState.Dead || t.state === CharState.Die) return false
      if (this.target && 0 < this.foundT) return false
      this.foundT = single(60)
    }
    // 0x404c10: the one it followed before loses its follower (slot 42, 0x46c160)
    const old = this.target
    this.target = t
    if (old && old !== t) old.follower = null
    if (this.sub === CatSub.Waiting) this.game.idleCats--
    return true
  }
  /** 0x404bb0: into a cat gate: CatSub.Gate, not colliding, at its centre, "out_door" */
  intoGate(g: GameObject) {
    if (this.sub === CatSub.Gate) return
    this.state = CharState.Action
    this.sub = CatSub.Gate
    this.collidesWithSolids = false
    this.x = single(g.getRect().x + 16.0)
    this.setAnim('out_door')
  }
  /** 0x405640: out of an opened cat gate: no longer following, idle where it is (x moved by rand() % 10 - 5) */
  idleHere() {
    const t = this.target
    this.target = null
    if (t) t.follower = null
    if (this.sub === CatSub.Waiting) this.game.idleCats--
    this.sub = CatSub.Waiting
    this.state = CharState.Action
    this.game.idleCats++
    this.setAnim('idle')
    this.collidesWithSolids = true
    this.x = single((rand() % 10) - 5 + this.x)
  }
  /** 0x404b50 */
  enterDoor(door: GameObject & { scoreCat(): void }) {
    if (this.sub === CatSub.Door) return
    this.vx = 0
    this.state = CharState.Action
    this.vy = 0
    this.sub = CatSub.Door
    door.scoreCat()
    this.setAnim('out_door')
  }

  /** slot 35 0x404710: the follow AI writes the input flags */
  readInput() {
    if (this.state === CharState.Action && this.sub === CatSub.Waiting) return
    const t = this.target
    if (!t) {
      if (this.state === CharState.WarpIn) return
      if (this.sub !== CatSub.Door) {
        this.inD = false
        this.inU = false
        this.inR = false
        this.inL = false
        if (this.sub !== CatSub.Waiting) {
          this.state = CharState.Action
          this.sub = CatSub.Waiting
          this.setAnim('idle')
        }
        this.game.idleCats++
      }
      return
    }
    if (this.state === CharState.WarpIn || this.sub === CatSub.Door) return
    if (this.offX < 0 !== t.facing) this.offX = single(this.offX * -1.0)
    let tx = t.x,
      ty = t.y
    // what it follows is at a cat gate (slot 40: Granny's, touched last frame): to the gate's x, at its height
    const gate = t.gateQ()
    if (0 < this.doorX) tx = this.doorX
    else if (gate) tx = gate.x
    else {
      tx = single(this.offX + tx)
      ty = single(this.offY + ty)
    }
    if (this.retarget < 0) {
      this.retarget = single((rand() / 32767) * 200.0 + 100.0)
      this.offX = single((rand() / 32767) * 16.0)
    }
    this.inD = false
    this.inU = false
    this.inR = false
    this.inL = false
    const ladderClose = this.state === CharState.Ladder && Math.abs(ty - this.y) < 4
    let rightNow = false
    if ((this.state !== CharState.Ladder && Math.abs(ty - this.y) < 64) || ladderClose) {
      this.seek = true
      const tight = ladderClose || 0 < this.doorX
      if (tx - this.x < (tight ? 0 : -3)) {
        this.facing = false
        this.inL = true
      }
      if (tx - this.x > (tight ? 0 : 3)) {
        this.facing = true
        rightNow = true
      }
    } else if (!(Math.abs(ty - this.y) < 64)) {
      if (this.seek) {
        this.seek = false
        this.facing = this.x < t.x
      }
      if (!this.facing) this.inL = true
      else rightNow = true
    }
    if (rightNow) this.inR = true
    if (1.0 < ty - this.y) this.inD = true
    if (ty - this.y < -1) this.inU = true
  }

  /** 0x404d70 Cat::update */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    if (this.state !== CharState.Action) this.sub = CatSub.None
    this.retarget = single(this.retarget - dt)
    this.foundT = single(this.foundT - dt)
    const gr = this.game.granny
    if (!gr) return true
    if (!this.onGround && !this.ladderBelow) this.doorX = single(-1)
    this.ax = 0
    this.ay = 0
    this.az = 0
    if (this.state !== CharState.Action || this.sub !== CatSub.Gate) this.charUpdate(dt)
    if (this.state === CharState.Ladder && Math.abs(gr.y - this.y) < 4) {
      const dx = single(gr.x - this.x)
      if (8 < Math.abs(dx)) {
        this.state = CharState.Walk
        this.x = single(dx / Math.abs(dx) + this.x)
        this.setAnim('walk')
      }
    }
    const dist = Math.sqrt((gr.x - this.x) ** 2 + (gr.y - this.y) ** 2 + (gr.z - this.z) ** 2)
    if (single(dist) < 16) this.game.catNearGranny()
    if ((this.state !== CharState.Action || this.sub !== CatSub.Gate) && this.state !== CharState.WarpIn) this.integrate(dt)
    if (this.x < 10) {
      this.x = 10
      this.facing = true
    }
    if (630 < this.x) {
      this.x = 630
      this.facing = false
    }
    if (480 < this.y) {
      if (this.target) {
        this.target.follower = null
        this.target = null
        if (this.sub === CatSub.Waiting) this.game.idleCats--
      }
      if (this.fallT < 0) this.fallT = single(120)
      const prevFallT = this.fallT
      this.fallT = single(prevFallT - dt)
      if (prevFallT - dt < 0) {
        this.state = CharState.WarpIn
        this.setAnim('spawn_in')
        this.vx = 0
        this.vy = 0
        this.vz = 0
        const p = this.spawn.spawnPos()
        this.x = p.x
        this.y = p.y
        this.z = p.z
        this.game.idleCats--
      }
    }
    // the last idle cat cries: once its timer passes 0 it sobs ("cat_cry" sound, 10 yellow tears) and Granny's arrow blinks over
    // it every 10 ticks until the timer reaches -100, then it waits 400 ticks
    if (this.game.countIdleCats() === 1 && this.state === CharState.Action && this.sub === CatSub.Waiting) {
      const prevFallT = this.cryT
      this.cryT = single(prevFallT - dt)
      if (this.cryT < 0) {
        if ((Math.trunc(Math.abs(ftol(this.cryT)) / 10) & 1) !== 0)
          g.drawImage(this.game.img('granny_arrow').el, ftol(this.x), ftol(single(this.y - 64.0)))
        const tear = this.game.img('fx_yellow')
        if (0 <= single(this.cryT + dt)) {
          // 0x46c180: "cat_cry" from the cat's sound table (+0xde0)
          if (this.right?.sound) playTable(this.right.sound, 'cat_cry', rand)
          for (let i = 0; i < 10; i++) {
            const rx = rand() / 32767 <= 0.5 ? 4 : 0
            const ry = rand() / 32767 <= 0.5 ? 4 : 0
            const py = single(single(this.y - 24.0) + single((rand() / 32767) * 16.0))
            const px = single(single(this.x - 8.0) + single((rand() / 32767) * 16.0))
            const vy = single((rand() / 32767) * -3.0)
            const r = rand() / 32767
            const vx = single(single(r + r) - 1.0)
            this.game.addParticle(
              new FadingParticleEffect(
                tear,
                { x: rx, y: ry, w: 4, h: 4 },
                vector(px, py, 0),
                vector(vx, vy, 0),
                vector(0, 0.05, 0),
                5.0,
              ),
            )
          }
        }
        if (this.cryT < -100) this.cryT = single(400)
      }
    }
    return this.draw(g, dt)
  }

  /** 0x404aa0: idle variants */
  idleVariants(dt: number) {
    if (!this.advance(dt, false)) {
      const r = rand() / 32767
      this.setAnim(r < 0.8 ? 'idle' : r < 0.95 ? 'idleB' : 'idleC')
    }
  }

  /** 0x4053f0 Cat::draw */
  draw(g: CanvasRenderingContext2D, dt: number): boolean {
    if (this.sub === CatSub.None) {
      if (this.state === CharState.WarpIn) {
        if (!this.advance(dt, false)) {
          this.sub = CatSub.Waiting
          this.state = CharState.Action
          this.setAnim('idle')
          this.game.idleCats++
        }
      } else if (this.state === CharState.Idle) this.idleVariants(dt)
      else {
        if (this.charDraw(g, dt)) return true
        this.follow(null, false)
        this.state = CharState.WarpIn
        this.setAnim('spawn_in')
        this.vx = 0
        this.vy = 0
        this.vz = 0
        const p = this.spawn.spawnPos()
        this.x = p.x
        this.y = p.y
        this.z = p.z
      }
    } else if (this.sub === CatSub.Waiting) this.idleVariants(dt)
    else if (this.sub === CatSub.Door) {
      if (!this.advance(dt, false)) {
        this.game.trigger('/tips/tutorial/1_4')
        ;(this.spawn as unknown as { pending: boolean }).pending = false // +0x5c of its spawn: rescued
        if (this.game.liveCats() === 1) {
          this.game.rescued = true
          this.game.trigger('/tips/tutorial/1_12')
          this.game.trigger('/tips/tutorial/2_6')
        }
        this.alive = false
        return false
      }
    } else if (this.sub === CatSub.Gate) this.advance(dt, false)
    this.facingSet().draw(g, ftol(this.x), ftol(this.y))
    return true
  }
}
