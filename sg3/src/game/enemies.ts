/* The enemies of the later worlds, ported from prog.exe: Robot (vtable "Robot"), WeinerDog, Monkey, FlyingCreature (the bat).
   Stats, art and sounds come from tiles.txt / levelskin.txt in the archive (levels.ts builds their definitions). */
import { single, ftol, rand } from './float.ts'
import { AnimSet } from './anim.ts'
import { Agent, SuperAgent, Dog, type AgentDef } from './agents.ts'
import { MovingObject, type Character, type Grandma } from './actors.ts'
import type { GameMap, MapObject, GameObject, LandTile, Rec } from './world.ts'
import type { Rect } from './geom.ts'
import { vector } from './fx.ts'
import { ActorKind, AgentMode, BatState, CharState, GrannySub, MonkeySub, Move, Side, TileType } from './codes.ts'

const COLS = 20,
  ROWS = 14

/** Robot: SuperAgent with slots 0, 1, 2, 4, 34, 47, 49 replaced. Ctor 0x4723c0: walk = walk_speed * 0.75, no monkey bars;
    its lightning sets (+0xe6c left, +0xe70 right, "lightning" looping) are drawn beside it while it walks (update 0x472730). */
export class Robot extends SuperAgent {
  zapL!: AnimSet
  zapR!: AnimSet
  init(map: GameMap) {
    super.init(map)
    this.usesMonkeyBars = false
    const z = this.game.data.sets[this.def.set + '_lightning']
    if (z) {
      this.zapL = new AnimSet(
        z.anims,
        z.left.map(k => this.game.img(k)),
        true,
      )
      this.zapR = new AnimSet(
        z.anims,
        z.right.map(k => this.game.img(k)),
        true,
      )
      this.zapL.play('lightning', false)
      this.zapR.play('lightning', false)
    }
  }
  kind() {
    return ActorKind.SuperAgent
  }
  /** slot 47 0x4727f0: a random RobotRespawn (map+0x50c, tile 109), else its own spawn; velocity and acceleration cleared */
  respawnPoints(): MapObject[] {
    return this.map!.objects.filter(o => o.type === TileType.RobotRespawn)
  }
  /** slot 49 0x472890 */
  warpedIn() {
    this.game.showTipOnce('/tips/tips/robot')
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const r = super.update(g, dt)
    if (!r || !this.zapL) return r
    if (this.state === CharState.Walk || this.state === CharState.Idle) {
      // right: +0xe70 at (x + 19, y + 4); left: +0xe6c at (x - 19, y + 4)
      const z = this.facing ? this.zapR : this.zapL
      z.advance(dt, true)
      z.draw(g, ftol(this.x) + (this.facing ? 0x13 : -0x13), ftol(this.y) + 4)
    }
    return true
  }
}

/** WeinerDog: Dog with slots 0, 1, 2, 4, 14, 31, 32, 33, 35, 47, 49 replaced. On Granny's height it locks on ("lock"), then
    charges the way it faces at 2.07 until it hits a wall ("crash"); a hole or a crash drops it through the floor and it leaves
    the map once off screen. */
export class WeinerDog extends Dog {
  charging = false // +0xe64
  charged = false // +0xe65
  holed = false // +0xe78
  crashed = false // +0xe79
  /** ctor 0x4084b0 */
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
    this.setMap(map)
    this.walk = single(2.07)
    this.respawnT = single(-1)
    this.collidesWithSolids = true
    this.canClimb = false
    this.usesMonkeyBars = false
    this.canLeaveLadderSideways = false
    this.reportsTouches = true
    this.charging = false
    this.charged = false
    this.crashed = false
  }
  kind() {
    return ActorKind.WeinerDog
  }
  /** slot 33 0x408400: the ground's factor is always 0.3 */
  groundSpeed() {
    return single(0.3)
  }
  /** slot 32 0x408890: on the ground unless it is in a hole and has not crashed */
  hasSolidContact(side: Side) {
    if (side === Side.Bottom) return !this.holed || this.crashed
    return super.hasSolidContact(side)
  }
  /** slot 14 0x408810: a solid object beside it (left or right) while charging -> "crash" */
  onContact(rec: Rec) {
    super.onContact(rec)
    if (rec.other.isSolid && (rec.side === Side.Left || rec.side === Side.Right) && !this.crashed && !this.holed) {
      this.state = CharState.Action
      this.setAnim('crash')
      this.crashed = true
      this.holed = false
    }
  }
  /** slot 31 0x4087c0: a dug hole does not hold it, it falls through */
  trapIn(_t: LandTile) {
    this.holed = true
    if (!this.randOnce) {
      this.randOnce = true
      rand()
    }
  }
  /** slot 47 0x4089c0: its own spawn */
  respawn() {
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
  }
  /** slot 49 0x4089f0 */
  warpedIn() {
    this.game.showTipOnce('/tips/tips/weiner_dog')
  }
  /** slot 35 0x408680 */
  readInput() {
    const gr = this.game.granny
    if (this.holed || this.crashed || this.state === CharState.WarpIn || this.mode === AgentMode.DogBone || !gr) return
    const dy = gr.y - this.y
    if (!(16 <= Math.abs(dy)) && !this.charging && !this.charged) {
      this.facing = this.x <= gr.x
      this.setAnim('lock')
      this.state = CharState.Action
      this.charging = true
    } else if (16 < Math.abs(dy)) {
      this.charging = false
      this.state = CharState.Free
    }
    this.inD = false
    this.inU = false
    this.inR = false
    this.inL = false
    if (this.charged) {
      if (this.facing) this.inR = true
      else this.inL = true
    }
  }
  /** slot 2 0x4088b0 */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    if (this.state === CharState.Die || this.state === CharState.Dead) return false
    if (this.holed) this.collidesWithSolids = false
    if (!super.update(g, dt)) return false // 0x4088b0: a false 0x402b80 (eaten) ends the update there
    if (this.charging || this.crashed) {
      // the lock / crash animation runs a second time per frame here
      if (!this.facingSet().advance(dt, false)) {
        if (this.charging) {
          this.charging = false
          this.charged = true
        }
        this.state = CharState.Free
        if (this.crashed) this.holed = true
        this.crashed = false
      }
      if (this.crashed) this.spotted = true
    }
    if (this.holed) this.spotted = true
    return !(this.x < -50 || 700 < this.x || 500 < this.y)
  }
}

/** Monkey (ctor 0x468e30, spawn 0x44fe10): an Agent that never catches Granny (slot 29 empty) but steals the cat following her,
    carrying it to its spawn; the shop's Monkey Off (DAT_004ef70c) makes it sit for 100 ticks and then run from Granny. */
export class Monkey extends Agent {
  msub = MonkeySub.Normal // +0xe6c
  carry: Character | null = null // +0xe68
  offT = single(150) // +0xe70: its Monkey Off spotlight
  fleeT = 0 // +0xe74
  init(map: GameMap) {
    super.init(map)
    this.walk = single(this.def.walk * 0.75)
    this.canClimb = true
    this.reportsTouches = true
    this.canLeaveLadderSideways = true
    this.usesMonkeyBars = true
    this.msub = MonkeySub.Normal
    this.carry = null
    this.offT = single(150)
  }
  /** slot 4 0x44bce0 */
  kind() {
    return ActorKind.Monkey
  }
  /** slot 29 0x44bd10: nothing */
  touchedByGranny(_g: GameObject) {}
  /** slot 47 0x469960: map+0x518 (no tile fills it) or its own spawn */
  respawnPoints(): MapObject[] {
    return []
  }
  /** slot 49 0x469a00 */
  warpedIn() {
    this.game.showTipOnce('/tips/tips/monkey')
  }
  /** (not in the game) in a hole, flung, squished, sinking, sitting for the Dog Bone, or dying */
  private down() {
    return this.mode !== AgentMode.Normal || this.state === CharState.Die || this.state === CharState.Dead
  }
  /** slot 27 0x4698a0: a cat that follows Granny is taken ("cat_steal") */
  touchedByCat(o: GameObject) {
    const cat = o as Character & { target: GameObject | null }
    if (
      cat.target !== this.game.granny ||
      this.carry ||
      this.follower ||
      this.game.power.monkey ||
      this.mode === AgentMode.DogBone
    )
      return
    if (this.down()) return // DEVIATION: see update
    this.carry = cat
    this.state = CharState.Action
    this.msub = MonkeySub.Stealing
    this.inL = !(this.x <= cat.x)
    this.setAnim('cat_steal')
  }
  /** slot 2 0x4694c0 */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (!gr) return true
    if (this.state !== CharState.Action) this.msub = MonkeySub.Normal
    // DEVIATION (not in 0x4694c0): a hole, the pan, a squish or the bog (all Action, with the agent's mode) and death end the
    // steal and Monkey Off. The game resets its sub only out of Action, so a monkey trapped or panned mid-steal kept its own
    // draw (0x4697a0), which skips the agent's hole and fall and frees it when the animation ends, cat and all; Monkey
    // Off's spotlight even put a dead one back in Action.
    // Its cat (+0xe68): in the cases the game revived, the steal it finished there cleared it, so it is cleared here too
    // and the monkey can steal again once back. A death the game did not undo (Die: the bag, the bomb, the whistle) keeps
    // it set, as in the game, and that monkey does not steal again until it is made again.
    const down = this.down()
    if (down) this.msub = MonkeySub.Normal
    if (
      this.mode === AgentMode.InHole ||
      this.mode === AgentMode.Squished ||
      this.mode === AgentMode.Flung ||
      this.mode === AgentMode.Bog
    )
      this.carry = null
    const fl = gr.follower as Character | null
    if (fl && Math.abs(fl.y - this.y) < 16 && Math.abs(fl.x - this.x) < 45 && !this.inCage) this.touchedByCat(fl)
    if (!down && this.state !== CharState.WarpIn && 0 < this.offT && this.game.power.monkey) {
      if (this.msub !== MonkeySub.MonkeyOff) {
        this.state = CharState.Action
        this.msub = MonkeySub.MonkeyOff
        this.setAnim('idle')
        this.fleeT = single(100)
      }
      if (!this.game.dim) {
        this.game.dimOn()
        this.game.animEffect('monkey_off', vector(this.x, this.y, 0), vector(), vector(), 0, true)
      }
      this.offT = single(this.offT - dt)
      if (this.offT < 0) this.game.dimOff()
    }
    return super.update(g, dt)
  }
  /** slot 3 0x469730: the bone's redraw, and its own while Monkey Off is new */
  drawOverSpotlight(g: CanvasRenderingContext2D) {
    super.drawOverSpotlight(g)
    if (this.game.power.monkey && 0 < this.offT && this.state !== CharState.WarpIn)
      this.facingSet().draw(g, ftol(this.x), ftol(this.y))
  }
  /** slot 38 0x4697a0 */
  draw(g: CanvasRenderingContext2D, dt: number): boolean {
    if (this.msub === MonkeySub.Normal) return super.draw(g, dt)
    const set = this.facingSet()
    if (this.msub === MonkeySub.Stealing) {
      if (!set.advance(dt, false)) {
        // slot 41 0x46c130: the cat follows the monkey now; Granny has lost it
        if (this.carry) {
          const c = this.carry as unknown as { follow(t: Character | null, force: boolean): boolean }
          if (c.follow(this, false)) this.follower = this.carry
        }
        this.carry = null
        if (this.game.granny) this.game.granny.follower = null
        this.state = CharState.Free
      }
    } else if (this.msub === MonkeySub.MonkeyOff) {
      set.advance(dt, true)
      this.fleeT = single(this.fleeT - dt)
      if (this.fleeT < 0) this.state = CharState.Free
    }
    set.draw(g, ftol(this.x), ftol(this.y))
    return true
  }
  /** slot 35 0x4690c0 */
  readInput() {
    const gr = this.game.granny
    if (!gr) return
    const k = this.state === CharState.Ladder ? Move.Ladder : Move.Walk
    let tx: number, ty: number
    if (!this.follower) {
      if (!this.game.power.monkey) {
        super.readInput()
        return
      }
      // Monkey Off: to 8 cells beyond Granny on the side away from her, within the screen
      const far = single(single((this.x <= gr.x ? -1 : 1) * 8.0 * 32.0) + gr.x)
      tx = far <= 0 || far < 640 ? (far <= 0 ? 0 : far) : 640
      ty = gr.y
      this.found = false
      if (16 < single(Math.sqrt((tx - this.x) ** 2 + (ty - this.y) ** 2))) this.found = this.findPath(tx, ty, k)
    } else {
      // carrying a cat: home to its spawn, where the cat is let go
      const p = this.spawn.spawnPos()
      tx = p.x
      ty = p.y
      this.found = false
      const d = single(Math.sqrt((p.x - this.x) ** 2 + (p.y - this.y) ** 2 + (p.z - this.z) ** 2))
      if (d <= 5) {
        if (d < 5) {
          const c = this.follower as unknown as { follow(t: Character | null, force: boolean): boolean }
          c.follow(null, false)
          this.follower = null
        }
      } else this.found = this.findPath(tx, ty, k)
    }
    this.inU = false
    this.inD = false
    this.inR = false
    this.inL = false
    if (!this.found) {
      this.wander()
      return
    }
    const sc = ftol(single(this.x * 0.03125)),
      sr = ftol(single(single(this.y - 16.0) * 0.03125)),
      i = sr + sc * ROWS
    if (sc < 0 || sc >= COLS || sr < 0 || sr >= ROWS) return
    const nx = single(this.link[i * 2] * 32 + 16),
      ny = single(this.link[i * 2 + 1] * 32 + 32)
    if (ny > this.y + 1.0) this.inD = true
    else if (ny < this.y - 1.0) this.inU = true
    if (nx > this.x) this.inR = true
    else if (nx < this.x) this.inL = true
  }
}

/** FlyingCreature (the bat, ctor 0x412780 + 0x412ce0, update 0x412a70): sleeps at its spawn ("idle") until Granny is within 100,
    then takes off toward her side ("starting_*") and flies a sine path ("flying_*"): x = home + dir * 5 * t,
    y = home - (t * 0.5 + 30) * sin(t / 6); it leaves the map past the screen edges. Touching Granny stuns her (0x417130,
    "strike"); her pan in the whistle's fight (sub 10) ends it with a cat fight. */
export class Bat extends MovingObject {
  anim!: AnimSet // +0xdd8
  st = BatState.Asleep // +0xddc
  t = 0 // +0xdd4
  dir = 1 // +0xde0
  gone = false // +0xde4
  constructor(
    readonly spawn: MapObject,
    readonly setName: string,
  ) {
    super()
    this.collidesWithSolids = false
    this.isSolid = false
    this.reportsTouches = true
    this.ridesPlatforms = true
  }
  init(map: GameMap) {
    const s = this.game.data.sets[this.setName]
    this.anim = new AnimSet(
      s.anims,
      s.art.map(k => this.game.img(k)),
      false,
      s.sound,
    )
    this.t = 0
    const p = this.spawn.spawnPos()
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.st = BatState.Asleep
    this.anim.play('idle')
    this.setMap(map)
  }
  /** slot 13 0x412d10 */
  getRect(): Rect {
    return { x: single(this.x - 8.0), y: single(this.y - 8.0), w: 16, h: 16 }
  }
  kind() {
    return ActorKind.Bat
  }
  /** slot 29 0x412880 */
  touchedByGranny(g: GameObject) {
    if ((g as Grandma).stun() && this.anim.sound) this.game.sfxFrom(this.anim.sound, 'strike')
  }
  /** slot 23 0x412900 */
  whacked(by: GameObject) {
    if ((by as Grandma).sub !== GrannySub.Whistle) return
    this.game.animEffect('catfight', vector(single(this.x - 32.0), single(this.y - 32.0), 0), vector(), vector())
    this.gone = true
    this.reportsTouches = false
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (!gr) return false
    const d = single(Math.sqrt((gr.x - this.x) ** 2 + (gr.y - this.y) ** 2 + (gr.z - this.z) ** 2))
    if (d < 100 && this.st === BatState.Asleep) {
      this.dir = this.x <= gr.x ? 1 : -1
      this.st = BatState.TakingOff
      this.anim.play(0 <= this.dir ? 'starting_right' : 'starting_left')
    }
    const p = this.spawn.spawnPos()
    if (this.st === BatState.Flying) {
      this.x = single(single(this.dir * 5.0 * this.t) + p.x)
      const s = single(Math.sin(single(this.t / 6.0)))
      this.y = single(p.y - single(single(this.t * 0.5 + 30.0) * s))
      this.t = single(dt + this.t)
    }
    if (!(0 <= this.x) || !(this.x <= 640)) return false
    if (this.st === BatState.Asleep) {
      this.anim.advance(dt, true)
      this.game.showTipOnce('/tips/tips/bat')
    } else if (this.st === BatState.Flying) this.anim.advance(dt, true)
    else if (this.st === BatState.TakingOff && !this.anim.advance(dt, false)) {
      this.anim.play(0 <= this.dir ? 'flying_right' : 'flying_left')
      this.st = BatState.Flying
    }
    this.anim.draw(g, ftol(this.x), ftol(this.y))
    return !this.gone
  }
}

/** the spawn tiles of these: each places one when the map is placed */
export const NEW_AGENTS: Record<string, new (spawn: MapObject, def: AgentDef) => Agent> = {
  robot: Robot,
  weinerdog: WeinerDog,
  monkey: Monkey,
}
