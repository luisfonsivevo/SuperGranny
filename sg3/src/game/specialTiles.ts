/* More tile entities, ported from prog.exe. Art and sounds come from tiles.txt / levelskin.txt in the archive. */
import { single, ftol, rand } from './float.ts'
import type { Rect } from './geom.ts'
import { AnimSet } from './anim.ts'
import { GrassTile, LandTile, MapObject, RockTile, type GameMap, type GameObject, type Rec } from './world.ts'
import { FadingParticleEffect, vector } from './fx.ts'
import { Side, TileType } from './codes.ts'

/** MapCoin (107): 0x4545d0 place, 0x4547d0 touched by Granny, 0x455a80 update. Each coin of a level has a <number>; a coin taken
    once stays taken in the profile and is not shown again. Taking one: "fast_spin" (its sounds), +10 coins. */
export class MapCoin extends LandTile {
  anim!: AnimSet
  spinning = false // +0x5c
  gone = false // +0x5d
  num = -1 // +0x60
  spinT = 0 // +0x64: ticks since the spin started (raises the sparkle source)
  constructor() {
    super()
    this.type = TileType.MapCoin
  }
  init() {
    const t = this.game.data.types[107],
      s = this.game.data.sets[t?.set ?? 'coin']
    this.anim = new AnimSet(
      s.anims,
      s.art.map(k => this.game.img(k)),
      false,
      s.sound,
    )
    this.num = parseInt(this.cell.number ?? '-1', 10)
  }
  typeId() {
    return TileType.MapCoin
  }
  /** slot 13 0x4548b0: the cell's rect (0x46c1d0: col*32, row*32, 32, 30) shrunk to (x + 4, y + 8, w - 8, h - 8) */
  getRect(): Rect {
    const r = super.getRect()
    return { x: single(r.x + 4.0), y: single(r.y + 8.0), w: single(r.w - 8.0), h: single(r.h - 8.0) }
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.spinning = false
    this.isSolid = false
    // 0x4545d0 (adventure mode): shown only when its <number> is >= 0 and its slot is clear
    if (this.num >= 0 && !this.game.coinTaken(this.num)) {
      this.reportsTouches = true
      this.anim.play('flip')
      this.gone = false
    } else this.gone = true
  }
  touchedByGranny(_g: GameObject) {
    if (!this.reportsTouches) return
    this.reportsTouches = false
    this.spinning = true
    this.anim.play('fast_spin')
    this.game.takeCoin(this.num)
    this.game.showTipOnce('/tips/tips/coin')
  }
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    const x = this.col * 32 + 16,
      y = (this.row + 1) * 32
    if (!this.spinning) {
      if (this.gone) return true
      this.anim.advance(dt, true)
      this.anim.draw(g, x, y)
      return true
    }
    if (!this.anim.advance(dt, false)) {
      this.gone = true
      this.anim.play('null')
      return true
    }
    this.anim.draw(g, x, y)
    if (0 < dt && !this.gone) {
      // 0x455b40..: one yellow 4x4 bit per frame from (x + 12 + rand*8, y + 32 - 3*t), t = +0x64 += dt (the source rises
      // with the coin), velocity (rand*0.5 - 0.25, 1, 0), acceleration (0, 0.1, 0), fading 10 per tick
      const rx = rand() / 32767 <= 0.5 ? 4 : 0,
        ry = rand() / 32767 <= 0.5 ? 4 : 0
      this.spinT = single(dt + this.spinT)
      const py = single(single(this.y + 32.0) - this.spinT * 3.0)
      const px = single(single(this.x + 12.0) + single((rand() / 32767) * 8.0))
      const vx = single((rand() / 32767) * 0.5 - 0.25)
      this.game.addParticle(
        new FadingParticleEffect(
          this.game.img('fx_yellow'),
          { x: rx, y: ry, w: 4, h: 4 },
          vector(px, py, 0),
          vector(vx, 1.0, 0),
          vector(0, 0.1, 0),
          10.0,
        ),
      )
    }
    return true
  }
}

/** MonkeyBarsLandTile (5): hangable, not solid; rect (x, y, 32, 6.4) (0x44d3f0); drawn from the skin's monkeybars (0x44d3b0). */
export class MonkeyBarsTile extends LandTile {
  constructor() {
    super()
    this.type = TileType.MonkeyBars
    this.isMonkeyBars = true
    this.isSolid = false
  }
  typeId() {
    return TileType.MonkeyBars
  }
  getRect(): Rect {
    return { x: single(this.col * 32.0), y: single(32.0 * this.row), w: 32, h: single(6.4) }
  }
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    this.drawTile(g, 'skin_monkeybars')
    return true
  }
}

/** IcyTile (56, ctor type 0x38, reports touches): solid, cannot be dug (slot 51 0x4456b0), ground factor 0.06 instead of 0.3
    (0x445a90), drawn from the skin's ice (0x44d9c0); Granny on it (slot 29 0x44d9f0) sets her +0xf95 ("ice" sound) */
export class IcyTile extends RockTile {
  constructor() {
    super()
    this.type = TileType.Icy
    this.reportsTouches = true
  }
  typeId() {
    return this.type
  }
  canDig(_jack = 0) {
    return false
  }
  destroy() {
    LandTile.prototype.destroy.call(this)
  }
  /** slot 34 0x44d980 */
  place(map: GameMap, c: number, r: number) {
    LandTile.prototype.place.call(this, map, c, r)
    this.hole = false
    this.destroyed = false
    this.occupant = null
    this.secondOccupant = null
    this.stage = 0
    this.refilling = false
    this.type = TileType.Icy
  }
  touchedByGranny(g: GameObject) {
    ;(g as unknown as { onIce: boolean }).onIce = true
  }
  groundFactor() {
    return single(0.06)
  }
  update(g: CanvasRenderingContext2D, dt: number) {
    LandTile.prototype.update.call(this, g, dt)
    this.drawTile(g, 'skin_ice')
    return true
  }
}

/** SuperRockLandTile (60): rock that only the jackhammer breaks; drawn from the skin's superrock (0x44d1d0). */
export class SuperRockTile extends RockTile {
  constructor() {
    super()
    this.type = TileType.SuperRock
  }
  typeId() {
    return this.type
  }
  /** slots 50/51 are LandTile's (0x44c610 / 0x4456b0): it cannot be dug and stays solid even when a bomb "destroys" it */
  canDig(_jack = 0) {
    return false
  }
  destroy() {
    LandTile.prototype.destroy.call(this)
  }
  /** slot 34 0x44bd50 */
  place(map: GameMap, c: number, r: number) {
    LandTile.prototype.place.call(this, map, c, r)
    this.hole = false
    this.destroyed = false
    this.occupant = null
    this.secondOccupant = null
    this.stage = 0
    this.refilling = false
  }
  /** slot 2 0x44d1d0: always drawn */
  update(g: CanvasRenderingContext2D, dt: number) {
    LandTile.prototype.update.call(this, g, dt)
    this.drawTile(g, 'skin_superrock')
    return true
  }
}

/** FakeGrassLandTile (6): looks like dirt; when a walker stands on top of it within 5 px of its centre (0x44ca30) it is
    discovered (+0x78): no longer solid, drawn from the skin's discoveredfakegrass (0x44cb60), and Granny drops through. */
export class FakeGrassTile extends GrassTile {
  discovered = false // +0x78
  skin = 'skin_dirt'
  found = 'skin_discoveredfakegrass'
  constructor() {
    super()
    this.type = TileType.FakeGrass
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.type = TileType.FakeGrass
    this.discovered = false
  }
  /** slot 52 0x446110 is dirt's (1, 200 dug, 202 destroyed): it passes for dirt; slot 51 0x446100: never dug */
  canDig(_jack = 0) {
    return false
  }
  /** slot 38 0x44cac0 */
  floorQ() {
    return !this.discovered
  }
  onContact(rec: Rec) {
    super.onContact(rec)
    const o = rec.other
    if (this.isSolid && o.collidesWithSolids && rec.side === Side.Top) {
      const a = this.getRect(),
        b = o.getRect()
      if (Math.abs(a.x + a.w * 0.5 - (b.x + b.w * 0.5)) < 5) {
        this.isSolid = false
        this.discovered = true
      }
    }
  }
  /** slot 2 0x44cad0: while intact, drawn as plain dirt (0x44bef0 with the skin's dirt) -- found or not; dug or blown up, it
      comes back with the game's dirt respawn (slot 56), found and no longer solid */
  update(g: CanvasRenderingContext2D, dt: number) {
    if (!this.hole && !this.destroyed) {
      LandTile.prototype.update.call(this, g, dt)
      this.drawTile(g, this.skin)
      return true
    }
    if (this.game.dirtRespawn) this.respawn = single(this.respawn - dt)
    if (this.respawn < 0) {
      this.refill()
      this.isSolid = false
      this.discovered = true
    }
    return true
  }
  /** slot 36 0x44cb60, run in the map's second pass (types 6 and 0x3b): once found, the found art over the dirt (slot 54) */
  drawFoundPass(g: CanvasRenderingContext2D) {
    if (this.discovered) this.drawFound(g, this.found)
  }
  /** slot 54 0x44cb90: the four corner pieces, every one drawn, each corner's index keeping only this column's two cells
      (top corners & ~0xa / & ~0x5, bottom corners the same), so the found art joins only up and down */
  drawFound(g: CanvasRenderingContext2D, key: string) {
    const img = this.game.img(key),
      c = this.col,
      r = this.row
    const piece = (idx: number, dx: number, dy: number) =>
      g.drawImage(img.el, (idx & 3) * 32, (idx >> 2) * 32, 32, 32, dx, dy, 32, 32)
    piece(this.cornerIndex(c - 1, r - 1) & ~0xa, c * 32 - 16, r * 32 - 16)
    piece(this.cornerIndex(c, r - 1) & ~0x5, c * 32 + 16, r * 32 - 16)
    piece(this.cornerIndex(c - 1, r) & ~0xa, c * 32 - 16, r * 32 + 16)
    piece(this.cornerIndex(c, r) & ~0x5, c * 32 + 16, r * 32 + 16)
  }
}
/** FakeRockLandTile (59): the same with rock art */
export class FakeRockTile extends FakeGrassTile {
  constructor() {
    super()
    this.type = TileType.FakeRock
    this.skin = 'skin_rock'
    this.found = 'skin_discoveredfakerock'
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.type = TileType.FakeRock
  }
  /** slot 52 0x445750: rock's numbers (2, 201, 203) */
  typeId() {
    return this.destroyed ? TileType.BlastedRock : this.hole ? TileType.DugRock : TileType.Rock
  }
  canDig(_jack = 0) {
    return false
  }
  /** slot 38 is LandTile's (0x445580) */
  floorQ() {
    return LandTile.prototype.floorQ.call(this)
  }
  destroy() {
    this.destroyed = true
    this.isSolid = false
  }
  /** slot 2 0x44cdd0: drawn as rock while intact; nothing comes back */
  update(g: CanvasRenderingContext2D, dt: number) {
    if (!this.hole && !this.destroyed) {
      LandTile.prototype.update.call(this, g, dt)
      this.drawTile(g, this.skin)
    }
    return true
  }
}

/** WaterTile (55, ctor 0x445xxx: solid, reports touches, does not move or collide, type 0x37): slot 2 0x44d900, slot 17/48
    0x4459d0 (ground factor 0.3 while something is held in it, else 0.6), slot 29 0x44d970 (Granny's +0xf94: "water" sound and
    splashes), slot 34 0x44d8b0, slot 51 0x445a00 (dug when not already a hole), slot 52 0x445a10 (55, 204 dug, 205 destroyed).
    Dug or blown up, it comes back like dirt (+0x6c counts down while the game's dirt respawns). */
export class WaterTile extends LandTile {
  constructor() {
    super()
    this.type = TileType.Water
    this.isSolid = true
    this.reportsTouches = true
    this.ridesPlatforms = false
    this.collidesWithSolids = false
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false
    this.destroyed = false
    this.occupant = null
    this.secondOccupant = null
    this.stage = 0
    this.refilling = false
    this.type = TileType.Water
    this.isSolid = true
    this.ridesPlatforms = false
    this.collidesWithSolids = false
    this.reportsTouches = true
  }
  typeId() {
    return this.destroyed ? TileType.BlastedWater : this.hole ? TileType.DugWater : TileType.Water
  }
  canDig(_jack = 0) {
    return !this.hole
  }
  groundFactor() {
    return this.hasOcc() ? single(0.3) : single(0.6)
  }
  touchedByGranny(g: GameObject) {
    ;(g as unknown as { inWater: boolean }).inWater = true
  }
  update(g: CanvasRenderingContext2D, dt: number) {
    if (!this.hole && !this.destroyed) {
      super.update(g, dt)
      this.drawTile(g, 'skin_water')
      return true
    }
    if (this.game.dirtRespawn) this.respawn = single(this.respawn - dt)
    if (this.respawn < 0) this.refill()
    return true
  }
}

/** a lava bubble (0x44d420, 0x34 bytes): rises from the bottom of the cell with a random upward acceleration (0..0.1 px/tick^2)
    and disappears 30 px above where it started; one of the four 8x8 bubbles of the skin's lavabubbles */
class LavaBubble {
  vx = 0
  vy = 0
  vz = 0
  ax = 0
  ay: number
  az = 0
  x: number
  y: number
  z: number
  top: number
  sx: number
  sy: number
  constructor(p: { x: number; y: number; z: number }) {
    this.ay = single((rand() / 32767) * -0.1)
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.sx = rand() / 32767 <= 0.5 ? 0 : 8
    this.sy = rand() / 32767 <= 0.5 ? 0 : 8
    this.top = single(this.y - 30.0)
  }
  /** 0x44d510: false once it has risen to its top; drawn centred (x - 4, y - 4) */
  step(g: CanvasRenderingContext2D, img: CanvasImageSource, dt: number) {
    this.vx = single(this.vx + dt * this.ax)
    this.vy = single(this.ay * dt + this.vy)
    this.vz = single(this.az * dt + this.vz)
    this.x = single(this.vx * dt + this.x)
    this.y = single(this.vy * dt + this.y)
    this.z = single(dt * this.vz + this.z)
    if (!(this.top < this.y)) return false
    g.drawImage(img, this.sx, this.sy, 8, 8, ftol(this.x - 4.0), ftol(this.y - 4.0), 8, 8)
    return true
  }
}

/** LavaLandTile, the bog (7; ctor 0x44xxxx: not solid, type 7): slot 2 0x44d640 (nothing drawn there), slot 13 0x44d880 (y + 2,
    h - 8), slot 14 0x44d7f0 (a mover whose middle is within 32 px of its middle sinks: slot 24, Granny drops her item and
    "bog_die"s), slot 34 0x44d5d0 (first bubble in 0..5 ticks; joins the map's lava list +0x4c8), and the lava passes of
    Map::update 0x447c50, before every object: slot 64 0x44d660, slot 65 0x456290 (bubbles), slot 66 0x44d780 (the skin's lava). */
export class LavaTile extends LandTile {
  bubbles: LavaBubble[] = [] // +0x7c
  bubbleT = 0 // +0x88
  constructor() {
    super()
    this.type = TileType.Lava
    this.isSolid = false
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false
    this.destroyed = false
    this.occupant = null
    this.secondOccupant = null
    this.stage = 0
    this.refilling = false
    this.bubbleT = single((rand() / 32767) * 5.0)
    map.lava.push(this)
  }
  getRect(): Rect {
    const R = super.getRect()
    return { x: R.x, y: single(R.y + 2.0), w: R.w, h: single(R.h - 8.0) }
  }
  onContact(rec: Rec) {
    MapObject.prototype.onContact.call(this, rec) // 0x44d7f0 calls 0x46f120, not the land tiles' 0x44c620
    const o = rec.other
    const a = this.getRect(),
      b = o.getRect()
    if (o.collidesWithSolids && Math.abs(single(a.x + a.w * 0.5) - single(b.w * 0.5 + b.x)) < 32)
      (o as unknown as { bogged?: (t: LandTile) => void }).bogged?.(this)
  }
  update(_g: CanvasRenderingContext2D, dt: number) {
    LandTile.prototype.update.call(this, _g, dt)
    return true
  }
  /** slot 64 0x44d660: the background behind the cell, each of its 32 rows shifted by 8 * sin((row + t) * 0.1), t = the
      map's time (DAT_004f7e30, + dt every Map::update) */
  lavaHaze(g: CanvasRenderingContext2D) {
    const bg = this.game.img('bg').el
    for (let i = 0; i < 32; i++) {
      const a = single((i + this.game.lavaTime) * 0.1)
      const s = single(single(Math.sin(a)) * 8.0)
      const sx = ftol(s + (this.col << 5))
      g.drawImage(bg, sx, (this.row << 5) + i, 32, 1, this.col << 5, (this.row << 5) + i, 32, 1)
    }
  }
  /** slot 65 0x456290 */
  lavaBubbles(g: CanvasRenderingContext2D, dt: number) {
    const img = this.game.img('skin_lavabubbles').el
    this.bubbles = this.bubbles.filter(b => b.step(g, img, dt))
    this.bubbleT = single(this.bubbleT - dt)
    if (this.bubbleT < 0) {
      const r = rand()
      this.bubbleT = single(5.0 + single((r / 32767) * 5.0))
      const rx = rand()
      const p = { x: single((this.col << 5) + single((rx / 32767) * 32.0)), y: single(this.row * 32.0 + 32.0), z: 0 }
      this.bubbles.push(new LavaBubble(p))
    }
  }
  /** slot 66 0x44d780 */
  lavaDraw(g: CanvasRenderingContext2D) {
    g.drawImage(this.game.img('skin_lava').el, this.col << 5, this.row << 5)
  }
}
