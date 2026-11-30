/* SG2's new map objects (tiles.txt 30..64):
     MovingPlatform      vtable 0x488aa8  type 0x1e (0x3f, 0x40 for tiles 63, 64: a track's ends): a platform's track
     MovingPlatformBase  vtable 0x488b14  type 0x20 across / 0x21 up and down (its slot 24 says 0x1f): the platform,
                                          running along the tracks beside it, waiting 15 ticks at each end
     Teleport            vtable 0x488cfc  type 0x22 + landing: sends Granny to the TeleportTarget of its landing (0..9)
     TeleportTarget      vtable 0x488d60  type 0x2c + landing
     CrumblingTile       vtable 0x488dc4  type 0x36: stood on, it crumbles; it comes back
     AirJetBase          vtable 0x488e90  type 0x3d (slot 24: 0x3e): blows Granny up with her umbrella
     AirJet              vtable 0x488e28  type 0x3e: the air above it (an empty cell of the jet)
   The actors ask a platform's cells (slots 7 and 14..19) where it is. */
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { Animator } from './anim.ts'
import { ftol, randUnit, single } from './float.ts'
import { MapObject, type Effect, type GameMap } from './map.ts'
import { FromTo } from './effects.ts'
import type { Img } from '../archive.ts'
import { CrumbleState, GrannyState, Item, PlayMode, TileType } from './codes.ts'

type V3 = [number, number, number]
/** what the gadgets do to Granny */
export type GadgetGranny = {
  x: number
  y: number
  z: number
  /** +0xd74 */
  state: GrannyState
  /** +0xd78: what she carries */
  item: Item
  /** +0xd84 */
  arrowT: number
  /** 0x419e70: still (state 1, standing, her idle) */
  stand(): void
}
export type GadgetGame = {
  granny: GadgetGranny | null
  map: GameMap
  fx: { white: Img }
  addSparkle(e: Effect): void
}

function animOf(n: XNode) {
  const a = child(n, 'animator')!
  return Animator.make(child(a, 'art')!, child(a, 'animations')!, child(n, 'sfx'), false)
}
const at = (o: MapObject, a: Animator, g: CanvasRenderingContext2D) => a.draw(g, o.col * 32 + 16, (o.row + 1) * 32)

/* ---- the moving platforms ---- */
/** what a platform's cells share: the base they belong to (+0x1c) and the slots that ask it */
abstract class PlatformCell extends MapObject {
  base: MovingPlatformBase | null = null // +0x1c
  /** 0x43a780: solid at p (`feet`: asked for what is under one's feet) when the platform is under p: across, anywhere
      between its ends; up and down, when p is within the cell's height of the cell and the platform's top is 0 to 20
      below p going up or stopped, 5 above to 20 below going down */
  solid(p?: V3, feet?: boolean) {
    if (!feet || !this.base || !p) return false
    const l = this.left(),
      r = this.right()
    const b = this.base
    if (b.across) return 0 <= p[0] - l && 0 <= r - p[0]
    if (!(0 <= p[0] - l) || !(0 <= r - p[0])) return false
    const y = b.p[1]
    if (!(this.row * 32 - 16 <= y) || !(y <= this.row * 32 + 16)) return false
    const d = y - p[1]
    if (0 < b.base!.dir) return d < 0 && -20 <= d
    return d <= 5 && -20 <= d
  }
  /** 0x43a990, 0x43a9b0, 0x43a9e0: the platform's left, right (left + its width, 32) and top (its y + 16; 0 without a
      base) */
  left() {
    return ftol(this.base!.p[0])
  }
  right() {
    return ftol(this.base!.w + this.base!.p[0])
  }
  top() {
    return this.base ? ftol(this.base.p[1] + 16) : 0
  }
  /** 0x43b1f0 */
  platform() {
    return true
  }
  /** 0x43aa10 */
  velocity(): V3 {
    return this.base ? [...this.base.v] : [0, 0, 0]
  }
}

export class MovingPlatform extends PlatformCell {
  type = TileType.Track
  /** 0x43b190: tiles 63 and 64 end a track */
  async init(n: XNode) {
    this.type = n.tag === '63' ? 0x3f : n.tag === '64' ? 0x40 : 0x1e
    return true
  }
  /** 0x43a700 (its base kept) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
  }
  /** 0x43aa40: a track across, joined to `base` (unless it has another), and on along the tracks the way it goes (an
      end tile stops it), then started again (slot 2) */
  joinAcross(map: GameMap, base: MovingPlatformBase, left: boolean) {
    if (this.base && this.base !== base) return
    this.base = base
    if (left) base.minX = this.col << 5
    else base.maxX = this.col << 5
    const l = map.cell(this.col - 1, this.row),
      r = map.cell(this.col + 1, this.row)
    if (!left) {
      if (r && this.type !== TileType.TrackEnd && r.typeId() === TileType.Track)
        (r as MovingPlatform).joinAcross(map, base, false)
    } else if (l && this.type !== TileType.TrackStart && l.typeId() === TileType.Track)
      (l as MovingPlatform).joinAcross(map, base, true)
    this.start(map, this.col, this.row)
  }
  /** 0x43ab10: the same up and down (the row below the top one has nothing above it) */
  joinUpDown(map: GameMap, base: MovingPlatformBase, up: boolean) {
    if (this.base && this.base !== base) return
    this.base = base
    if (up) base.minY = this.row * 32 - 16
    else base.maxY = this.row * 32 + 16
    const u = this.row === 1 ? null : map.cell(this.col, this.row - 1),
      d = map.cell(this.col, this.row + 1)
    if (!up) {
      if (d && this.type !== TileType.TrackEnd && d.typeId() === TileType.Track)
        (d as MovingPlatform).joinUpDown(map, base, false)
    } else if (u && this.type !== TileType.TrackStart && u.typeId() === TileType.Track)
      (u as MovingPlatform).joinUpDown(map, base, true)
    this.start(map, this.col, this.row)
  }
  /** slot 24 0x43b200: 0x1e for every track tile, its ends too (so a track runs on into its end tile) */
  typeId() {
    return TileType.Track
  }
}

export class MovingPlatformBase extends PlatformCell {
  type = TileType.PlatformAcross
  across = true // +0x64
  p: V3 = [0, 0, 0] // +0x20
  minX = 0 // +0x2c
  maxX = 0 // +0x30
  maxY = 0 // +0x34
  minY = 0 // +0x38
  private step: V3 = [single(1.5), 0, 0] // +0x3c
  private speed = single(1.5) // +0x48
  readonly w = 0x20 // +0x4c
  dir = 1 // +0x50
  private saved = 0 // +0x54
  v: V3 = [0, 0, 0] // +0x58
  private waitT = 0 // +0x68
  private wait = 15 // +0x6c
  private anim!: Animator // +0x70
  constructor() {
    super()
    this.base = this
  }
  /** 0x43b000: /horizontal */
  async init(n: XNode) {
    this.across = (parseInt(n.attrs.horizontal ?? '0', 10) | 0) !== 0
    this.type = this.across ? 0x20 : 0x21
    this.wait = 15
    this.anim = await animOf(n)
    this.anim.play('idle', PlayMode.Once)
    return true
  }
  /** 0x43ac70: at its cell, its bounds its own; its step its speed times the way it last went (+0x50 as it was left:
      stopped at an end, it does not move again), then the tracks beside it joined, the way set to 1 */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    this.minX = this.maxX = col << 5
    this.minY = row * 32 - 16
    this.maxY = row * 32 + 16
    this.p = [single(col * 32), single(row * 32 - 16), 0]
    const s = single(this.speed * this.dir)
    this.step = this.across ? [s, 0, 0] : [0, s, 0]
    this.step[2] = 0
    const l = map.cell(col - 1, row),
      r = map.cell(col + 1, row),
      u = map.cell(col, row - 1),
      d = map.cell(col, row + 1)
    if (this.across) {
      if (l && (l.type === TileType.Track || l.type === TileType.TrackStart)) (l as MovingPlatform).joinAcross(map, this, true)
      if (r && (r.typeId() === TileType.Track || r.type === TileType.TrackEnd)) {
        ;(r as MovingPlatform).joinAcross(map, this, false)
        this.dir = 1
        return
      }
    } else {
      if (u && (u.typeId() === TileType.Track || u.typeId() === TileType.TrackStart))
        (u as MovingPlatform).joinUpDown(map, this, true)
      if (d && (d.typeId() === TileType.Track || d.typeId() === TileType.TrackEnd))
        (d as MovingPlatform).joinUpDown(map, this, false)
    }
    this.dir = 1
  }
  /** 0x43ade0: moves; at an end it stops for its wait and turns back; its velocity this tick; drawn (slot 25) */
  draw(map: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const ox = this.p[0],
      oy = this.p[1]
    const k = single(dt * this.dir)
    for (let i = 0; i < 3; i++) this.p[i] = single(k * this.step[i] + this.p[i])
    if (this.dir === 0) this.waitT = single(this.waitT - dt)
    if (this.dir === 0 && this.waitT < 0) this.dir = -this.saved
    const stop = (i: number, to: number) => {
      this.saved = this.dir
      this.dir = 0
      this.p[i] = to
      this.waitT = this.wait
    }
    if (!this.across) {
      if (this.maxY < this.p[1]) stop(1, this.maxY)
      if (this.p[1] < this.minY) stop(1, this.minY)
    } else {
      if (this.maxX < this.p[0]) stop(0, this.maxX)
      if (this.p[0] < this.minX) stop(0, this.minX)
    }
    if (dt <= 0) this.v = [0, 0, 0]
    else this.v = [single((this.p[0] - ox) / dt), single((this.p[1] - oy) / dt), 0]
    this.v[2] = 0
    this.art(map, g, dt)
  }
  /** slot 25 (0x43af40): the skin's <moving_platform> at its point, its animation 16 right of and 36 below it */
  private art(map: GameMap, g: CanvasRenderingContext2D, dt: number) {
    this.anim.advance(dt, true)
    g.drawImage(map.skin.platform.el, ftol(this.p[0]), ftol(this.p[1]))
    this.anim.draw(g, ftol(this.p[0]) + 16, ftol(this.p[1]) + 0x24)
  }
  /** 0x43b240 */
  typeId() {
    return TileType.PlatformBase
  }
}

/* ---- the teleports ---- */
export class Teleport extends MapObject {
  private anim!: Animator // +0x1c
  private landing = 0 // +0x24
  private busy = 0 // +0x28
  private t = 0 // +0x2c
  constructor(private game: GadgetGame) {
    super()
  }
  /** 0x446520: <landing> 0..9 (another fails it); its <font> (+0x20) is the editor's */
  async init(n: XNode) {
    this.landing = parseInt(n.attrs.landing ?? '0', 10) | 0
    if (this.landing < 0 || 9 < this.landing) return false
    this.anim = await animOf(n)
    this.busy = 0
    this.type = TileType.Teleport + this.landing
    return true
  }
  /** 0x4466c0 */
  start(_map: GameMap, col: number, row: number) {
    this.row = row
    this.col = col
    this.busy = 0
    this.anim.play('idle', PlayMode.Once)
    this.type = TileType.Teleport + this.landing
  }
  /** 0x446710 */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.busy === 1) {
      this.t = single(this.t - dt)
      if (!this.anim.advance(dt, false)) {
        this.busy = 0
        this.anim.play('idle', PlayMode.Once)
      }
    } else this.anim.advance(dt, false)
    at(this, this.anim, g)
  }
  /** 0x4467a0: Granny on it: she goes (her state 0x13), the target of its landing teleporting too (and her arrow shown,
      0x419ec0); 40 white sparks fly from this cell to that one. (Without a target the original reads through null.) */
  touched(gr?: GadgetGranny) {
    this.anim.play('teleport', PlayMode.Once)
    this.t = 10
    this.busy = 1
    gr!.state = GrannyState.Gone
    const to = this.game.map.targets[this.landing] as TeleportTarget | null
    if (!to) return
    to.busy = 1
    to.anim.play('teleport', PlayMode.Once)
    to.t = 10
    if (this.game.granny) this.game.granny.arrowT = 90
    for (let i = 0; i < 40; i++) {
      const sx = randUnit() <= 0.5 ? 4 : 0
      const sy = randUnit() <= 0.5 ? 4 : 0
      const fy = single(single(randUnit() + this.row) * 32)
      const fx = single(single(randUnit() + this.col) * 32)
      const ty = single(single(randUnit() + to.row) * 32)
      const tx = single(single(randUnit() + to.col) * 32)
      const life = single(single(randUnit() + 1) * 20)
      this.game.addSparkle(new FromTo(this.game.fx.white, [sx, sy, 4, 4], [fx, fy, 0], [tx, ty, 0], life))
    }
  }
  /** 0x4477a0 */
  typeId() {
    return TileType.Teleport
  }
}

export class TeleportTarget extends MapObject {
  anim!: Animator // +0x1c
  busy = 0 // +0x24
  private landing = 0 // +0x28
  t = 0 // +0x2c
  constructor(private game: GadgetGame) {
    super()
  }
  /** 0x446ac0 */
  async init(n: XNode) {
    this.landing = parseInt(n.attrs.landing ?? '0', 10) | 0
    if (this.landing < 0 || 9 < this.landing) return false
    this.type = TileType.TeleportTarget + this.landing
    this.anim = await animOf(n)
    this.busy = 0
    this.anim.play('idle', PlayMode.Once)
    return true
  }
  /** 0x446c70: the map's target of its landing (0x436da0) */
  start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    map.targets[this.landing] = this
    this.busy = 0
    this.anim.play('idle', PlayMode.Once)
  }
  /** 0x446cc0: while it teleports, Granny is held here (her state 0x13); when it is done she is let go */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    if (this.busy === 1) {
      this.t = single(this.t - dt)
      const gr = this.game.granny
      if (!this.anim.advance(dt, false)) {
        this.busy = 0
        this.anim.play('idle', PlayMode.Once)
        gr?.stand()
      } else if (gr) {
        gr.stand()
        gr.state = GrannyState.Gone
        gr.x = single(this.col * 32 + 16)
        gr.y = single((this.row + 1) * 32)
        gr.z = 0
      }
    } else this.anim.advance(dt, true)
    at(this, this.anim, g)
  }
  /** 0x4477b0 */
  typeId() {
    return TileType.TeleportTarget
  }
}

/* ---- the crumbling tile ---- */
export class CrumblingTile extends MapObject {
  type = TileType.Crumbling
  private anim: Animator | null = null // +0x1c
  private state = CrumbleState.Whole // +0x20
  private t = 0 // +0x24
  private crumbled = 0 // +0x28
  private respawning = 0 // +0x2c
  /** 0x447020 */
  async init(n: XNode) {
    this.respawning = single(parseFloat(n.attrs.respawning_time ?? '0') || 0)
    this.crumbled = single(parseFloat(n.attrs.crumbled_time ?? '0') || 0)
    this.state = CrumbleState.Whole
    return true
  }
  /** 0x4471c0: a new animator of the skin's <crumbling>, whole */
  async start(map: GameMap, col: number, row: number) {
    super.start(map, col, row)
    const n = map.skin.crumbling!
    this.anim = await animOf(n)
    this.state = CrumbleState.Whole
    this.anim.play('idle', PlayMode.Once)
  }
  /** 0x4470b0 */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    const a = this.anim!
    this.t = single(this.t - dt)
    if (this.state === CrumbleState.Crumbled) {
      if (this.t <= 0) {
        this.state = CrumbleState.Returning
        this.t = this.respawning
      }
    } else if (this.state === CrumbleState.Returning && this.t <= 0) {
      this.state = CrumbleState.Whole
      a.play('idle', PlayMode.Once)
    }
    if (!a.advance(dt, false) && this.state === CrumbleState.Crumbling) {
      this.state = CrumbleState.Crumbled
      this.t = this.crumbled
      a.play('crumbled', PlayMode.Once)
    }
    at(this, a, g)
  }
  /** 0x4471a0 */
  solid() {
    return this.state === CrumbleState.Whole || this.state === CrumbleState.Crumbling
  }
  /** slot 13 (0x447070): stood on, it starts crumbling */
  stoodOn() {
    if (this.state !== CrumbleState.Whole) return
    this.state = CrumbleState.Crumbling
    this.anim!.play('crumbling', PlayMode.Once)
  }
}

/* ---- the air jets ---- */
export class AirJetBase extends MapObject {
  type = TileType.AirJetBase
  private on = false // +0x1c
  private touchedNow = false // +0x1d
  private anim!: Animator // +0x20
  /** 0x4474e0 */
  async init(n: XNode) {
    this.anim = await animOf(n)
    this.anim.play('idle', PlayMode.Once)
    this.on = false
    return true
  }
  /** 0x447600 */
  start(_map: GameMap, col: number, row: number) {
    this.col = col
    this.row = row
    this.blasted = false
    this.on = false
    this.touchedNow = false
    this.anim.play('idle', PlayMode.Once)
  }
  /** 0x447710: off again once Granny is not on it */
  draw(_m: GameMap, g: CanvasRenderingContext2D, dt: number) {
    this.anim.advance(dt, true)
    at(this, this.anim, g)
    if (!this.touchedNow && this.on) this.on = false
    this.touchedNow = false
  }
  /** 0x447640: Granny on it: with her umbrella (item 2) it blows ("blow"), without it says so ("noumbrella") */
  touched(gr?: GadgetGranny) {
    if (!this.on && gr!.item === Item.Umbrella) {
      this.anim.sfx('blow')
      this.on = true
    } else if (!this.on && gr!.item !== Item.Umbrella) this.anim.sfx('noumbrella')
    this.touchedNow = true
  }
  /** 0x4477d0 */
  typeId() {
    return TileType.AirJet
  }
  /** slot 25 (0x447700): a jet */
  jet() {
    return true
  }
}

export class AirJet extends MapObject {
  type = TileType.AirJet
  /** 0x447370 */
  start(_map: GameMap, col: number, row: number) {
    this.col = col
    this.row = row
    this.blasted = false
  }
  /** 0x4477d0 */
  typeId() {
    return TileType.AirJet
  }
  /** slot 25 (0x447390) */
  jet() {
    return true
  }
}
