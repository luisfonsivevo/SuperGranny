/* Map, tiles and the collision manager, ported from prog.exe. Addresses name the original functions.
   Positions/velocities are float32 in the original; every store goes through single(). */
import { single, floor, ceil, ftol, rand } from './float.ts'
import { ParticleEffect, vector } from './fx.ts'
import { rectOverlap, commonCenter, contactSide, type Rect, type Vec } from './geom.ts'
import type { Game } from './game.ts'
import type { Cage } from './mechanisms.ts'
import { Side, TileType } from './codes.ts'

export const COLS = 20,
  ROWS = 14

/** One contact record as built by the gather (10 dwords): [other, a, b, 0, side, self, a', b', 0, side']. */
export type Rec = {
  other: GameObject
  a: number
  b: number // rec[1], rec[2]: contact centre relative to own rect origin
  side: Side // rec[4]
  self: GameObject // rec[5]
  otherA: number
  otherB: number // rec[6], rec[7]: centre relative to the other's rect
  otherSide: Side // rec[9]
}

/** GameObject / MapObject base. The byte flags +0x28..+0x33 and +0x40 are named by what they do; the comments give the offsets. */
export class GameObject {
  game!: Game
  map: GameMap | null = null // +0xc
  x = 0
  y = 0
  z = 0 // +0x10..+0x18
  contacts: Rec[] = [] // list at +0x1c/+0x20
  lateUpdate = false // +0x28: updated in the map's second pass
  ridesPlatforms = false // +0x29: takes the velocity of a moving platform it stands on
  isLadder = false // +0x2a
  canClimb = false // +0x2b: uses ladders
  collidesWithSolids = false // +0x2c
  isSolid = false // +0x2d
  usesMonkeyBars = false // +0x2e
  isMonkeyBars = false // +0x2f
  canLeaveLadderSideways = false // +0x30: may step off a ladder sideways
  reportsTouches = false // +0x31: touching it calls other.touch(this) (slot 25)
  pushesCrates = false // +0x32: a crate does not stop it (Granny pushes crates)
  plansFalls = false // +0x33: plans routes through falls (read by 0x46a110); the Character ctor 0x46ef30 sets it
  lastDt = 0 // +0x3c: the dt of this frame's update
  destroyed = false // +0x40: destroyed by a bomb (a land tile then regrows)
  type: TileType = TileType.None // +0x4c
  col = 0
  row = 0 // +0x50, +0x54
  alive = true

  /* slot 13 */ getRect(): Rect {
    return { x: 0, y: 0, w: 0, h: 0 }
  }
  /* slot 16 */ getVel(): Vec {
    return { x: 0, y: 0, z: 0 }
  }
  /* slot 17 */ groundFactor() {
    return single(0.3)
  }
  /* slot 52 */ typeId() {
    return this.type
  }
  /* slot 37 (0x94): solid for route planning and digging (0x443c00) */ solidQ() {
    return this.isSolid
  }
  /* slot 38 (0x98): a floor to stand on for route planning (0x443c10 -> slot 37) */ floorQ() {
    return this.solidQ()
  }
  /* slot 9..12: edge setters (characters override) */
  setRight(_v: number) {}
  setLeft(_v: number) {}
  setTop(_v: number) {}
  setBottom(_v: number) {}
  /* slot 19 */ addVel(_v: Vec) {}
  /* slot 20: the velocity of what it stands on (a moving platform), added while integrating */ setExt(_v: Vec) {}
  /* slot 25: touched an object with reportsTouches */ touch(_o: GameObject) {}
  /* slot 27 */ touchedByCat(_cat: GameObject) {}
  /* slot 29 */ touchedByGranny(_g: GameObject) {}
  touchedByAgent?(a: GameObject): void
  blockedL = false
  blockedR = false
  blockedU = false
  blockedD = false
  blockedSideways = false // +0x35..+0x38, +0x34

  /** 0x46f120 MapObject::onContact (this = receiver, rec.other = the other object). */
  onContact(rec: Rec) {
    const o = rec.other
    const T = this.getRect()
    if (this.isSolid && o.collidesWithSolids) {
      this.contacts.push(rec)
      const O = o.getRect()
      const Tb = single(T.h + T.y),
        Ob = single(O.h + O.y),
        Or = single(O.w + O.x),
        Tr = single(T.w + T.x)
      if (Ob < Tb + 2.25 && O.y > T.y - 2.25 && Or < Tr + 1.25 && O.x > T.x - 1.25) {
        o.setBottom(T.y)
      } else {
        switch (rec.side) {
          case Side.Left: {
            o.setRight(T.x)
            const v = o.getVel()
            if (v.x > 0) {
              o.addVel({ x: single(-v.x), y: 0, z: v.z })
              o.blockedSideways = true
            }
            o.blockedR = true // +0x36
            break
          }
          case Side.Right: {
            o.setLeft(single(T.x + T.w))
            const v = o.getVel()
            if (v.x < 0) {
              o.addVel({ x: single(-v.x), y: 0, z: v.z })
              o.blockedSideways = true
            }
            o.blockedL = true // +0x35
            break
          }
          case Side.Top: {
            const v = o.getVel()
            if (!(v.y < 0) && rec.a >= 0 && rec.a <= T.w) o.setBottom(T.y)
            break
          }
          case Side.Bottom:
            o.setTop(Tb)
            o.blockedU = true // +0x37
            break
        }
      }
    }
    if (this.collidesWithSolids) {
      if (o.isSolid) this.contacts.push(rec)
      if (this.collidesWithSolids && o.isLadder) this.contacts.push(rec)
    }
    if (this.usesMonkeyBars && o.isMonkeyBars) this.contacts.push(rec)
    if (this.isMonkeyBars && o.usesMonkeyBars) {
      if (Math.abs(rec.otherB - 3.0) < 3) o.setTop(T.y)
      this.contacts.push(rec)
    }
    if (o.reportsTouches) this.touch(o)
  }

  /** slot 2 base (0x46dfd0 MapObject::update): remember dt, clear the contact list. */
  update(_g: CanvasRenderingContext2D, dt: number): boolean {
    this.lastDt = dt
    this.contacts = []
    return true
  }
}

/** MapObject: grid-placed object with the 32x30 default rect (0x46c1d0). */
export class MapObject extends GameObject {
  cell: Record<string, string> = {} // the map cell's own settings (<number>, ...)
  tile = 0 // the map cell's tile number (the tiles.txt node slot 0 is given)
  caged = -1 // +0x48 / +0x41: the cell's <caged> group (0..9), read by slot 33 (0x443b80); kept for the map's life
  /** +0x44: the Cage round it now (placement makes one while it is caged; opening only clears this) */
  cage: Cage | null = null
  /** slot 50 0x443cf0 (a bomb): only +0x40 is set */
  destroy() {
    this.destroyed = true
  }
  /** slot 51 0x443d00: nothing but land is dug */
  canDig(_jack = 0) {
    return false
  }
  /** slot 33 0x443b80 */
  readCell() {
    if (this.cell.caged === undefined) return
    const n = parseInt(this.cell.caged, 10) || 0
    this.caged = 0 <= n && n < 10 ? n : -1
  }
  /** slot 34 placement 0x46fe60: a caged object gets a Cage around it (group <caged>) */
  place(map: GameMap, col: number, row: number) {
    this.map = map
    this.col = col
    this.row = row
    this.x = single(col * 32)
    this.y = single(row * 32)
    this.z = 0
    this.destroyed = false
    if (this.caged >= 0) this.game.cageAround(this)
  }
  getRect(): Rect {
    return { x: single(this.col * 32), y: single(32 * this.row), w: 32, h: 30 }
  }
  /** spawn point of objects created here (0x4013c0) */
  spawnPos() {
    return { x: single(this.col * 32 + 16), y: single(this.row * 32 + 32 - 1.0), z: 0 }
  }
}

/** Collision manager at map+0x24: the 20x14 cell grid and the vector of moving objects. */
export class Collision {
  grid: (MapObject | null)[] = new Array(COLS * ROWS).fill(null)
  dyn: GameObject[] = []
  cell(c: number, r: number) {
    return c >>> 0 < COLS && r >>> 0 < ROWS ? this.grid[r + c * ROWS] : null
  }

  /** 0x406440 gather(obj, dt) — see notes: two loops, records are built asymmetrically on purpose. */
  gather(obj: GameObject, dt: number) {
    const R0 = obj.getRect()
    const E = { x: single(R0.x - dt), y: single(R0.y - dt), w: single(R0.w + 2 * dt), h: single(R0.h + 2 * dt) }
    let colFrom = ftol(single(floor(single(E.x * 0.03125)))),
      rowFrom = ftol(single(floor(single(E.y * 0.03125))))
    let colTo = ftol(single(ceil(single((E.w + E.x) * 0.03125)))),
      rowTo = ftol(single(ceil(single((E.h + E.y) * 0.03125))))
    if (colFrom < 0) colFrom = 0
    if (rowFrom < 0) rowFrom = 0
    if (colTo > 19) colTo = 19
    if (rowTo > 13) rowTo = 13
    for (let c = colFrom; c <= colTo; c++) {
      for (let r = rowFrom; r <= rowTo; r++) {
        const t = this.grid[r + c * ROWS]
        if (!t || t === obj) continue
        const R = obj.getRect()
        const E2 = { x: single(R.x - dt), y: single(R.y - dt), w: single(R.w + 2 * dt), h: single(R.h + 2 * dt) }
        const T = t.getRect()
        if (!rectOverlap(R, T)) continue
        const C = commonCenter(E2, T)
        const aSelf = single(C.x - E2.x),
          bSelf = single(C.y - E2.y),
          aOther = single(C.x - T.x),
          bOther = single(C.y - T.y)
        const sA = contactSide(R, C, obj.getVel(), dt)
        const sB = contactSide(T, C, obj.getVel(), dt)
        obj.onContact({ other: t, a: aSelf, b: bSelf, side: sA, self: obj, otherA: aOther, otherB: bOther, otherSide: sB })
        t.onContact({ other: obj, a: aOther, b: bOther, side: sB, self: t, otherA: aSelf, otherB: bSelf, otherSide: sA })
      }
    }
    for (let i = 0; i < this.dyn.length; i++) {
      const o = this.dyn[i]
      if (o === obj) continue
      const O = obj.getRect()
      const P = o.getRect()
      const Pe = { x: single(P.x - dt), y: single(P.y - dt), w: single(P.w + 2 * dt), h: single(P.h + 2 * dt) }
      if (!rectOverlap(O, P)) continue
      const C = commonCenter(O, Pe)
      const aSelf = single(C.x - O.x),
        bSelf = single(C.y - O.y),
        aOther = single(C.x - Pe.x),
        bOther = single(C.y - Pe.y)
      const sA = contactSide(O, C, obj.getVel(), dt)
      const sB = contactSide(Pe, C, obj.getVel(), dt)
      obj.onContact({ other: o, a: aSelf, b: bSelf, side: sA, self: obj, otherA: aOther, otherB: bOther, otherSide: sB })
      o.onContact({ other: obj, a: aOther, b: bOther, side: sB, self: o, otherA: aSelf, otherB: bSelf, otherSide: sA })
    }
  }

  /** 0x4061d0: true when the rect is on screen and overlaps no solid cell (and no solid moving object). */
  isFree(R: Rect, skipGrid = false): boolean {
    if (!(R.x >= 0) || !(R.y >= 0)) return false
    const right = single(R.w + R.x),
      bottom = single(R.y + R.h)
    if (!(right <= 640) || !(bottom <= 480)) return false
    if (!skipGrid) {
      let colFrom = ftol(single(floor(single(R.x * 0.03125)))),
        rowFrom = ftol(single(floor(single(R.y * 0.03125))))
      let colTo = ftol(single(ceil(single(right * 0.03125)))),
        rowTo = ftol(single(ceil(single(bottom * 0.03125))))
      if (colTo < 0 || rowTo < 0 || colFrom > 19 || rowFrom > 13) return false
      if (colFrom < 0) colFrom = 0
      if (rowFrom < 0) rowFrom = 0
      if (colTo > 19) colTo = 19
      if (rowTo > 13) rowTo = 13
      for (let c = colFrom; c <= colTo; c++)
        for (let r = rowFrom; r <= rowTo; r++) {
          const t = this.grid[r + c * ROWS]
          if (t && t.isSolid && rectOverlap(R, t.getRect())) return false
        }
    }
    for (const o of this.dyn) if (o.isSolid && rectOverlap(R, o.getRect())) return false
    return true
  }
}

/* ---------------- tiles ---------------- */

export class LandTile extends MapObject {
  hole = false // +0x70
  stage = 0 // +0x74 dig stage
  respawn = 0 // +0x6c
  refilling = false // +0x60
  refillT = 0 // +0x5c
  occupant: GameObject | null = null // +0x64
  secondOccupant: GameObject | null = null // +0x68
  revealed = false // +0x78 (hidden ladder)
  skinKey = ''

  /** slot 14 0x44c620 (every land tile's, but fake dirt and rock, lava, ...): deeper than 15 px into an empty hole ->
      other.slot31 (an agent is trapped; empty for Granny and cats) */
  onContact(rec: Rec) {
    if (!this.hole) {
      super.onContact(rec)
      return
    }
    if (15 < rec.b && !this.occupant && !this.secondOccupant)
      (rec.other as unknown as { trapIn?: (t: LandTile) => void }).trapIn?.(this)
  }
  /** slot 55 0x44c1f0 (every land tile's: a rock the jackhammer digs too), run from the game's dig list after the map update: the background region at
      (col*32-2, row*32-4, 36x36) is drawn over the tile through a digalpha luminance mask. Returns false to leave the list. */
  drawDig(g: CanvasRenderingContext2D, dt: number): boolean {
    let m: number
    if (!this.refilling) {
      if (!(this.stage > 0 && this.stage < 4)) return true
      m = this.stage - 1
    } else {
      this.refillT = single(dt + this.refillT)
      if (6 < this.refillT) return false
      m = 2 - ftol(this.refillT)
      if (m < 0) m = 0
      if (2 < m) m = 2
    }
    this.game.drawThroughMask(g, 'dig' + m, this.col * 32 - 2, this.row * 32 - 4)
    return true
  }
  /** 0x44bdf0 corner index from same-type neighbours. */
  cornerIndex(c: number, r: number) {
    const m = this.map!.col
    const same = (cc: number, rr: number) => {
      const t = m.cell(cc, rr)
      return !!t && t.typeId() === this.typeId()
    }
    return (same(c, r) ? 8 : 0) | (same(c + 1, r) ? 4 : 0) | (same(c, r + 1) ? 2 : 0) | (same(c + 1, r + 1) ? 1 : 0)
  }
  /** 0x44bef0 LandTile::drawTile: four 32x32 corner pieces centred on the grid corners. */
  drawTile(g: CanvasRenderingContext2D, key: string) {
    const img = this.game.img(key)
    const m = this.map!.col,
      c = this.col,
      r = this.row
    const same = (cc: number, rr: number) => {
      const t = m.cell(cc, rr)
      return !!t && t !== this && t.typeId() === this.typeId()
    }
    const piece = (idx: number, dx: number, dy: number) =>
      g.drawImage(img.el, (idx & 3) * 32, (idx >> 2) * 32, 32, 32, dx, dy, 32, 32)
    piece(this.cornerIndex(c - 1, r - 1), c * 32 - 16, r * 32 - 16)
    if (!same(c + 1, r)) piece(this.cornerIndex(c, r - 1), c * 32 + 16, r * 32 - 16)
    if (!same(c, r + 1)) piece(this.cornerIndex(c - 1, r), c * 32 - 16, r * 32 + 16)
    if (!same(c + 1, r + 1)) piece(this.cornerIndex(c, r), c * 32 + 16, r * 32 + 16)
  }
  /** slot 51 (0xcc) 0x4456b0; the argument is 1 for the jackhammer */
  canDig(_jack = 0) {
    return false
  }
  /** slot 38 0x445580: solid, or a dug hole / tile types 201, 204 */
  floorQ() {
    if (this.solidQ()) return true
    const t = this.typeId()
    return t === 200 || t === 201 || t === 204
  }
  /** slot 58 0x44c710 (shared by every land tile): on a stage change, add the tile to the game's dig list when digging starts, and
      throw crumbs: the dirt texture's 32-px-wide band at (96, 96 + (old*35-35)/3), cut into 1-2 px bits every 2 rows for n rows,
      flying away from Granny horizontally and toward her head height, falling at 0.2 px/tick^2 (the 0x51c list) */
  setStage(s: number, n: number) {
    if (this.stage === s) return
    this.refilling = false
    if (s !== 0 && this.stage === 0) this.game.addDigging(this) // 0x413e60: game+0x4ec
    const band = Math.trunc((this.stage * 0x23 - 0x23) / 3)
    const gr = this.game.granny,
      dirt = this.game.img('skin_dirt')
    for (let row = 0; row < n; row += 2) {
      const sy = band + 0x60 + row
      let cx = 0
      do {
        const sx = cx + 0x60
        const w = rand() / 32767 <= 0.5 ? 1 : 2
        const h = rand() / 32767 <= 0.5 ? 1 : 2
        cx += w
        const px = single(cx + single(this.col * 32.0)),
          py = single(single(single(32.0 * this.row) + row) + band),
          pz = 0
        const gx = gr ? gr.x : 0,
          gy = gr ? gr.y : 0,
          gz = gr ? gr.z : 0
        const rowTo = rand()
        let vy = single(single(gy - 32.0) - py),
          vz = single(gz - pz)
        let vx = single(single(single(gx + single(16.0 - single(single(rowTo / 32767) * 32.0))) - px) * -1.0)
        const k = single(single(single(rand() / 32767) * 0.1) + 0.02)
        vx = single(k * vx)
        vy = single(k * vy)
        vz = single(k * vz)
        this.game.addBackParticle(
          new ParticleEffect(dirt, { x: sx, y: sy, w, h }, vector(px, py, pz), vector(vx, vy, vz), vector(0, 0.2, 0)),
        )
      } while (cx < 0x20)
    }
    this.stage = s
  }
  /** slot 61 0x44c6e0 (every land tile) */
  finishDig() {
    // 0x4235e0 (dig finished): opens the pending tip if it is 1_9, 2_3 or 2_1
    this.game.trigger('/tips/tutorial/1_9')
    this.game.trigger('/tips/tutorial/2_3')
    this.game.trigger('/tips/tutorial/2_1')
    this.respawn = single(200)
    this.hole = true
    this.stage = 0
    this.isSolid = false
  }
  /** slot 56 0x44c520 */
  refill() {
    const R = this.getRect()
    R.x = single(R.x + 3.0)
    R.w = single(R.w - 6.0)
    R.h = single(R.h - 6.0)
    if (!this.occupant && !this.map!.col.isFree(R) && this.stage > 3) return
    // 0x44c520: an occupied hole fires 2_5 and squishes what is in it (slot 44)
    if (!this.destroyed) {
      if (this.occupant || this.secondOccupant) this.game.trigger('/tips/tutorial/2_5')
      ;(this.occupant as unknown as { squish?: () => void } | null)?.squish?.()
    }
    if (!this.destroyed) (this.secondOccupant as unknown as { squish?: () => void } | null)?.squish?.()
    this.occupant = null
    this.secondOccupant = null
    this.respawn = single(-1.0)
    this.hole = false
    this.destroyed = false
    this.refilling = true
    this.refillT = 0
    this.stage = 0
    this.isSolid = true
  }
  /** slot 50 (0xc8) 0x44c610: destroyed (a bomb): +0x40 set, nothing held */
  destroy() {
    this.destroyed = true
    this.occupant = null
    this.secondOccupant = null
  }
  /** slot 57 (0xe4) 0x445550: something is held in it */
  hasOcc() {
    return this.occupant !== null || this.secondOccupant !== null
  }
  /** slot 63 (0xfc) 0x445610: neither destroyed nor dug */
  intact() {
    return !this.destroyed && !this.hole
  }
  /** slot 59 0x44c6c0: an agent is held in this hole (fires the tutorial's 2_4) and the hole is solid again */
  setOccupant(o: GameObject) {
    this.game.trigger('/tips/tutorial/2_4')
    this.occupant = o
    this.isSolid = true
  }
}

/** Dirt (type 1). */
export class GrassTile extends LandTile {
  constructor() {
    super()
    this.type = TileType.Grass
    this.isSolid = true
  }
  /** slot 34 0x44c680 */
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false
    this.destroyed = false
    this.occupant = null
    this.secondOccupant = null
    this.stage = 0
    this.refilling = false
    this.isSolid = true
    this.type = TileType.Grass
  }
  /** 0x44c660 */
  typeId(): number {
    return this.destroyed ? TileType.BlastedGrass : this.hole ? TileType.DugGrass : TileType.Grass
  }
  /** slot 51 0x446050 */
  canDig(_jack = 0) {
    return !this.hole && !this.destroyed
  }
  /** slot 50 0x44ca00 */
  destroy() {
    this.respawn = single(200)
    this.destroyed = true
    this.stage = 0
    this.isSolid = false
  }
  /** 0x44c490 */
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    if (!this.hole && !this.destroyed) {
      this.drawTile(g, 'skin_dirt')
      return true
    }
    if (this.game.dirtRespawn) this.respawn = single(this.respawn - dt)
    if (!(this.respawn > 0) && !(this.respawn === 0)) this.refill()
    return true
  }
}

export class RockTile extends LandTile {
  constructor() {
    super()
    this.type = TileType.Rock
    this.isSolid = true
  }
  /** slot 34 0x44d120 */
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false
    this.destroyed = false
    this.occupant = null
    this.secondOccupant = null
    this.stage = 0
    this.refilling = false
    this.isSolid = true
  }
  /** slot 52 0x445630 */
  typeId(): number {
    return this.destroyed ? TileType.BlastedRock : this.hole ? TileType.DugRock : TileType.Rock
  }
  /** slot 51 0x445650: only the jackhammer digs rock */
  canDig(jack = 0) {
    return 1 <= jack && !this.hole && !this.destroyed
  }
  /** slot 50 0x44ca20 */
  destroy() {
    this.destroyed = true
    this.isSolid = false
  }
  /** slot 2 0x44d160: drawn while intact; a dug or blown-up rock does not come back */
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    if (!this.hole && !this.destroyed) this.drawTile(g, 'skin_rock')
    return true
  }
}

export class LadderTile extends LandTile {
  constructor() {
    super()
    this.type = TileType.Ladder
    this.isLadder = true
    this.collidesWithSolids = false
    this.isSolid = false
  }
  /** 0x44d250 */
  getRect(): Rect {
    return { x: single(this.col * 32 + 3.2), y: single(32 * this.row - 2.0), w: single(25.6), h: 34 }
  }
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    this.drawTile(g, 'skin_ladder')
    return true
  }
}

export class HiddenLadderTile extends LadderTile {
  constructor() {
    super()
    this.type = TileType.HiddenLadder
    this.isLadder = false
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false
    this.destroyed = false
    this.occupant = null
    this.secondOccupant = null
    this.stage = 0
    this.refilling = false
    this.revealed = false
  }
  /** 0x44d2d0: appears once every cat is home, from the bottom up. */
  update(g: CanvasRenderingContext2D, dt: number) {
    GameObject.prototype.update.call(this, g, dt)
    if (!this.game.rescued) {
      this.isLadder = false
      return true
    }
    const below = this.map!.col.cell(this.col, this.row + 1)
    if (below && below.typeId() === this.typeId() && !(below as LandTile).revealed) return true
    this.revealed = true
    this.drawTile(g, 'skin_escapeladder')
    this.isLadder = true
    return true
  }
}

/* ---------------- map ---------------- */

export class GameMap {
  col = new Collision()
  objects: MapObject[] = [] // map+0x18 in creation order
  flowers: MapObject[] = [] // map+0x524
  picked = 0 // map+0x530
  rescuedCount = 0 // map+0x540
  catSpawns: MapObject[] = [] // map+0x534 (0x448350)
  lava: import('./specialTiles.ts').LavaTile[] = [] // map+0x4c8
  constructor(readonly game: Game) {}
  cell(c: number, r: number) {
    return this.col.cell(c, r)
  }

  /** 0x447c50 Map::update: pass 1 objects without the late flag, pass 2 the late ones. */
  update(g: CanvasRenderingContext2D, dt: number) {
    // the lava passes: slot 64 (haze) of every bog tile, then slot 65 (bubbles), then slot 66 (the lava art)
    this.game.lavaTime = single(this.game.lavaTime + dt)
    for (const t of this.lava) t.lavaHaze(g)
    for (const t of this.lava) t.lavaBubbles(g, dt)
    for (const t of this.lava) t.lavaDraw(g)
    for (const o of this.objects) if (!o.lateUpdate) o.update(g, dt)
    // the second pass: the fake tiles (types 6 and 0x3b) draw their found art (slot 36), the late objects update
    for (const o of this.objects) {
      if (o.type === TileType.FakeGrass || o.type === TileType.FakeRock)
        (o as unknown as { drawFoundPass(g: CanvasRenderingContext2D): void }).drawFoundPass(g)
      else if (o.lateUpdate) o.update(g, dt)
    }
  }
}
