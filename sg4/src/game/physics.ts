/* The level's movement systems: NEWT (NewtonSystem 0x44ca90; its chunk's init 0x461a70, update 0x461cf0) and AISY
   (AISystem 0x44ba90, update 0x426930). */
import { Chunk, System, type GameObject } from '../engine/objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { CollisionChunk, CollisionsSystem, PositionChunk } from '../engine/systems.ts'

/** NewtonSystemChunk: velocity, the frame's acceleration and move, friction */
export class NewtonChunk extends Chunk {
  pos!: PositionChunk // +0x20
  useGravity = true // +0x24 (the ctor 0x44d8f0 sets it)
  gravity = true // +0x25: gravity this update (useGravity again after it)
  gravityWas = true // +0x26
  vx = 0 // +0x28
  vy = 0 // +0x2c
  vx0 = 0 // +0x30
  vy0 = 0 // +0x34
  lastVx = 0 // +0x38: the velocity of the last update
  lastVy = 0 // +0x3c
  moveX = 0 // +0x40: moved by this update (not velocity)
  moveY = 0 // +0x44
  lastMoveX = 0 // +0x48
  lastMoveY = 0 // +0x4c
  ax = 0 // +0x50: this update's acceleration
  ay = 0 // +0x54
  friction = 9 // +0x58: this update's x friction (0: the y one)
  airFriction = 3 // +0x5c
  override init(l: SList) {
    this.friction = 9
    this.airFriction = 3
    for (let i = 1; i < l.length; i++) {
      const e = l[i]
      if (!Array.isArray(e) || typeof e[0] !== 'string') continue
      const c = new Cur(e)
      if (e[0] === 'useGravity') this.useGravity = c.num() !== 0
      else if (e[0] === 'velocity') {
        this.vx = this.vx0 = c.num()
        this.vy = this.vy0 = c.num()
      } else if (e[0] === 'friction') this.friction = c.num()
      else if (e[0] === 'airFriction') this.airFriction = c.num()
    }
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
}

export class NewtonSystem extends System {
  gx = 0 // +0x24
  gy = 480 // +0x28
  constructor() {
    super('NEWT', ['POSI'])
  }
  make() {
    return new NewtonChunk()
  }
  /** 0x461cf0 */
  override update(dt: number) {
    const f = Math.fround
    for (const n of this.chunks as NewtonChunk[]) {
      const c = n.obj.chunk<CollisionChunk>('COLI')
      if (n.friction === 0) n.friction = n.airFriction
      n.vx = f(n.vx + f(dt * n.ax))
      n.vy = f(n.vy + f(dt * n.ay))
      if (n.useGravity && n.gravity) {
        n.vx = f(f(dt * this.gx) + n.vx)
        n.vy = f(n.vy + f(dt * this.gy))
      }
      n.vx = f(n.vx - n.vx * Math.min(1, f(n.friction * dt)))
      n.vy = f(n.vy - n.vy * Math.min(1, f(n.airFriction * dt)))
      if (c) {
        if (c.bottomWas && n.vy > 0) n.vy = 0
        if (c.leftWas && n.moveX + n.vx < 0) {
          if (n.vx < 0) n.vx = 0
          n.moveX = 0
        }
        if (c.rightWas && n.moveX + n.vx > 0) {
          if (n.vx > 0) n.vx = 0
          n.moveX = 0
        }
      }
      const p = n.pos
      p.x = f(f(dt * n.vx) + p.x)
      p.y = f(p.y + f(dt * n.vy))
      p.x = f(p.x + f(dt * n.moveX))
      p.y = f(p.y + f(dt * n.moveY))
      n.lastMoveX = n.moveX
      n.lastMoveY = n.moveY
      n.moveX = n.moveY = 0
      n.ax = n.ay = 0
      n.friction = 0
      n.gravityWas = n.gravity
      n.gravity = n.useGravity
      n.lastVx = n.vx
      n.lastVy = n.vy
    }
  }
}

/** an AI chunk (AISY; its id names its kind: CAT, a follower, a mouse) */
export abstract class AIChunk extends Chunk {
  enabled = true // +0x20
  /** chunk vtable +0x10 */
  think(_dt: number) {}
  /** chunk vtable +0x14: an object removed (0x44bb20) */
  removed(_o: GameObject) {}
}

/** AISystem: each update, the map of what is in each of the 25 x 17 cells (the OR of the AI flags of the chunks the
    collision grid has there), then each enabled AI chunk thinks */
export class AISystem extends System {
  map = new Float64Array(425) // +0x28: (x * 17 + y)
  coli: CollisionsSystem | null = null // +0xd70
  makers = new Map<string, () => AIChunk>()
  constructor() {
    super('AISY', ['COLI'])
  }
  /** 0x44bb20: an object removed: each chunk told */
  override objectRemoved(o: GameObject) {
    for (const c of this.chunks) (c as AIChunk).removed(o)
  }
  /** 0x44da70: a chunk of the kind its id names */
  make(id: string): Chunk {
    const m = this.makers.get(id.trim())
    if (!m) throw new Error('AISY: no AI ' + JSON.stringify(id))
    return m()
  }
  /** 0x426930 */
  override update(dt: number) {
    if (!this.coli) this.coli = this.man.system<CollisionsSystem>('COLI')!
    for (let x = 0; x < 25; x++)
      for (let y = 0; y < 17; y++) {
        let v = 0
        for (const c of this.coli.cell(x, y)) v = c.ai | v
        this.map[x * 17 + y] = v
      }
    for (const c of this.chunks as AIChunk[]) if (c.enabled) c.think(dt)
  }
  /** 0x4263e0 */
  at(x: number, y: number) {
    return x >= 0 && x < 25 && y >= 0 && y < 17 ? this.map[x * 17 + y] : 0
  }
}
