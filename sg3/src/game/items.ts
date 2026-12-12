/* Items and the plants they act on, ported from prog.exe:
     PowerupSpawn  vtable 0x4cb68c  (tiles 22-26, 57, 69, 88-90)  places a Powerup and makes a new one when asked (slot 53)
     Powerup       vtable 0x4cec7c  the item lying on the map; Granny picks it up by walking within 16 px of it
     VineBase      vtable 0x4cb314  (tile 19) the plant: watered with the watering can it grows, then the Vines above it
     Vine          vtable 0x4cb3f4  (tile 27) a vine cell: a ladder once it has grown
     UsingObject   vtable 0x4c5e0c  the water stream flying from Granny to the plant
   Drawing happens inside update, as in the original. */
import { single, ftol, cellOf, rand } from './float.ts'
import { playTable } from '../audio.ts'
import { AnimSet } from './anim.ts'
import { FadingParticleEffect, ParticleEffect, vector, type Effect, type V3 } from './fx.ts'
import type { Rect } from './geom.ts'
import { MapObject, GameObject, type GameMap, type Rec } from './world.ts'
import { MovingObject } from './actors.ts'
import { AnimObject } from './objects.ts'
import type { Img } from '../archive.ts'
import { ActorKind, CharState, Item, TileType, TrapState } from './codes.ts'

/** item ids (Powerup +0xdd0 / Grandma +0xe14) -> the map-tip slot and name 0x470120 shows on pickup */
const ITEM_TIP: Record<number, [string, number]> = {
  [Item.Key]: ['key', 9],
  [Item.Umbrella]: ['umbrella', 10],
  [Item.WateringCan]: ['watercan', 11],
  [Item.Jackhammer]: ['jackhammer', 12],
  [Item.Pan]: ['pan', 13],
  [Item.Bomb]: ['bomb', 14],
  [Item.ShoppingBag]: ['shopping_bag', 15],
  [Item.Sneakers]: ['shoes', 16],
  [Item.Whistle]: ['whistle', 17],
  [Item.Atom]: ['atom', 18],
}

/** PowerupSpawn: slot 0 0x452480 reads <spawn> and the id (the tile type follows the id), slot 34 0x452450 places and spawns,
    slot 52 0x445440 typeId 0 (not an obstacle for anything), slot 53 0x452590 spawns a new Powerup into the object list */
export class PowerupSpawn extends MapObject {
  id = Item.None // +0x5c
  set = '' // the <spawn><animator> set
  time = 0 // <spawn time>
  init() {
    const t = this.game.data.types[this.tile]
    this.type = this.tile
    this.id = parseInt(t?.attrs?.['spawn/id'] ?? '0', 10)
    this.time = parseFloat(t?.attrs?.['spawn/time'] ?? '0')
    this.set = t?.extra?.['spawn/animator'] ?? ''
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.respawn()
  }
  typeId() {
    return TileType.None
  }
  /** slot 2 0x452580: nothing (not even MapObject's update) */
  update(_g: CanvasRenderingContext2D, _dt: number) {
    return true
  }
  respawn() {
    const p = new Powerup(this)
    p.game = this.game
    p.init()
    this.game.addObject(p)
  }
}

/** Powerup: 0x470b50 ctor, slot 0 0x46ffc0 init (its <animator>, <sfx>, id, time; the bomb, id 7, also its <font>), slot 2
    0x470120 update, slot 13 0x470b90 rect (a 32x32 box at its point). Lying on the map: Granny picks it up by walking within
    16 px of it. The bomb Granny puts down (/tiles/57/bomb) counts down instead and explodes. */
export class Powerup extends GameObject {
  anim!: AnimSet // +0xde8
  id = Item.None // +0xdd0
  time = 0 // +0xdd4
  timeTotal = 0 // +0xdf4
  exploded = false // +0xdf0
  pos: V3 = vector() // +0xdd8
  constructor(
    readonly spawner: PowerupSpawn,
    readonly node: 'spawn' | 'bomb' = 'spawn',
  ) {
    super()
  } // +0xde4
  init() {
    const t = this.game.data.types[this.spawner.tile]
    const setName = t?.extra?.[this.node + '/animator'] ?? ''
    const s = this.game.data.sets[setName]
    this.anim = new AnimSet(
      s.anims,
      s.art.map(k => this.game.img(k)),
      false,
      s.sound,
    )
    this.anim.play('idle')
    this.id = parseInt(t?.attrs?.[this.node + '/id'] ?? '0', 10)
    // the bomb is made before its spawn point is set: its position is set afterwards (0x416eb0)
    if (this.node === 'spawn') {
      const p = this.spawner.spawnPos()
      this.pos = vector(p.x, p.y, p.z)
    }
    this.time = single(parseFloat(t?.attrs?.[this.node + '/time'] ?? '0'))
    this.timeTotal = this.time
    this.exploded = false
  }
  getRect(): Rect {
    return { x: this.pos.x, y: this.pos.y, w: 32, h: 32 }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const gr = this.game.granny
    if (!gr) return false
    const dx = gr.x - this.pos.x,
      dy = gr.y - this.pos.y,
      dz = gr.z - this.pos.z
    const d = single(Math.sqrt(single(single(dz * dz + dx * dx) + dy * dy)))
    if (d < 16 && this.id !== Item.LitBomb) {
      const tip = ITEM_TIP[this.id]
      if (tip) this.game.showTipOnce('/tips/tips/' + tip[0])
      // the whistle (10) is blown at once instead of being carried (0x4704xx): her item goes back (0x418c10), she whistles
      if (this.id === Item.Whistle) {
        gr.dropItem(true)
        gr.whistle()
        return false
      } // 0x4703c5..0x4703e2: gone, not respawned
      if (gr.pickup(this.id, this.spawner, this.time)) return false
    }
    if (this.id === Item.LitBomb) {
      this.time = single(this.time - dt)
      if (this.time < -2) {
        this.spawner.respawn()
        return false
      }
      if (this.time < 0 && !this.exploded) this.explode()
      if (0 < this.time) {
        // the seconds left, 5 .. 1, 35 px over it. 0x47fc90 first works out an x from an uninitialised rect width
        // (local_40[2]), but every glyph's x is worked out again in its loop, as the plain draw 0x47fdc0 does: the
        // number is drawn exactly as plain text at its x.
        const n = String(ftol(single(this.time / this.timeTotal) * 5.0 + 1.0))
        // in its own <font> (tiles.txt: its spawn's)
        const font = this.game.data.types[this.spawner.tile]?.fonts?.[this.node + '/font']
        this.game.text.draw(n, ftol(this.pos.x), ftol(this.pos.y) - 35, 1, undefined, font)
      }
    }
    this.anim.advance(dt, true)
    this.anim.draw(g, ftol(this.pos.x), ftol(this.pos.y))
    return true
  }
  /** 0x47041d..0x470a25: "explode"; the smoke; every land tile in the 3x3 cells around is destroyed (slot 50; dirt and rock
      that were intact throw four 16x16 chunks each, cut by fx/blow_alpha, and every creature within 48 px is flagged to die,
      0x414360); 150 white or yellow sparks */
  explode() {
    const gm = this.game
    if (this.anim.sound) playTable(this.anim.sound, 'explode', rand)
    gm.bombSmoke(vector(this.pos.x, this.pos.y, this.pos.z))
    const cx = cellOf(ftol(this.pos.x)),
      cy = cellOf(ftol(this.pos.y - 16.0))
    for (let i = -1, ox = -32; ox < 33; i++, ox += 32) {
      for (let j = -1, oy = -32; oy < 33; j++, oy += 32) {
        const t = gm.map.cell(cx + i, cy + j) as import('./world.ts').LandTile | null
        if (!t) continue
        let img: string | null = null
        if (t.type === TileType.Grass && t.intact?.()) img = 'debris_dirt'
        else if (t.type === TileType.Rock && t.intact?.()) img = 'debris_rock'
        t.destroy?.()
        if (!img) continue
        for (let k = 0; k < 4; k++) {
          const sx = rand() / 32767 <= 0.5 ? 0x70 : 0x60
          const sy = rand() / 32767 <= 0.5 ? 0x70 : 0x60
          const py = single(oy + this.pos.y)
          const px = single(this.pos.x + ox)
          const vy = single(single((rand() / 32767) * 8.0) - 8.0)
          const vx = single(single((rand() / 32767) * 12.0) - 6.0)
          const spin = single(single((rand() / 32767) * 5.0) - 2.5)
          gm.blast(this.pos, 48)
          gm.addBackParticle(
            new ParticleEffect(
              gm.img(img),
              { x: sx, y: sy, w: 16, h: 16 },
              vector(px, py, 0),
              vector(vx, vy, 0),
              vector(0, single(0.2), 0),
              spin,
              1,
            ),
          )
        }
      }
    }
    for (let k = 0; k < 150; k++) {
      const sx = rand() / 32767 <= 0.5 ? 4 : 0
      const sy = rand() / 32767 <= 0.5 ? 4 : 0
      const vy = single(single((rand() / 32767) * 60.0) - 30.0)
      const vx = single(single((rand() / 32767) * 60.0) - 30.0)
      const img = (rand() & 1) === 0 ? 'fx_yellow' : 'fx_white'
      gm.addParticle(
        new FadingParticleEffect(
          gm.img(img),
          { x: sx, y: sy, w: 4, h: 4 },
          vector(this.pos.x, this.pos.y, this.pos.z),
          vector(vx, vy, 0),
          vector(0, 0, 0),
          5,
          0,
          single(0.9),
        ),
      )
    }
    this.exploded = true
  }
}

/** Throwable (vtable Throwable, ctor 0x46e9a0: not solid, collides, reports touches): what the shopping bag throws. slot 0
    0x46c540 reads /objects/throwable (its bitmap, one of <count> 32x32 pictures at random, gravity, velocityX/Y), slot 2
    0x46e430, slot 13 0x46c6b0 (x - 8, y - 4, 16 x 8), slot 14 0x46c690 (gone when it hits something solid), slot 28 0x46c5e0
    (an agent it hits is knocked out: slot 23 with Granny, "hard_hit", "bang", untouchable). */
export class Throwable extends MovingObject {
  done = false // +0xdd0
  pic = 0 // +0xdd4
  gravity = 0 // +0xddc
  img!: Img // +0xdd8
  constructor() {
    super()
    this.isSolid = false
    this.collidesWithSolids = true
    this.reportsTouches = true
  }
  init() {
    const d = this.game.data.throwable!
    this.done = false
    this.img = this.game.img('throwable')
    this.pic = rand() % d.count
    this.gravity = single(d.gravity)
    this.vx = single(d.vx)
    this.vy = single(d.vy)
  }
  getRect(): Rect {
    return { x: single(this.x - 8.0), y: single(this.y - 4.0), w: 16, h: 8 }
  }
  onContact(rec: Rec) {
    if (rec.other.isSolid) this.done = true
  }
  touchedByAgent(a: GameObject) {
    const ag = a as unknown as {
      state: number
      whacked(by: GameObject): void
      reportsTouches: boolean
      right?: AnimSet | null
      left?: AnimSet | null
      bang(): void
    }
    if (ag.state === CharState.Die || ag.state === CharState.Dead) return
    const gr = this.game.granny
    if (gr) ag.whacked(gr)
    const snd = ag.left?.sound ?? ag.right?.sound
    if (snd) playTable(snd, 'hard_hit', rand)
    ag.bang()
    ag.reportsTouches = false
    this.done = true
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.mgoUpdate(dt)
    this.ay = single(this.gravity + this.ay) // (never reset: it keeps growing)
    this.dampY = 0
    this.dampX = single(0.05)
    this.integrate(dt)
    if (this.x < 0 || 640 < this.x || 480 < this.y) this.done = true
    const R = this.getRect()
    const n = (this.img.w & 0xffff) >> 5
    const sx = (this.pic % n) << 5,
      sy = Math.trunc(this.pic / n) << 5
    g.drawImage(this.img.el, sx, sy, 32, 32, ftol(R.x - 16.0), ftol(R.y - 16.0), 32, 32)
    return !this.done
  }
}

/** VineBase (tile 19): 0x444e00 ctor (type 0x13, reports touches), slot 0 0x450fb0, slot 2 0x456670, slot 13 0x444e40,
    slot 29 0x451150, slot 34 0x450f80, slot 39 0x444e30 (grown) */
export class VineBase extends AnimObject {
  stalkAnim!: AnimSet // +0x5c the growing stalk
  water!: AnimSet // +0x64 the watering can's animation, flown by the stream
  grown = false // +0x60
  growing = false // +0x61
  watered = false // +0x62 (the stream is on its way or the plant has grown)
  pointT = 0 // +0x68
  constructor() {
    super()
    this.type = TileType.VineBase
    this.reportsTouches = true
  }
  init() {
    const t = this.game.data.types[19]
    this.build(t?.set ?? '')
    const s = this.game.data.sets[t?.set ?? '']
    this.stalkAnim = new AnimSet(
      s.anims,
      s.art.map(k => this.game.img(k)),
      false,
      s.sound,
    )
    const w = this.game.data.sets[t?.extra?.wateranim ?? '']
    this.water = new AnimSet(
      w.anims,
      w.art.map(k => this.game.img(k)),
      false,
    )
    // idle, started at a random point of its length
    this.anim.play('idle')
    this.anim.advance(single((rand() / 32767) * this.anim.length()), true)
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.grown = false
    this.watered = false
    this.isLadder = false
  }
  getRect(): Rect {
    return { x: single(this.col * 32 + 8), y: single(32 * this.row - 2), w: 16, h: 34 }
  }
  isGrown() {
    return this.grown
  }
  /** slot 29: watered by Granny holding the watering can (id 3); otherwise a "point" arrow every 50 ticks shows where to water */
  touchedByGranny(o: GameObject) {
    const gr = o as import('./actors.ts').Grandma
    if (!this.watered) {
      if (gr.item === Item.WateringCan) {
        if (!this.grown) {
          const spawner = gr.itemSpawner
          gr.dropItem(false)
          this.watered = true
          const from = vector(gr.x, single(gr.y - 16), 0)
          const to = vector(single(this.col * 32 + 16), single(this.row * 32 + 16), 0)
          this.game.addParticle(
            new UsingObject(this.game, this.water, this, spawner, from, to, single(20), this.game.img('fx_blue')),
          )
        }
      } else if (this.pointT < 0) {
        this.pointT = single(50)
        this.game.animEffect(
          'point',
          vector(single(this.col * 32 + 16), single(this.row * 32 + 16)),
          vector(),
          vector(0, -0.02, 0),
        )
      }
    }
    this.game.showTipOnce('/tips/tips/vine')
  }
  /** 0x455530: the first call starts the top of the plant; each later call (the stalk's animation ended) grows the Vine above */
  grow() {
    if (!this.grown) {
      this.grown = true
      this.isLadder = true
      this.stalkAnim.play('grow_top')
      this.growing = true
      this.watered = true
      this.game.trigger('/tips/tutorial/3_3') // 0x4236c0
      this.game.sfxFrom(this.anim.sound, 'activate') // FUN_004038b0: a sound only
      return
    }
    const up = this.map!.col.cell(this.col, this.row - 1)
    if (up && up.typeId() === TileType.Vine) {
      this.growing = (up as Vine).grow()
      if (this.growing) this.stalkAnim.play('grow_mid')
    }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    if (this.grown) {
      if (this.growing) {
        this.growing = this.stalkAnim.advance(dt, false)
        if (!this.growing) this.grow()
      }
      this.stalkAnim.draw(g, this.col * 32 + 16, (this.row + 1) * 32)
    }
    this.pointT = single(this.pointT - dt)
    this.anim.advance(dt, true)
    this.drawAnim(g)
    return true
  }
}

/** Vine (tile 27): 0x444fc0 ctor (type 0x1b), slot 0 0x4513b0, slot 2 0x4514f0, slot 13 0x444ff0, slot 34 0x451380 */
export class Vine extends AnimObject {
  grown = false // +0x5c
  growing = false // +0x5d
  constructor() {
    super()
    this.type = TileType.Vine
  }
  init() {
    this.build(this.game.data.types[27]?.set ?? '')
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.grown = false
    this.isLadder = false
  }
  getRect(): Rect {
    return { x: single(this.col * 32 + 8), y: single(32 * this.row - 2), w: 16, h: 34 }
  }
  isGrown() {
    return this.grown
  }
  /** 0x451440: grow this cell (true while it is growing), or pass it on to the Vine above once this one has grown */
  grow(): boolean {
    if (!this.grown) {
      this.grown = true
      this.isLadder = true
      this.anim.play('grow_top')
      this.growing = true
    } else if (0 < this.row) {
      const up = this.map!.col.cell(this.col, this.row - 1)
      if (up && up.typeId() === TileType.Vine) {
        this.growing = (up as Vine).grow()
        if (!this.growing) return false
        this.anim.play('grow_mid')
        return this.growing
      }
    }
    return this.growing
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    if (this.grown) {
      if (this.growing) this.growing = this.anim.advance(dt, false)
      this.drawAnim(g)
    }
    return true
  }
}

/** UsingObject: 0x411ca0 ctor, 0x411cd0 init(anim, target, spawner, from, to, timer, particle image), 0x411eb0 update.
    It circles in towards the target (1 px/tick closer, swinging sideways 3 px/tick), trailing water drops; within 1 px it
    bursts into 100 drops and acts on the target. */
export class UsingObject implements Effect {
  p: V3
  to: V3
  lifeT: number // +0x24 (counted down, never read)
  dropT = 0 // +0x28
  constructor(
    readonly game: import('./game.ts').Game,
    readonly anim: AnimSet,
    readonly target: MapObject,
    readonly spawner: PowerupSpawn | null,
    from: V3,
    to: V3,
    timer: number,
    readonly img: Img,
  ) {
    anim.play('idle')
    this.p = vector(from.x, from.y, from.z)
    this.to = vector(to.x, to.y, to.z)
    this.lifeT = timer
  }
  /** 0x411d50: one drop near the stream's centre */
  drop(vel: V3) {
    const sx = rand() / 32767 <= 0.5 ? 4 : 0
    const sy = rand() / 32767 <= 0.5 ? 4 : 0
    const px = single(single(this.p.x - 8.0) + single((rand() / 32767) * 8.0))
    const py = single(single(8.0 + single(this.p.y - 4.0)) + single((rand() / 32767) * 8.0))
    this.game.addParticle(
      new FadingParticleEffect(
        this.img,
        { x: sx, y: sy, w: 4, h: 4 },
        vector(px, py, 0),
        vector(vel.x, vel.y, vel.z),
        vector(0, 0.01, 0),
        10,
        0,
        1,
      ),
    )
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    const p = this.p,
      t = this.to
    this.lifeT = single(this.lifeT - dt)
    p.x = single(p.x - t.x)
    p.y = single(p.y - t.y)
    p.z = single(p.z - t.z)
    // the sideways direction (y, -x, 0), normalised
    let sx = p.y,
      sy = single(-p.x),
      sz = 0
    let l = single(Math.sqrt(sx * sx + sy * sy + sz * sz))
    if (l !== 0) {
      sx = single(sx / l)
      sy = single(sy / l)
      sz = single(sz / l)
    }
    const lenSq = single(single(p.y * p.y + p.x * p.x) + p.z * p.z)
    const k = single(dt * 3.0)
    p.x = single(k * sx + p.x)
    p.y = single(sy * k + p.y)
    p.z = single(k * sz + p.z)
    l = single(Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z))
    if (l !== 0) {
      p.x = single(p.x / l)
      p.y = single(p.y / l)
      p.z = single(p.z / l)
    }
    const r = single(single(Math.sqrt(lenSq)) - dt)
    p.x = single(r * p.x)
    p.y = single(p.y * r)
    p.z = single(r * p.z)
    p.x = single(p.x + t.x)
    p.y = single(t.y + p.y)
    p.z = single(t.z + p.z)
    this.anim.advance(single(dt + dt), true)
    this.anim.draw(g, ftol(p.x), ftol(p.y) + 16)
    this.dropT = single(this.dropT - dt)
    if (this.dropT < 0) {
      const roll = rand()
      this.dropT = single(roll / 32767 + roll / 32767)
      this.drop(vector(0, -0.1, 0))
    }
    const dx = t.x - p.x,
      dy = t.y - p.y,
      dz = t.z - p.z
    const d = single(Math.sqrt(single(single(dy * dy + dx * dx) + dz * dz)))
    if (!(d < 1)) return true
    for (let i = 0; i < 100; i++) {
      let a = single(rand() / 32767 - 0.5),
        b = single(rand() / 32767 - 0.5),
        c = 0
      const n = single(Math.sqrt(a * a + b * b + c * c))
      if (n !== 0) {
        a = single(a / n)
        b = single(b / n)
        c = 0
      } // c / n: c is 0 and n > 0
      const m = single(rand() / 32767)
      this.drop(vector(single(m * a), single(b * m), single(m * c)))
    }
    const tt = this.target.typeId()
    const col = this.game.map.col
    // more plants (or killer tomatoes, 0x14 with +0x64 unset) still to water: the watering can comes back to its spawn point
    const more = (want: (o: MapObject) => boolean) => {
      for (let cc = 0; cc < 20; cc++)
        for (let rr = 0; rr < 14; rr++) {
          const o = col.cell(cc, rr)
          if (o && want(o)) return true
        }
      return false
    }
    if (tt === TileType.VineBase) {
      ;(this.target as VineBase).grow()
      if (
        more(
          o =>
            (o.typeId() === TileType.VineBase && !(o as VineBase).grown) ||
            (o.typeId() === TileType.AgentTrap && !(o as unknown as AgentTrap).grown),
        )
      )
        this.spawner?.respawn()
    }
    if (tt === TileType.AgentTrap) {
      // the killer tomato watered: it grows (0x451a00); the same check for more plants
      ;(this.target as unknown as AgentTrap).grow()
      if (
        more(
          o =>
            (o.typeId() === TileType.VineBase && !(o as VineBase).grown) ||
            (o.typeId() === TileType.AgentTrap && !(o as unknown as AgentTrap).grown),
        )
      )
        this.spawner?.respawn()
    }
    if (tt === TileType.LockedDoor) {
      // the key in the lock: the door opens; more locked doors still to open bring the key back to its spawn point
      ;(this.target as unknown as { unlock(): void }).unlock()
      if (more(o => o.typeId() === TileType.LockedDoor && (o as unknown as { isLocked(): boolean }).isLocked()))
        this.spawner?.respawn()
    }
    return false
  }
}

/** AgentTrap, the killer tomato (20; ctor: type 0x14): slot 0 0x451630 (<animator>, <sfx>, <wateranim>; reports touches), slot 2
    0x451720, slot 13 0x445160 (y + 4, h - 4), slot 28 0x455660, slot 29 0x451b60, slot 34 0x4515e0. Watered with the watering
    can (Granny within 48 px) it grows; grown, it eats the first agent that touches it ("eat_<name>": robot, monkey, poodle,
    bulldog, anything else a gnome; not the dog) and keeps it ("caught_idle_<name>"). Until watered it points at itself every
    50 ticks while Granny touches it without the can. */
export class AgentTrap extends AnimObject {
  water!: AnimSet // +0x5c
  st = TrapState.Seed // +0x60
  grown = false // +0x64
  watered = false // +0x65
  pointT = 0 // +0x68
  constructor() {
    super()
    this.type = TileType.AgentTrap
  }
  init() {
    const t = this.game.data.types[this.tile]
    this.build(t?.set ?? '')
    const w = this.game.data.sets[t?.extra?.wateranim ?? '']
    this.water = new AnimSet(
      w.anims,
      w.art.map(k => this.game.img(k)),
      false,
    )
    this.reportsTouches = true
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.st = TrapState.Seed
    this.grown = false
    this.anim.play('seed')
    this.pointT = 0
    this.watered = false
  }
  getRect(): Rect {
    const R = super.getRect()
    return { x: R.x, y: single(R.y + 4.0), w: R.w, h: single(R.h - 4.0) }
  }
  /** 0x451a00 */
  grow() {
    this.grown = true
    this.st = TrapState.Growing
    this.anim.play('grow')
  }
  /** 0x451a30 */
  eat(name: string) {
    if (this.st !== TrapState.Open) return
    if (name === 'robot') this.st = TrapState.EatingRobot
    else if (name === 'monkey') this.st = TrapState.EatingMonkey
    else if (name === 'poodle') this.st = TrapState.EatingPoodle
    else if (name === 'bulldog') this.st = TrapState.EatingBulldog
    else {
      this.st = TrapState.EatingGnome
      name = 'gnome'
    }
    this.anim.play('eat_' + name)
  }
  touchedByAgent(a: GameObject) {
    if (this.st !== TrapState.Open) return
    const ag = a as unknown as { kind(): ActorKind; def: { name?: string }; eaten: boolean; follower: GameObject | null }
    const k = ag.kind()
    if (k === ActorKind.Dog || k === ActorKind.WeinerDog) return
    this.eat(ag.def.name ?? '')
    ag.eaten = true // slot 45 0x4025b0
    const fl = ag.follower as unknown as { follow?: (t: null, force: boolean) => boolean } | null
    if (fl?.follow) fl.follow(null, false)
    ag.follower = null
  }
  touchedByGranny(o: GameObject) {
    const gr = o as import('./actors.ts').Grandma
    if (this.grown || this.watered) return
    if (gr.item === Item.WateringCan) {
      const ax = gr.x,
        ay = single(gr.y - 16.0),
        az = gr.z
      const bx = single(this.col * 32.0 + 16.0),
        by = single(this.row * 32.0)
      const d = Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by) + az * az)
      if (d < 48) {
        const spawner = gr.itemSpawner
        gr.dropItem(false)
        this.watered = true
        const from = vector(gr.x, single(gr.y - 16.0), 0)
        const to = vector(single(this.col * 32.0 + 16.0), single(this.row * 32.0 + 16.0), 0)
        this.game.addParticle(
          new UsingObject(this.game, this.water, this, spawner, from, to, single(20), this.game.img('fx_blue')),
        )
      }
    } else if (this.pointT < 0) {
      this.pointT = single(50)
      this.game.animEffect(
        'point',
        vector(single(this.col * 32.0 + 16.0), single(this.row * 32.0 + 16.0)),
        vector(),
        vector(0, single(-0.02), 0),
      )
    }
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.pointT = single(this.pointT - dt)
    switch (this.st) {
      case TrapState.Seed:
      case TrapState.Open:
      case TrapState.Full:
        this.anim.advance(dt, true)
        break
      case TrapState.Growing:
        if (!this.anim.advance(dt, false)) {
          this.st = TrapState.Open
          this.anim.play('idle')
          this.game.showTipOnce('/tips/tips/agent_trap')
        }
        break
      default:
        if (!this.anim.advance(dt, false)) {
          const n: Record<number, string> = {
            [TrapState.EatingGorilla]: 'gorilla',
            [TrapState.EatingTikiman]: 'tikiman',
            [TrapState.EatingRobocat]: 'robocat',
            [TrapState.EatingGnome]: 'gnome',
            [TrapState.EatingRobot]: 'robot',
            [TrapState.EatingMonkey]: 'monkey',
            [TrapState.EatingPoodle]: 'poodle',
            [TrapState.EatingBulldog]: 'bulldog',
          }
          const nm = n[this.st]
          if (nm) {
            this.st = TrapState.Full
            this.anim.play('caught_idle_' + nm)
          }
        }
    }
    this.drawAnim(g)
    return true
  }
}
