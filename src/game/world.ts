/* Map, tiles and the collision manager, ported from prog.exe. Addresses name the original functions.
   Positions/velocities are float32 in the original; every store goes through f(). */
import { f, floor, ceil, ftol, rand } from './f32'
import { ParticleEffect, v3 } from './fx'
import { rectOverlap, commonCenter, contactSide, type Rect, type Vec } from './geom'
import type { Game } from './game'

export const COLS = 20, ROWS = 14

/** One contact record as built by the gather (10 dwords): [other, a, b, 0, side, self, a', b', 0, side']. */
export type Rec = {
  other: GameObject
  a: number; b: number          // rec[1], rec[2]: contact centre relative to own rect origin
  side: number                  // rec[4]
  self: GameObject              // rec[5]
  a2: number; b2: number        // rec[6], rec[7]: centre relative to the other's rect
  side2: number                 // rec[9]
}

/** GameObject / MapObject base. Byte flags keep their offsets as names. */
export class GameObject {
  game!: Game
  map: GameMap | null = null    // +0xc
  x = 0; y = 0; z = 0          // +0x10..+0x18
  contacts: Rec[] = []          // list at +0x1c/+0x20
  f28 = false  // late update
  f29 = false
  f2a = false  // ladder
  f2b = false  // can climb
  f2c = false  // collides with solids
  f2d = false  // solid
  f2e = false  // uses monkey bars
  f2f = false  // is monkey bars
  f30 = false  // may step off ladders sideways
  f31 = false  // reports touches (other.slot25(this))
  f32 = false
  f33 = false  // plans routes through falls (read by 0x46a110); the Character ctor 0x46ef30 sets it
  dt3c = 0     // +0x3c, the dt of this frame's update
  f40 = false
  type = 0     // +0x4c
  col = 0; row = 0             // +0x50, +0x54
  alive = true

  /* slot 13 */ getRect(): Rect { return { x: 0, y: 0, w: 0, h: 0 } }
  /* slot 16 */ getVel(): Vec { return { x: 0, y: 0, z: 0 } }
  /* slot 17 */ groundFactor() { return f(0.3) }
  /* slot 52 */ typeId() { return this.type }
  /* slot 37 (0x94): solid for route planning and digging (0x443c00) */ solidQ() { return this.f2d }
  /* slot 38 (0x98): a floor to stand on for route planning (0x443c10 -> slot 37) */ floorQ() { return this.solidQ() }
  /* slot 9..12: edge setters (characters override) */
  setRight(_v: number) {} setLeft(_v: number) {} setTop(_v: number) {} setBottom(_v: number) {}
  /* slot 19 */ addVel(_v: Vec) {}
  /* slot 20: the velocity of what it stands on (a moving platform), added while integrating */ setExt(_v: Vec) {}
  /* slot 25: touched an object with f31 */ touch(_o: GameObject) {}
  /* slot 27 */ touchedByCat(_cat: GameObject) {}
  /* slot 29 */ touchedByGranny(_g: GameObject) {}
  touchedByAgent?(a: GameObject): void
  blockedL = false; blockedR = false; blockedU = false; blockedD = false; blocked34 = false // +0x35..+0x38, +0x34

  /** 0x46f120 MapObject::onContact (this = receiver, rec.other = the other object). */
  onContact(rec: Rec) {
    const o = rec.other
    const T = this.getRect()
    if (this.f2d && o.f2c) {
      this.contacts.push(rec)
      const O = o.getRect()
      const Tb = f(T.h + T.y), Ob = f(O.h + O.y), Or = f(O.w + O.x), Tr = f(T.w + T.x)
      if (Ob < Tb + 2.25 && O.y > T.y - 2.25 && Or < Tr + 1.25 && O.x > T.x - 1.25) {
        o.setBottom(T.y)
      } else {
        switch (rec.side) {
          case 1: {
            o.setRight(T.x)
            const v = o.getVel()
            if (v.x > 0) { o.addVel({ x: f(-v.x), y: 0, z: v.z }); o.blocked34 = true }
            o.blockedR = true   // +0x36
            break
          }
          case 2: {
            o.setLeft(f(T.x + T.w))
            const v = o.getVel()
            if (v.x < 0) { o.addVel({ x: f(-v.x), y: 0, z: v.z }); o.blocked34 = true }
            o.blockedL = true   // +0x35
            break
          }
          case 3: {
            const v = o.getVel()
            if (!(v.y < 0) && rec.a >= 0 && rec.a <= T.w) o.setBottom(T.y)
            break
          }
          case 4:
            o.setTop(Tb)
            o.blockedU = true   // +0x37
            break
        }
      }
    }
    if (this.f2c) {
      if (o.f2d) this.contacts.push(rec)
      if (this.f2c && o.f2a) this.contacts.push(rec)
    }
    if (this.f2e && o.f2f) this.contacts.push(rec)
    if (this.f2f && o.f2e) {
      if (Math.abs(rec.b2 - 3.0) < 3) o.setTop(T.y)
      this.contacts.push(rec)
    }
    if (o.f31) this.touch(o)
  }

  /** slot 2 base (0x46dfd0 MapObject::update): remember dt, clear the contact list. */
  update(_g: CanvasRenderingContext2D, dt: number): boolean {
    this.dt3c = dt
    this.contacts = []
    return true
  }
}

/** MapObject: grid-placed object with the 32x30 default rect (0x46c1d0). */
export class MapObject extends GameObject {
  cell: Record<string, string> = {}   // the map cell's own settings (<number>, ...)
  tile = 0                            // the map cell's tile number (the tiles.txt node slot 0 is given)
  caged = -1                          // +0x48 / +0x41: the cell's <caged> group (0..9), read by slot 33 (0x443b80)
  /** slot 50 0x443cf0 (a bomb): only +0x40 is set */
  destroy() { this.f40 = true }
  /** slot 51 0x443d00: nothing but land is dug */
  canDig(_jack = 0) { return false }
  /** slot 33 0x443b80 */
  readCell() {
    if (this.cell.caged === undefined) return
    const n = parseInt(this.cell.caged, 10) || 0
    this.caged = 0 <= n && n < 10 ? n : -1
  }
  /** slot 34 placement 0x46fe60: a caged object gets a Cage around it (group <caged>) */
  place(map: GameMap, col: number, row: number) {
    this.map = map; this.col = col; this.row = row
    this.x = f(col * 32); this.y = f(row * 32); this.z = 0
    this.f40 = false
    if (this.caged >= 0) this.game.cageAround(this)
  }
  getRect(): Rect { return { x: f(this.col * 32), y: f(32 * this.row), w: 32, h: 30 } }
  /** spawn point of objects created here (0x4013c0) */
  spawnPos() { return { x: f(this.col * 32 + 16), y: f(this.row * 32 + 32 - 1.0), z: 0 } }
}

/** Collision manager at map+0x24: the 20x14 cell grid and the vector of moving objects. */
export class Collision {
  grid: (MapObject | null)[] = new Array(COLS * ROWS).fill(null)
  dyn: GameObject[] = []
  cell(c: number, r: number) { return c >>> 0 < COLS && r >>> 0 < ROWS ? this.grid[r + c * ROWS] : null }

  /** 0x406440 gather(obj, dt) — see notes: two loops, records are built asymmetrically on purpose. */
  gather(obj: GameObject, dt: number) {
    const R0 = obj.getRect()
    const E = { x: f(R0.x - dt), y: f(R0.y - dt), w: f(R0.w + 2 * dt), h: f(R0.h + 2 * dt) }
    let c0 = ftol(f(floor(f(E.x * 0.03125)))), r0 = ftol(f(floor(f(E.y * 0.03125))))
    let c1 = ftol(f(ceil(f((E.w + E.x) * 0.03125)))), r1 = ftol(f(ceil(f((E.h + E.y) * 0.03125))))
    if (c0 < 0) c0 = 0
    if (r0 < 0) r0 = 0
    if (c1 > 19) c1 = 19
    if (r1 > 13) r1 = 13
    for (let c = c0; c <= c1; c++) {
      for (let r = r0; r <= r1; r++) {
        const t = this.grid[r + c * ROWS]
        if (!t || t === obj) continue
        const R = obj.getRect()
        const E2 = { x: f(R.x - dt), y: f(R.y - dt), w: f(R.w + 2 * dt), h: f(R.h + 2 * dt) }
        const T = t.getRect()
        if (!rectOverlap(R, T)) continue
        const C = commonCenter(E2, T)
        const a0 = f(C.x - E2.x), b0 = f(C.y - E2.y), a1 = f(C.x - T.x), b1 = f(C.y - T.y)
        const sA = contactSide(R, C, obj.getVel(), dt)
        const sB = contactSide(T, C, obj.getVel(), dt)
        obj.onContact({ other: t, a: a0, b: b0, side: sA, self: obj, a2: a1, b2: b1, side2: sB })
        t.onContact({ other: obj, a: a1, b: b1, side: sB, self: t, a2: a0, b2: b0, side2: sA })
      }
    }
    for (let i = 0; i < this.dyn.length; i++) {
      const o = this.dyn[i]
      if (o === obj) continue
      const O = obj.getRect()
      const P = o.getRect()
      const Pe = { x: f(P.x - dt), y: f(P.y - dt), w: f(P.w + 2 * dt), h: f(P.h + 2 * dt) }
      if (!rectOverlap(O, P)) continue
      const C = commonCenter(O, Pe)
      const a0 = f(C.x - O.x), b0 = f(C.y - O.y), a1 = f(C.x - Pe.x), b1 = f(C.y - Pe.y)
      const sA = contactSide(O, C, obj.getVel(), dt)
      const sB = contactSide(Pe, C, obj.getVel(), dt)
      obj.onContact({ other: o, a: a0, b: b0, side: sA, self: obj, a2: a1, b2: b1, side2: sB })
      o.onContact({ other: obj, a: a1, b: b1, side: sB, self: o, a2: a0, b2: b0, side2: sA })
    }
  }

  /** 0x4061d0: true when the rect is on screen and overlaps no solid cell (and no solid moving object). */
  isFree(R: Rect, skipGrid = false): boolean {
    if (!(R.x >= 0) || !(R.y >= 0)) return false
    const right = f(R.w + R.x), bottom = f(R.y + R.h)
    if (!(right <= 640) || !(bottom <= 480)) return false
    if (!skipGrid) {
      let c0 = ftol(f(floor(f(R.x * 0.03125)))), r0 = ftol(f(floor(f(R.y * 0.03125))))
      let c1 = ftol(f(ceil(f(right * 0.03125)))), r1 = ftol(f(ceil(f(bottom * 0.03125))))
      if (c1 < 0 || r1 < 0 || c0 > 19 || r0 > 13) return false
      if (c0 < 0) c0 = 0
      if (r0 < 0) r0 = 0
      if (c1 > 19) c1 = 19
      if (r1 > 13) r1 = 13
      for (let c = c0; c <= c1; c++)
        for (let r = r0; r <= r1; r++) {
          const t = this.grid[r + c * ROWS]
          if (t && t.f2d && rectOverlap(R, t.getRect())) return false
        }
    }
    for (const o of this.dyn) if (o.f2d && rectOverlap(R, o.getRect())) return false
    return true
  }
}

/* ---------------- tiles ---------------- */

export class LandTile extends MapObject {
  hole = false        // +0x70
  stage = 0           // +0x74 dig stage
  respawn = 0         // +0x6c
  refilling = false   // +0x60
  refillT = 0         // +0x5c
  occ: GameObject | null = null   // +0x64
  occ2: GameObject | null = null  // +0x68
  revealed = false    // +0x78 (hidden ladder)
  skinKey = ''

  /** 0x44bdf0 corner index from same-type neighbours. */
  cornerIndex(c: number, r: number) {
    const m = this.map!.col
    const same = (cc: number, rr: number) => { const t = m.cell(cc, rr); return !!t && t.typeId() === this.typeId() }
    return (same(c, r) ? 8 : 0) | (same(c + 1, r) ? 4 : 0) | (same(c, r + 1) ? 2 : 0) | (same(c + 1, r + 1) ? 1 : 0)
  }
  /** 0x44bef0 LandTile::drawTile: four 32x32 corner pieces centred on the grid corners. */
  drawTile(g: CanvasRenderingContext2D, key: string) {
    const img = this.game.img(key)
    const m = this.map!.col, c = this.col, r = this.row
    const same = (cc: number, rr: number) => { const t = m.cell(cc, rr); return !!t && t !== this && t.typeId() === this.typeId() }
    const piece = (idx: number, dx: number, dy: number) =>
      g.drawImage(img.el, (idx & 3) * 32, (idx >> 2) * 32, 32, 32, dx, dy, 32, 32)
    piece(this.cornerIndex(c - 1, r - 1), c * 32 - 16, r * 32 - 16)
    if (!same(c + 1, r)) piece(this.cornerIndex(c, r - 1), c * 32 + 16, r * 32 - 16)
    if (!same(c, r + 1)) piece(this.cornerIndex(c - 1, r), c * 32 - 16, r * 32 + 16)
    if (!same(c + 1, r + 1)) piece(this.cornerIndex(c, r), c * 32 + 16, r * 32 + 16)
  }
  /** slot 51 (0xcc) 0x4456b0; the argument is 1 for the jackhammer */
  canDig(_jack = 0) { return false }
  /** slot 38 0x445580: solid, or a dug hole / tile types 201, 204 */
  floorQ() { if (this.solidQ()) return true; const t = this.typeId(); return t === 200 || t === 201 || t === 204 }
  /** slot 58 0x44c710 (shared by every land tile): on a stage change, add the tile to the game's dig list when digging starts, and
      throw crumbs: the dirt texture's 32-px-wide band at (96, 96 + (old*35-35)/3), cut into 1-2 px bits every 2 rows for n rows,
      flying away from Granny horizontally and toward her head height, falling at 0.2 px/tick^2 (the 0x51c list) */
  setStage(s: number, n: number) {
    if (this.stage === s) return
    this.refilling = false
    if (s !== 0 && this.stage === 0) this.game.addDigging(this)   // 0x413e60: game+0x4ec
    const band = Math.trunc((this.stage * 0x23 - 0x23) / 3)
    const gr = this.game.granny, dirt = this.game.img('skin_dirt')
    for (let row = 0; row < n; row += 2) {
      const sy = band + 0x60 + row
      let cx = 0
      do {
        const sx = cx + 0x60
        const w = rand() / 32767 <= 0.5 ? 1 : 2
        const h = rand() / 32767 <= 0.5 ? 1 : 2
        cx += w
        const px = f(cx + f(this.col * 32.0)), py = f(f(f(32.0 * this.row) + row) + band), pz = 0
        const gx = gr ? gr.x : 0, gy = gr ? gr.y : 0, gz = gr ? gr.z : 0
        const r1 = rand()
        let vy = f(f(gy - 32.0) - py), vz = f(gz - pz)
        let vx = f(f(f(gx + f(16.0 - f(f(r1 / 32767) * 32.0))) - px) * -1.0)
        const k = f(f(f(rand() / 32767) * 0.1) + 0.02)
        vx = f(k * vx); vy = f(k * vy); vz = f(k * vz)
        this.game.addBackParticle(new ParticleEffect(dirt, { x: sx, y: sy, w, h }, v3(px, py, pz), v3(vx, vy, vz), v3(0, 0.2, 0)))
      } while (cx < 0x20)
    }
    this.stage = s
  }
  /** slot 61 0x44c6e0 (every land tile) */
  finishDig() {
    // 0x4235e0 (dig finished): opens the pending tip if it is 1_9, 2_3 or 2_1
    this.game.trigger('/tips/tutorial/1_9'); this.game.trigger('/tips/tutorial/2_3'); this.game.trigger('/tips/tutorial/2_1')
    this.respawn = f(200); this.hole = true; this.stage = 0; this.f2d = false
  }
  /** slot 56 0x44c520 */
  refill() {
    const R = this.getRect()
    R.x = f(R.x + 3.0); R.w = f(R.w - 6.0); R.h = f(R.h - 6.0)
    if (!this.occ && !this.map!.col.isFree(R) && this.stage > 3) return
    // 0x44c520: an occupied hole fires 2_5 and squishes what is in it (slot 44)
    if (!this.f40) {
      if (this.occ || this.occ2) this.game.trigger('/tips/tutorial/2_5')
      ;(this.occ as unknown as { squish?: () => void } | null)?.squish?.()
    }
    if (!this.f40) (this.occ2 as unknown as { squish?: () => void } | null)?.squish?.()
    this.occ = null; this.occ2 = null
    this.respawn = f(-1.0)
    this.hole = false; this.f40 = false; this.refilling = true; this.refillT = 0
    this.stage = 0
    this.f2d = true
  }
  /** slot 50 (0xc8) 0x44c610: destroyed (a bomb): +0x40 set, nothing held */
  destroy() { this.f40 = true; this.occ = null; this.occ2 = null }
  /** slot 57 (0xe4) 0x445550: something is held in it */
  hasOcc() { return this.occ !== null || this.occ2 !== null }
  /** slot 63 (0xfc) 0x445610: neither destroyed nor dug */
  intact() { return !this.f40 && !this.hole }
  /** slot 59 0x44c6c0: an agent is held in this hole (fires the tutorial's 2_4) and the hole is solid again */
  setOccupant(o: GameObject) { this.game.trigger('/tips/tutorial/2_4'); this.occ = o; this.f2d = true }
}

/** Dirt (type 1). */
export class GrassTile extends LandTile {
  constructor() { super(); this.type = 1; this.f2d = true }
  /** slot 34 0x44c680 */
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false; this.f40 = false; this.occ = null; this.occ2 = null; this.stage = 0; this.refilling = false
    this.f2d = true; this.type = 1
  }
  /** 0x44c660 */
  typeId(): number { return this.f40 ? 202 : this.hole ? 200 : 1 }
  /** slot 51 0x446050 */
  canDig(_jack = 0) { return !this.hole && !this.f40 }
  /** slot 50 0x44ca00 */
  destroy() { this.respawn = f(200); this.f40 = true; this.stage = 0; this.f2d = false }
  /** 0x44c620 */
  onContact(rec: Rec) {
    if (!this.hole) { super.onContact(rec); return }
    // 0x44c620: deeper than 15 px into an empty hole -> other.slot31 (an agent is trapped; empty for Granny and cats)
    if (15 < rec.b && !this.occ && !this.occ2) (rec.other as unknown as { trapIn?: (t: LandTile) => void }).trapIn?.(this)
  }
  /** 0x44c490 */
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    if (!this.hole && !this.f40) { this.drawTile(g, 'skin_dirt'); return true }
    if (this.game.dirtRespawn) this.respawn = f(this.respawn - dt)
    if (!(this.respawn > 0) && !(this.respawn === 0)) this.refill()
    return true
  }
  /** slot 55 0x44c1f0, run from the game's dig list after the map update: the background region at
      (col*32-2, row*32-4, 36x36) is drawn over the tile through a digalpha luminance mask. Returns false to leave the list. */
  drawDig(g: CanvasRenderingContext2D, dt: number): boolean {
    let m: number
    if (!this.refilling) {
      if (!(this.stage > 0 && this.stage < 4)) return true
      m = this.stage - 1
    } else {
      this.refillT = f(dt + this.refillT)
      if (6 < this.refillT) return false
      m = 2 - ftol(this.refillT)
      if (m < 0) m = 0
      if (2 < m) m = 2
    }
    this.game.drawThroughMask(g, 'dig' + m, this.col * 32 - 2, this.row * 32 - 4)
    return true
  }
}

export class RockTile extends LandTile {
  constructor() { super(); this.type = 2; this.f2d = true }
  /** slot 34 0x44d120 */
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false; this.f40 = false; this.occ = null; this.occ2 = null; this.stage = 0; this.refilling = false; this.f2d = true
  }
  /** slot 52 0x445630 */
  typeId(): number { return this.f40 ? 203 : this.hole ? 201 : 2 }
  /** slot 51 0x445650: only the jackhammer digs rock */
  canDig(jack = 0) { return 1 <= jack && !this.hole && !this.f40 }
  /** slot 50 0x44ca20 */
  destroy() { this.f40 = true; this.f2d = false }
  /** slot 2 0x44d160: drawn while intact; a dug or blown-up rock does not come back */
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    if (!this.hole && !this.f40) this.drawTile(g, 'skin_rock')
    return true
  }
}

export class LadderTile extends LandTile {
  constructor() { super(); this.type = 3; this.f2a = true; this.f2c = false; this.f2d = false }
  /** 0x44d250 */
  getRect(): Rect { return { x: f(this.col * 32 + 3.2), y: f(32 * this.row - 2.0), w: f(25.6), h: 34 } }
  update(g: CanvasRenderingContext2D, dt: number) {
    super.update(g, dt)
    this.drawTile(g, 'skin_ladder')
    return true
  }
}

export class HiddenLadderTile extends LadderTile {
  constructor() { super(); this.type = 4; this.f2a = false }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.hole = false; this.f40 = false; this.occ = null; this.occ2 = null; this.stage = 0; this.refilling = false; this.revealed = false
  }
  /** 0x44d2d0: appears once every cat is home, from the bottom up. */
  update(g: CanvasRenderingContext2D, dt: number) {
    GameObject.prototype.update.call(this, g, dt)
    if (!this.game.rescued) { this.f2a = false; return true }
    const below = this.map!.col.cell(this.col, this.row + 1)
    if (below && below.typeId() === this.typeId() && !(below as LandTile).revealed) return true
    this.revealed = true
    this.drawTile(g, 'skin_escapeladder')
    this.f2a = true
    return true
  }
}

/* ---------------- map ---------------- */

export class GameMap {
  col = new Collision()
  objects: MapObject[] = []      // map+0x18 in creation order
  flowers: MapObject[] = []      // map+0x524
  picked = 0                     // map+0x530
  rescuedCount = 0               // map+0x540
  catSpawns: MapObject[] = []    // map+0x534 (0x448350)
  lava: import('./tiles2').LavaTile[] = []   // map+0x4c8
  constructor(readonly game: Game) {}
  cell(c: number, r: number) { return this.col.cell(c, r) }

  /** 0x447c50 Map::update: pass 1 objects without the late flag, pass 2 the late ones. */
  update(g: CanvasRenderingContext2D, dt: number) {
    // the lava passes: slot 64 (haze) of every bog tile, then slot 65 (bubbles), then slot 66 (the lava art)
    this.game.lavaTime = f(this.game.lavaTime + dt)
    for (const t of this.lava) t.lavaHaze(g)
    for (const t of this.lava) t.lavaBubbles(g, dt)
    for (const t of this.lava) t.lavaDraw(g)
    for (const o of this.objects) if (!o.f28) o.update(g, dt)
    // the second pass: the fake tiles (types 6 and 0x3b) draw their found art (slot 36), the late objects update
    for (const o of this.objects) {
      if (o.type === 6 || o.type === 0x3b) (o as unknown as { pass2(g: CanvasRenderingContext2D): void }).pass2(g)
      else if (o.f28) o.update(g, dt)
    }
  }
}
