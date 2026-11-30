/* Grandma (vtable 0x4876e8, ctor 0x415530, init 0x415760, update 0x416c50; her key listener 0x416640 at +0xd64, its keys
   at +0xde4). Her states (+0xd74):
     0 warping in        6 falling              12 swinging the purse     18 item_disappear
     1 idle              7 landing              13 placing the bomb       19 gone (the exit, a teleport)
     2 walking           8 digging              14 on a ladder            20 sinking in the bog
     3 on the bars       9 jackhammering        15 off a ladder's side    21 a dig that cannot be made
     4 bars walking     10 umbrella open        16 caught ("die")
     5 sliding          11 umbrella opening     17 dead ("dead")
   Her items (+0xd78): 1 key, 2 umbrella, 3 watering can, 4 jackhammer, 5 purse, 6 bomb. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { node } from '../db.ts'
import { Animator } from './anim.ts'
import { Body } from './body.ts'
import { ftol, cellOf, randUnit, single } from './float.ts'
import type { GameMap, MapObject } from './map.ts'
import { Sparkle, Thrown, type ItemSpawn, type Target, type ThrowGame } from './effects.ts'
import type { Effect } from './map.ts'
import type { LandTile } from './tiles.ts'
import { fontOf, type Font } from '../ui.ts'
import { pic } from './skin.ts'
import { widthOf } from './hud.ts'
import type { Text } from '../menu.ts'
import { ActorKind, GrannyState, Item, Key, PlayMode, TileType } from './codes.ts'

type V3 = [number, number, number]

/** what Granny needs of the game */
export type GrannyGame = ThrowGame & {
  map: GameMap
  fx: { white: Img; blue: Img; yellow: Img } // Game +0xc, +0x10, +0x14
  /** Game+0x494: she cannot move (a tip is up) */
  cantMove: boolean
  /** 0x412b70: she may dig (Game+0x495 unset and no menu up) */
  canDig(): boolean
  /** 0x413420: into the actors (her bomb) */
  addActor(a: { update(g: CanvasRenderingContext2D, dt: number): boolean; kind(): ActorKind }): void
  addEffect(e: Effect): void
  /** 0x4147a0: an fx animation, behind the actors (back) or in front */
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3): void
  /** 0x422310: she died: a page says how (unless a menu is up) */
  died(msg1: string, msg2: string, msg3: string): void
  /** 0x4255d0: an item picked up (the tutorial's tips); 0x425690: her item ran out */
  pickedUp(item: Item): void
  itemTimedOut(): void
  /** the screen's words this frame */
  texts: Text[]
  /** the bomb she places (0x447830 with /tiles/57/bomb) */
  makeBomb(n: XNode, spawn: ItemSpawn | null, p: V3): void
}

const dist = (vx: number, vy: number, vz: number) => Math.sqrt(vz * vz + vy * vy + vx * vx)
const ITEM_PREFIX = ['', 'key_', 'umbrella_', 'watercan_', 'jackhammer_', 'purse_', 'bomb_']
/** setAnim's ladder animations that do not restart while they play */
const LADDERS = [
  'watercan_up_ladder',
  'jackhammer_up_ladder',
  'key_up_ladder',
  'purse_up_ladder',
  'umbrella_up_ladder',
  'bomb_up_ladder',
  'watercan_down_ladder',
  'jackhammer_down_ladder',
  'key_down_ladder',
  'purse_down_ladder',
  'umbrella_down_ladder',
  'bomb_down_ladder',
]

export class Granny extends Body {
  override right = true
  left!: Animator // +0xd6c
  rightAnim!: Animator // +0xd70
  state = GrannyState.WarpIn // +0xd74
  item = Item.None // +0xd78
  spawn!: MapObject // +0xd7c
  private arrow!: Img // +0xd80
  arrowT = 90 // +0xd84
  private font!: Font // +0xd88
  /** +0xd90: a cell not touched again until she leaves it (the bars she dropped from) */
  private lastTouched: MapObject | null = null
  /** +0xd94: the dirt she is digging */
  private digTile: LandTile | null = null
  private itemSpawn: ItemSpawn | null = null // +0xd98
  keyAnim!: Animator // +0xd9c
  private itemTime = 0 // +0xda4
  private jackT = 0 // +0xda8
  private sparkT = 0 // +0xdac
  private bubbleT = 0 // +0xdb0
  private msg = ['', '', ''] // +0xdb4, +0xdbc, +0xdc4
  anim = '' // +0xdd0: the name last played
  private digLatch = true // +0xdd8: a failed dig shows once until the key is let go
  private superLatch = false // +0xdd9
  private digCount = 0 // +0xde0 (+0xddc set beside it, never read)
  keys = 0 // +0xde4
  private digCool = -1 // +0xde8: the bomb's 30 ticks before she can dig again
  private wasOnIce = false // +0xdec
  private wasInWater = false // +0xded
  constructor(private game: GrannyGame) {
    super()
  }

  /** 0x415760 */
  static async make(game: GrannyGame, n: XNode, spawn: MapObject, at = -1) {
    const g = new Granny(game)
    const an = child(n, 'animator')!,
      sfx = child(n, 'sfx')
    g.left = await Animator.make(child(an, 'art_left')!, child(an, 'animations')!, sfx, true)
    g.rightAnim = await Animator.make(child(an, 'art_right')!, child(an, 'animations')!, null, false)
    const ka = child(n, 'keyanim')!
    g.keyAnim = await Animator.make(child(ka, 'art')!, child(ka, 'animations')!, null, false)
    g.right = true
    g.item = Item.None
    g.state = GrannyState.WarpIn
    g.setAnim('warpin', PlayMode.Once, at)
    g.jackT = 0
    ;[g.x, g.y, g.z] = spawn.spawnPoint()
    g.vx = g.vy = g.vz = 0
    g.arrow = (await pic(child(n, 'arrow')))!
    g.arrowT = 90
    g.keys = 0
    g.spawn = spawn
    g.onGround = g.ground(0, true)
    g.digTile = null
    g.font = fontOf(child(n, 'font'))!
    g.itemTime = 0
    g.digLatch = true
    g.digCool = -1
    g.wasOnIce = g.wasInWater = false
    g.inWater = false
    g.onIce = false
    g.superLatch = false
    return g
  }

  /** the side's animator that shows */
  private get cur() {
    return this.right ? this.rightAnim : this.left
  }
  /** 0x415b80: plays an animation on both sides. With an item, idle, walk and the ladders take its variant (key_ ... bomb_;
      not the key's on a ladder); a variant ladder animation already playing is not started again. */
  setAnim(name: string, mode: PlayMode, at = -1) {
    let n = name
    const varies = name === 'idle' || name === 'walk' || name === 'up_ladder' || name === 'down_ladder'
    if (this.item !== Item.None && varies && !(this.item === Item.Key && (name === 'up_ladder' || name === 'down_ladder')))
      n = (ITEM_PREFIX[this.item] ?? '') + name
    const ladder = name === 'up_ladder' || name === 'down_ladder'
    if (!(ladder && LADDERS.includes(n) && this.anim === n)) {
      this.left.play(n, mode, at)
      this.rightAnim.play(n, mode, at)
    }
    this.anim = n
    return this.cur
  }
  /** 0x416640: her key listener */
  key(code: string, down: boolean) {
    const bit = (b: number, on: boolean) => (this.keys = on ? this.keys | b : this.keys & ~b)
    switch (code) {
      case 'Enter':
      case 'Space':
        bit(Key.Dig, down && this.game.canDig())
        return
      case 'ArrowLeft':
        bit(Key.L, down && !this.game.cantMove)
        return
      case 'ArrowUp':
        bit(Key.U, down && !this.game.cantMove)
        return
      case 'ArrowRight':
        bit(Key.R, down && !this.game.cantMove)
        return
      case 'ArrowDown':
        bit(Key.D, down && !this.game.cantMove)
        return
    }
  }

  protected get map() {
    return this.game.map
  }

  /** 0x4167e0: picks up an item (from `spawn`, for `time` ticks), dropping the one she has; always taken */
  pickUp(item: Item, spawn: ItemSpawn | null, time: number) {
    if (this.item !== Item.None) this.drop(true)
    this.item = item
    this.itemSpawn = spawn
    this.itemTime = time
    this.game.pickedUp(item)
    const name = ['', 'pickup_key', 'pickup_umbrella', 'pickup_watercan', 'pickup_jackhammer', 'pickup_purse', 'pickup_bomb'][
      item
    ]
    if (name) this.left.sfx(name)
    if (this.state === GrannyState.Idle) {
      this.setAnim('item_disappear', PlayMode.Once)
      this.state = GrannyState.ItemVanish
    } else if (this.state === GrannyState.Walk || this.state === GrannyState.Slide) this.setAnim('walk', PlayMode.Loop)
    return true
  }
  /** 0x4169f0: drops her item; with `back`, its spawn makes it again */
  drop(back: boolean) {
    if (this.item === Item.None) return
    this.item = Item.None
    if (back) this.itemSpawn?.respawn()
    if (this.state === GrannyState.Idle) this.setAnim('idle', PlayMode.Once)
    else if (this.state === GrannyState.Walk || this.state === GrannyState.Slide) this.setAnim('walk', PlayMode.Loop)
    else if (this.state === GrannyState.UmbrellaFloat) {
      this.setAnim('fall', PlayMode.Once)
      this.state = GrannyState.Fall
      this.vx = 0
    }
  }
  /** 0x416b60: caught by `by` (an agent or dog): she turns to it and dies, the page to say `msgs` */
  caught(by: { x: number }, m1: string, m2: string, m3: string) {
    if (this.state === GrannyState.Caught || this.state === GrannyState.Gone) return
    this.right = this.x < by.x
    this.state = GrannyState.Caught
    this.setAnim('die', PlayMode.Once)
    this.msg = [m1, m2, m3]
  }
  /** the exit or a teleport takes her (state 19) */
  leave() {
    this.state = GrannyState.Gone
  }
  /** 0x419e70: still and standing, idle */
  stand() {
    this.state = GrannyState.Idle
    this.vx = this.vy = this.vz = 0
    this.ax = this.ay = this.az = 0
    this.onGround = true
    this.setAnim('idle', PlayMode.Once)
  }
  /** 0x45afb0 */
  kind() {
    return ActorKind.Granny
  }
  /** she has an item and where it came from */
  get itemFrom() {
    return this.itemSpawn
  }

  /** 0x416c50: false once she has died and the page is up */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.moved = false
    let sink = 0 // esp+0x24: drawn 3 lower in water
    let carry: V3 = [0, 0, 0] // the platform under her
    this.digCool = single(this.digCool - dt)
    this.ax = this.ay = this.az = 0
    if (this.state === GrannyState.Gone) {
      // gone: only the arrow, blinking
      this.arrowT = single(this.arrowT - dt)
      if (0 < this.arrowT && ftol(this.arrowT * single(0.1)) % 2 !== 0)
        g.drawImage(this.arrow.el, ftol(this.x) + 16, ftol(this.y - 64))
      return true
    }
    // the cell she is in is touched (each frame; not the one she last let go of)
    let here = this.here()
    if (here === this.lastTouched) here = null
    else {
      this.lastTouched = null
      here?.touched(this)
    }
    // what she stands on: ice, water
    const under = this.map.cell(cellOf(ftol(this.x)), cellOf(ftol(this.y) - 0x1f) + 1)
    this.wasOnIce = this.onIce
    this.wasInWater = this.inWater
    this.inWater = false
    this.onIce = false
    if (under) {
      under.under(this)
      under.stoodOn(this)
    }
    if (this.onIce && !this.wasOnIce) this.left.sfx('ice')
    if (this.inWater) {
      sink = 3
      if (!this.wasInWater) this.left.sfx('water')
    }
    // stuck in something solid: a pixel up, and again
    if (here && here.solid(this.pos, false) && !here.platform()) {
      this.y = single(this.y - 1)
      return this.update(g, dt)
    }
    // the bog
    if (this.state !== GrannyState.Bog && (!here || here.typeId() !== TileType.MonkeyBars) && this.lavaAhead(dt)) {
      this.state = GrannyState.Bog
      this.vy = 0
      this.y = single((cellOf(ftol(this.y - 16)) + 1) * 32)
      this.setAnim('bog_die', PlayMode.Once)
    }
    const st0 = this.state
    if (
      st0 === GrannyState.Idle ||
      st0 === GrannyState.Walk ||
      st0 === GrannyState.BarsIdle ||
      st0 === GrannyState.BarsWalk ||
      st0 === GrannyState.Slide ||
      st0 === GrannyState.Dig ||
      st0 === GrannyState.UmbrellaFloat
    )
      this.steer(here)
    // a dig she was making fills back in once she touches a key
    if (this.digTile && this.keys !== 0) {
      this.digTile.fill()
      this.digTile = null
    }
    this.sparkle(dt)
    if (this.state === GrannyState.Ladder) this.onLadder(dt)
    // caught or dead: she slows to a stop
    if (this.state === GrannyState.Caught || this.state === GrannyState.Dead) {
      this.ax = this.ay = this.az = 0
      this.slow(dt, this.below())
    }
    const st = this.state
    if (st === GrannyState.LadderSide) {
      this.vx = this.vy = this.vz = 0
      this.ax = this.ay = this.az = 0
      this.x = single(this.col * 32 + 16)
    } else if (st === GrannyState.Ladder) this.climb(dt)
    else carry = this.onFeet(dt, here)
    // standing on a platform's cell: on its top
    const h = this.here()
    if (h && h.platform() && h.solid(this.pos, true)) this.y = h.top()
    const vx = single(carry[0] + this.vx),
      vz = single(this.vz + carry[2])
    this.x = single(vx * dt + this.x)
    this.y = single(this.vy * dt + this.y)
    this.z = single(vz * dt + this.z)
    if (this.x < 10) {
      this.x = 10
      this.vx = 0
    }
    if (630 < this.x) {
      this.x = 630
      this.vx = 0
    }
    if (640 < this.y) {
      this.state = GrannyState.Dead
      this.msg = ["You've fallen and you can't get up!", '', '']
    }
    return this.animate(g, dt, sink)
  }

  /* walking, onto the ladders, off the bars (states 1..5, 8, 10) */
  private steer(here: MapObject | null) {
    const off = this.state === GrannyState.UmbrellaFloat || this.state === GrannyState.BarsWalk ? 0x14 : 0xc
    const k = this.keys
    const blocked = (dx: number) => {
      const x = cellOf(ftol(this.x + dx))
      const a = this.map.cell(x, cellOf(ftol(this.y) - 16)),
        b = this.map.cell(x, cellOf(ftol(this.y) - 0x18)),
        c = this.map.cell(x, cellOf(ftol(this.y) - 1))
      const p = this.pos
      return (a && a.solid(p, false)) || (b && b.solid(p, false)) || (c && c.solid(p, false))
    }
    if (k & Key.L && !(k & Key.R)) {
      this.moved = true
      this.right = false
      if (!blocked(-off)) this.ax = single(this.ax - 1.5)
    }
    if (k & Key.R && !(k & Key.L)) {
      this.moved = true
      this.right = true
      if (!blocked(off)) this.ax = single(this.ax + 1.5)
    }
    if (this.state === GrannyState.BarsIdle || this.state === GrannyState.BarsWalk) {
      // on the bars: down drops her, onto a ladder below if there is one
      const b = this.below()
      if (this.keys & Key.D && !(b && b.solid(this.pos, true))) {
        const keepX = this.x
        this.vx = 0
        this.x = single(this.col * 32 + 16)
        if (this.ladderBelow()) this.state = GrannyState.Ladder
        else {
          this.state = GrannyState.Fall
          this.setAnim('fall', PlayMode.Once)
          this.vx = 0
          this.lastTouched = here
        }
        this.x = keepX
      }
    } else {
      if (this.keys & Key.D && !(this.keys & Key.U) && this.ladderBelow()) {
        this.state = GrannyState.Ladder
        this.centre(4)
        this.keys = Key.D
      }
      if (this.keys & Key.U && !(this.keys & Key.D) && here && here.ladder()) {
        this.state = GrannyState.Ladder
        this.centre(4)
        this.keys = Key.U
      }
    }
  }
  /** esp+0x12: a left or right key moved her this frame */
  private moved = false

  /* her item sparkles as she moves; in water, bubbles */
  private sparkle(dt: number) {
    const fx = this.game.fx
    this.sparkT = single(this.sparkT - dt)
    if (this.item !== Item.None && this.sparkT < 0 && 1 < dist(this.vx, this.vy, this.vz)) {
      let im: Img | null = null
      switch (this.item) {
        case Item.Key:
          im = fx.yellow
          break
        case Item.Umbrella:
        case Item.Jackhammer:
        case Item.Bomb:
          im = fx.white
          break
        case Item.WateringCan:
          im = fx.blue
          break
        case Item.Purse:
          im = randUnit() <= 0.5 ? fx.blue : fx.yellow
          break
      }
      if (im) {
        if (0.8 < randUnit()) im = fx.white
        const sx = randUnit() <= 0.5 ? 4 : 0
        const sy = randUnit() <= 0.5 ? 4 : 0
        const y = single(single(this.y - 24) + single(randUnit() * 16))
        const x = single(single(this.x - 8) + single(randUnit() * 16))
        this.game.addSparkle(
          new Sparkle(im, [sx, sy, 4, 4], [x, y, 0], [single(this.vx * 0.25), -1, 0], [0, single(0.1), 0], 10, 0, 1),
        )
      }
      const r = randUnit()
      this.sparkT = single(r + r)
    }
    this.bubbleT = single(this.bubbleT - dt)
    if (this.inWater && this.bubbleT < 0 && 1 < dist(this.vx, this.vy, this.vz)) {
      const sx = randUnit() <= 0.5 ? 4 : 0
      const sy = randUnit() <= 0.5 ? 4 : 0
      const y = single(single(this.y - 8) + single(randUnit() * 8))
      const x = single(single(this.x - 8) + single(randUnit() * 16))
      this.game.addSparkle(
        new Sparkle(
          fx.white,
          [sx, sy, 4, 4],
          [x, y, 0],
          [single(this.vx * single(0.1)), single(-0.6), 0],
          [0, single(0.1), 0],
          15,
          0,
          1,
        ),
      )
      const r = randUnit()
      this.bubbleT = single(r + r)
    }
  }

  /* on a ladder: up, down, and off its sides */
  private onLadder(dt: number) {
    const k = this.keys
    if (k & Key.D && !(k & Key.U)) {
      this.ay = single(this.ay + 1.5)
      if (this.anim !== 'down_ladder') this.setAnim('down_ladder', PlayMode.Once)
    }
    if (this.keys & Key.U && !(this.keys & Key.D)) {
      this.ay = single(this.ay - 1)
      if (this.anim !== 'up_ladder') this.setAnim('up_ladder', PlayMode.Once)
    }
    // off the side when nothing solid is beside her there: walking onto ground, or a step down off it
    const side = (toRight: boolean) => {
      this.moved = true
      const c = this.col + (toRight ? 1 : -1)
      const p = this.pos
      let a = this.map.cell(c, cellOf(ftol(this.y - 20)))
      let b = this.map.cell(c, cellOf(ftol(this.y)))
      if (a && !a.solid(p, true)) a = null
      if (b && !b.solid(p, true)) b = null
      if (a !== b) return
      this.right = toRight
      if (a && a.solid(p, true)) return
      this.x = single(toRight ? this.x + 32 : this.x - 32)
      this.onGround = this.ground(dt, true)
      this.x = single(toRight ? this.x - 32 : this.x + 32)
      if (!this.onGround) {
        this.state = GrannyState.LadderSide
        this.setAnim('ladder_side', PlayMode.Once)
      } else {
        this.setAnim('walk', PlayMode.Once)
        this.state = GrannyState.Walk
      }
    }
    if (this.keys & Key.L && !(this.keys & Key.R) && 32 < this.x) side(false)
    if (this.keys & Key.R && !(this.keys & Key.L) && this.x < 608) side(true)
  }

  /** friction: what she stands on (or 0.3) takes dt times itself off her velocity, at most all of it */
  private slow(dt: number, c: MapObject | null) {
    let f: number
    if (!c) {
      f = single(dt * single(-0.3))
      if (f < -1) f = -1
    } else {
      f = -single(c.friction() * dt)
      if (f < -1) f = -1
    }
    this.vx = single(f * this.vx + this.vx)
    this.vy = single(f * this.vy + this.vy)
    this.vz = single(f * this.vz + this.vz)
  }

  /* climbing (state 14) */
  private climb(dt: number) {
    this.ax = single(single(this.col * 32 + 16 - this.x) * single(0.05))
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
    this.slow(dt, this.here())
    if (this.vy <= 0) {
      if (this.vy < 0) {
        // up: at the top once no ladder is under her middle (a ceiling stops her)
        this.y = single(single(this.vy + this.y) + 15)
        const c = this.here()
        const above = this.map.cell(this.col, cellOf(ftol(this.y) - 0xd) - 1)
        if (c && c.ladder() && !(above && above.solid(null, false))) {
          this.y = single(this.y - single(this.vy + 15))
          return
        }
        if (!c || !c.ladder()) {
          this.setAnim('idle', PlayMode.Once)
          this.state = GrannyState.Idle
          this.onGround = true
        }
        const b = this.below()
        if (b) {
          if (!c || !c.ladder()) {
            this.vy = 0
            this.y = single(b.row << 5)
          } else {
            const d = single(this.vy + 15)
            this.vy = 0
            this.y = single(this.y - d)
          }
        }
      }
      return
    }
    // down: off the bottom onto the ground, or falling off its end
    if (this.ground(dt, false)) {
      this.state = GrannyState.Idle
      this.setAnim('idle', PlayMode.Once)
      this.vy = 0
      this.y = single(single(cellOf(ftol(this.y)) + 1) * 32)
    }
    const c = this.here(),
      b = this.below()
    if ((!c || !c.ladder()) && (!b || !b.ladder())) {
      this.state = GrannyState.Fall
      this.setAnim('fall', PlayMode.Once)
      this.vx = 0
    }
  }

  /* every other state: the ground, falling, the umbrella, walking, the walls, the dig key; the platform she is on */
  private onFeet(dt: number, here: MapObject | null): V3 {
    let carry: V3 = [0, 0, 0]
    let onBars = false
    if (this.state === GrannyState.Jackhammer) this.ax = single(single(this.col * 32 + 16 - this.x) * single(0.05))
    if (here && here.typeId() === TileType.MonkeyBars && here !== this.lastTouched) {
      onBars = true
      this.onGround = true
      this.control = 1
    } else if (this.onGround) {
      this.onGround = this.ground(dt, true)
      if (!this.onGround) {
        this.control = 1
        if (this.item === Item.Umbrella) {
          this.state = GrannyState.UmbrellaUnfold
          this.vx = 0
          this.setAnim('umbrella_unfold', PlayMode.Once)
        } else {
          this.state = GrannyState.Fall
          this.setAnim('fall', PlayMode.Once)
          this.vx = 0
        }
      }
    } else {
      this.onGround = this.ground(dt, true)
      if (this.onGround) {
        this.setAnim('land', PlayMode.Once)
        this.state = GrannyState.Land
        this.vy = 0
        const b = this.below()
        if (b) this.y = b.top()
      }
    }
    if (!this.onGround) {
      this.air(dt)
      return carry
    }
    // on her feet: on the platform beside or the ground below her
    const bl = this.belowLeftOf(10),
      br = this.belowRightOf(10),
      l = this.leftOf(10),
      r = this.rightOf(10),
      h = this.here()
    const p = this.pos
    if (l && l.platform() && l.solid(p, true)) this.y = l.top()
    else if (r && r.platform() && r.solid(p, true)) this.y = r.top()
    else if (bl && bl.solid(p, true)) this.y = bl.top()
    else if (br && br.solid(p, true)) this.y = br.top()
    if (this.item === Item.Umbrella && h && h.typeId() === TileType.AirJet && (h as unknown as { jet(): boolean }).jet()) {
      this.state = GrannyState.UmbrellaUnfold
      this.ay = -1
    }
    if (this.state === GrannyState.Dig && this.keys & (Key.L | Key.R | Key.U | Key.D)) {
      this.state = GrannyState.Idle
      this.setAnim('idle', PlayMode.Once)
    }
    // the ground's friction; on ice, turning is slow
    const b = this.below()
    const turning = this.vx * this.ax < 0
    if (onBars) this.friction = single(0.3)
    else if (b) {
      if ((this.state === GrannyState.Slide || turning) && b.slippery()) this.control = single(0.05)
      else this.control = 1
      this.friction = single(b.friction() * this.control)
    }
    if (turning) {
      const c = this.control
      this.vx = single(single(this.ax * c) * dt + this.vx)
      this.vy = single(single(c * this.ay) * dt + this.vy)
      this.vz = single(single(c * this.az) * dt + this.vz)
    } else {
      this.vx = single(dt * this.ax + this.vx)
      this.vy = single(dt * this.ay + this.vy)
      this.vz = single(dt * this.az + this.vz)
    }
    let f = -single(dt * this.friction)
    if (f < -1) f = -1
    this.vx = single(f * this.vx + this.vx)
    this.vy = single(f * this.vy + this.vy)
    this.vz = single(f * this.vz + this.vz)
    const s = this.state
    if (
      s !== GrannyState.Idle &&
      s !== GrannyState.Walk &&
      s !== GrannyState.Slide &&
      s !== GrannyState.BarsIdle &&
      s !== GrannyState.BarsWalk &&
      s !== GrannyState.Fall &&
      s !== GrannyState.Land &&
      s !== GrannyState.UmbrellaUnfold &&
      s !== GrannyState.UmbrellaFloat
    )
      return carry
    this.pace(dt, here)
    const under = this.below()
    if (under && under.platform()) {
      const v = under.velocity()
      carry = [v[0], 0, v[2]]
    }
    this.walls()
    this.digKey()
    return carry
  }

  /* walking, sliding, idle; the bars */
  private pace(dt: number, here: MapObject | null) {
    let speed = single(dist(this.vx, this.vy, this.vz))
    if (here && here.typeId() === TileType.MonkeyBars) {
      const st = this.state
      if (st === GrannyState.Fall || st === GrannyState.UmbrellaUnfold || st === GrannyState.UmbrellaFloat) {
        this.vy = 0
        speed = 0
        this.y = single(single(here.row + 1) * 32)
      }
      if (single(here.friction() * dt) <= speed) {
        if (this.state !== GrannyState.BarsWalk) {
          this.setAnim('bars_walk', PlayMode.Once)
          this.state = GrannyState.BarsWalk
          this.y = single(single(here.row + 1) * 32)
        }
      } else {
        if (this.state !== GrannyState.BarsIdle) this.setAnim('bars_idle', PlayMode.Once)
        this.y = single(single(here.row + 1) * 32)
        this.state = GrannyState.BarsIdle
      }
      return
    }
    const b = this.below()
    const f = b ? b.friction() : single(0.3)
    if (single(f * dt) <= speed) {
      const st = this.state
      if ((st === GrannyState.Walk && this.moved) || (st === GrannyState.Slide && !this.moved)) return
      this.setAnim('walk', PlayMode.Loop)
      this.state = this.moved ? 2 : 5
    } else if (this.state !== GrannyState.Land) {
      if (this.state !== GrannyState.Idle) this.setAnim('idle', PlayMode.Once)
      this.state = GrannyState.Idle
    }
  }

  /* walking into a wall stops her at it; into the locked door with the key, the key flies to it */
  private walls() {
    if (0 < this.vx) {
      const c = this.rightOf(0xc)
      if (c && c.solid(this.pos, false)) {
        if (c.typeId() === TileType.LockedDoor && this.item === Item.Key) this.throwKey(c)
        if (c.col * 32 - 10 < single(this.vx + this.x)) {
          this.vx = 0
          this.ax = 0
          this.x = single(c.left() - 10)
        }
      }
    } else if (this.vx < 0) {
      const c = this.leftOf(0xc)
      if (c && c.solid(this.pos, false)) {
        if (c.typeId() === TileType.LockedDoor && this.item === Item.Key) this.throwKey(c)
        if (single(this.vx + this.x) < c.col * 32 + 0x2a) {
          this.vx = 0
          this.ax = 0
          this.x = single(c.right() + 10)
        }
      }
    }
  }

  /* the dig key: the jackhammer, the purse, the bomb, or digging */
  private digKey() {
    if (!(this.keys & Key.Dig)) {
      this.digLatch = true
      this.superLatch = false
      return
    }
    if (this.item === Item.Jackhammer) {
      // the jackhammer goes down through dirt or rock, not beside lava; dirt with something in it closes on it
      let b = this.below()
      const bl = this.belowLeft(),
        br = this.belowRight()
      if (bl && bl.typeId() === TileType.Lava) b = null
      if ((!br || br.typeId() !== TileType.Lava) && b) {
        const t = b.typeId()
        if (t === TileType.Rock || t === TileType.Grass) {
          const land = b as LandTile
          if (t === TileType.Grass && land.occupied()) land.fill()
          this.jackT = 0
          this.state = GrannyState.Jackhammer
          this.setAnim('jackhammer_dig', PlayMode.Once)
          this.digCool = -1
          return
        }
        if (t === TileType.SuperRock && !this.superLatch) {
          this.left.sfx('digissues_superrock')
          this.superLatch = true
        }
      }
      this.digCool = -1
    } else if (this.item === Item.Purse) {
      if (this.state !== GrannyState.PurseSwing) {
        this.state = GrannyState.PurseSwing
        this.setAnim('purse_swing', PlayMode.Once)
      }
      this.digCool = -1
    } else if (this.item === Item.Bomb) {
      this.state = GrannyState.PlaceBomb
      this.setAnim('bomb_placing', PlayMode.Once)
      this.digCool = 30
    } else if (this.digCool < 0) this.dig()
  }
  /* digging the dirt in front of her feet; one that cannot be made says why, once until the key is let go */
  private dig() {
    const keepX = this.x
    const c = cellOf(ftol(this.x))
    const dx = this.right ? 20 : -20
    if (cellOf(ftol(this.x + dx)) === c) this.x = single(c * 32 + 16)
    const r = cellOf(ftol(this.y - 16))
    let target = this.map.cell(cellOf(ftol(dx + this.x)), r + 1)
    const front = this.map.cell(cellOf(ftol(dx + this.x)), r)
    if ((608 < this.x && this.right) || (this.x < 32 && !this.right)) target = null
    if (!(front && front.solid(null, false)) && target && target.diggable(0)) {
      this.keys = 0
      this.digCount = 0
      this.state = GrannyState.Dig
      this.setAnim('dig', PlayMode.Once)
      if (front && front.typeId() === TileType.BonusFlower) (front as unknown as { trample(t: number): void }).trample(300)
      this.digTile = target as LandTile
      this.digTile.dig(1, 0xb)
      return
    }
    if (!this.digLatch) return
    this.x = keepX
    if (!target) {
      if (!front || !front.solid(null, false)) return
      this.left.sfx('digissues_ledge')
    } else if (front && front.solid(null, false)) this.left.sfx('digissues_ledge')
    else if (
      target.solid(null, false) &&
      (target.typeId() === TileType.Grass || target.typeId() === TileType.DugGrass) &&
      (target as LandTile).occupied()
    )
      this.left.sfx('digissues_enemy')
    else if (target.solid(null, false) && target.typeId() === TileType.Rock) this.left.sfx('digissues_rock')
    this.setAnim('dig', PlayMode.Once)
    this.state = GrannyState.DigFail
    this.keys = 0
    this.digLatch = false
  }

  /* in the air: falling straight down her column, or floating under the umbrella (up over an air jet) */
  private air(dt: number) {
    if (this.state === GrannyState.Fall) {
      this.vx = 0
      this.ay = 2
      this.ax = single(single(this.col * 32 + 16 - this.x) * single(0.1))
    } else if (this.state === GrannyState.UmbrellaFloat) {
      const h = this.here()
      const jet = this.item === Item.Umbrella && h && h.typeId() === TileType.AirJet && (h as unknown as { jet(): boolean }).jet()
      this.ay = jet ? -1 : 1
      if (this.vy < 0) {
        // rising: a ceiling stops her under it
        const row = cellOf(ftol(this.y) - 16) - 1
        const a = this.map.cell(cellOf(ftol(this.x - 10)), row),
          b = this.map.cell(cellOf(ftol(this.x + 10)), row)
        const p = this.pos
        if ((a && a.solid(p, false)) || (b && b.solid(p, false))) {
          const c = a && a.solid(p, false) ? a : b!
          if (single(dt * this.vy + this.y) < c.row * 32 + 0x39) {
            this.vy = 0
            this.ay = 0
            this.y = single(c.row * 32 + 57)
          }
        }
      }
    }
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
    let f = single(dt * single(-0.3))
    if (f < -1) f = -1
    this.vx = single(f * this.vx + this.vx)
    this.vy = single(f * this.vy + this.vy)
    this.vz = single(f * this.vz + this.vz)
  }

  /** the key thrown at the locked door beside her (0x411990), and her key gone */
  private throwKey(door: MapObject) {
    const from: V3 = [this.x, single(this.y - 32), 0]
    const to: V3 = [single(door.col * 32 + 16), single(door.row * 32 + 16), 0]
    this.game.addSparkle(
      new Thrown(this.keyAnim, door as unknown as Target, this.itemSpawn, from, to, 20, this.game.fx.yellow, this.game),
    )
    this.drop(false)
  }

  /* the animations, her drawing, the arrow over her at the start, the key over her, and her item's clock */
  private animate(g: CanvasRenderingContext2D, dt: number, sink: number): boolean {
    let a = this.cur
    const both = (loop: boolean) => {
      this.left.advance(dt, loop)
      return this.rightAnim.advance(dt, loop)
    }
    switch (this.state) {
      case GrannyState.WarpIn:
        if (both(false)) {
          // still warping in: now and then smoke rises from her
          if (0.9 < randUnit()) {
            const p: V3 = [single(single(single(randUnit() * 32) - 16) + this.x), this.y, this.z]
            const ay = single(randUnit() * single(-0.1))
            this.game.animEffect(false, 'smoke_up', p, [0, -0.5, 0], [0, ay, 0])
          }
          break
        }
        this.state = GrannyState.Idle
        a = this.setAnim('idle', PlayMode.Once)
        break
      case GrannyState.Idle:
      case GrannyState.Walk:
      case GrannyState.BarsIdle:
      case GrannyState.BarsWalk:
      case GrannyState.Slide:
      case GrannyState.Fall:
      case GrannyState.UmbrellaFloat:
        both(true)
        break
      case GrannyState.Land:
      case GrannyState.PurseSwing:
      case GrannyState.ItemVanish:
      case GrannyState.DigFail:
        if (!both(false)) {
          a = this.setAnim('idle', PlayMode.Once)
          this.state = GrannyState.Idle
        }
        break
      case GrannyState.Dig:
        if (both(false)) break
        if (++this.digCount === 3) {
          if (this.digTile) {
            if (this.digTile.diggable(0)) this.digTile.dugOut()
            this.digTile = null
          }
          this.state = GrannyState.Idle
          a = this.setAnim('idle', PlayMode.Once)
          break
        }
        a = this.setAnim('dig', PlayMode.Once)
        this.digTile?.dig(this.digCount + 1, 0xb)
        break
      case GrannyState.Jackhammer: {
        a.advance(dt, true)
        this.jackT = single(dt + dt + this.jackT)
        if (this.jackT <= 32) {
          const b = this.below()
          if (b && b.diggable(1)) (b as LandTile).dig(Math.min(3, Math.trunc(ftol(this.jackT) / 5)), 1)
          a.draw(g, ftol(this.x), ftol(this.y) + ftol(this.jackT))
          return true
        }
        const b = this.below()
        if (b && b.diggable(1)) (b as LandTile).dugOut()
        this.y = single(this.y + 32)
        this.state = GrannyState.Idle
        a = this.setAnim('idle', PlayMode.Once)
        break
      }
      case GrannyState.UmbrellaUnfold:
        if (!both(false)) {
          a = this.setAnim('umbrella_float', PlayMode.Once)
          this.state = GrannyState.UmbrellaFloat
        }
        break
      case GrannyState.PlaceBomb:
        if (!both(false)) {
          // the bomb, lit, in her cell
          const spawn = this.itemSpawn
          this.drop(false)
          const bx = single(cellOf(ftol(this.x)) * 32 + 16),
            by = single(cellOf(ftol(this.y)) * 32),
            bz = this.z
          this.game.makeBomb(node('tiles/57/bomb')!, spawn, [bx, by, bz])
          a = this.setAnim('idle', PlayMode.Once)
          this.state = GrannyState.Idle
        }
        break
      case GrannyState.Ladder:
        if (single(0.1) < dist(this.vx, this.vy, this.vz)) both(true)
        break
      case GrannyState.LadderSide: {
        if (both(false)) break
        this.x = single(this.right ? this.x + 32 : this.x - 32)
        const c = this.here(),
          b = this.below()
        if (c && c.ladder()) {
          this.state = GrannyState.Ladder
          a = this.setAnim('up_ladder', PlayMode.Once)
        } else if (b && b.solid(this.pos, true)) {
          this.y = single(b.row * 32)
          a = this.setAnim('idle', PlayMode.Once)
          this.vy = 0
          this.state = GrannyState.Idle
          this.onGround = true
        } else if (this.item === Item.Umbrella) {
          this.state = GrannyState.UmbrellaUnfold
          this.vx = 0
          a = this.setAnim('umbrella_unfold', PlayMode.Once)
        } else {
          this.state = GrannyState.Fall
          a = this.setAnim('fall', PlayMode.Once)
          this.vx = 0
          this.vy = single(dt + dt)
        }
        break
      }
      case GrannyState.Caught:
        if (!both(false)) {
          this.state = GrannyState.Dead
          a = this.setAnim('dead', PlayMode.Once)
        }
        break
      case GrannyState.Dead:
        if (!both(false)) {
          this.game.died(this.msg[0], this.msg[1], this.msg[2])
          return false
        }
        break
      case GrannyState.Bog:
        if (!both(false)) {
          this.msg = ['Slurp. You sink beneath the boggy waters', '', '']
          this.game.died(this.msg[0], this.msg[1], this.msg[2])
        }
        break
    }
    a.draw(g, ftol(this.x), ftol(this.y) + sink)
    // the arrow over her head, blinking
    this.arrowT = single(this.arrowT - dt)
    if (0 < this.arrowT && ftol(this.arrowT * single(0.1)) % 2 !== 0)
      g.drawImage(this.arrow.el, ftol(this.x) + 16, ftol(this.y - 64))
    // the key over her head
    if (this.item === Item.Key && this.state !== GrannyState.LadderSide) this.keyAnim.draw(g, ftol(this.x), ftol(this.y) - 0x18)
    // her item's seconds left over her head (at her feet near the top); when they run out, it goes
    if (this.item !== Item.None) {
      this.itemTime = single(this.itemTime - dt)
      if (this.state !== GrannyState.LadderSide) {
        if (0 <= this.itemTime) {
          const s = String(ftol(this.itemTime * single(1 / 30)))
          const up = this.y < 49 ? 0 : 0x31
          const y = ftol(this.y - up)
          const w = Math.trunc(widthOf(this.font, s) / 2)
          this.game.texts.push({ font: this.font, text: s, x: ftol(this.x - w), y, alpha: 255 })
        } else {
          this.game.itemTimedOut()
          this.drop(true)
        }
      }
    }
    return true
  }
}
