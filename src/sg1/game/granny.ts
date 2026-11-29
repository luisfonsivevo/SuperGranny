/* Grandma (vtable 0x43547c, ctor 0x40a1d0, init 0x40a370, update 0x40ae40, her key listener 0x40a9c0 at +0x2c).
   Her states (+0x38):
     0 warping in     5 (unused here)   10 umbrella open      15 caught ("die")
     1 idle           6 falling         11 umbrella opening   16 dead ("dead")
     2 walking        7 landing         12 swinging the purse 17 item_disappear
     3 on the bars    8 digging         13 on a ladder        18 gone through the exit
     4 bars walking   9 jackhammering   14 off a ladder's side 19 sinking in the bog
                                                              20 a dig that cannot be made
   Her items (+0x3c): 1 key, 2 umbrella, 3 watering can, 4 jackhammer, 5 purse. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { Animator } from './anim.ts'
import { ftol, cellOf, randUnit, single } from './float.ts'
import type { GameMap, MapObject } from './map.ts'
import { Sparkle, Thrown, type ItemSpawn, type Target, type ThrowGame } from './effects.ts'
import type { Effect } from './map.ts'
import type { Grass, Rock } from './tiles.ts'
import type { Font } from '../ui.ts'
import { pic } from './skin.ts'
import type { Text } from '../menu.ts'

export const KEY_L = 1,
  KEY_R = 2,
  KEY_U = 4,
  KEY_D = 8,
  KEY_DIG = 0x10

/** what Granny needs of the game */
export type GrannyGame = ThrowGame & {
  map: GameMap
  fx: { white: Img; blue: Img; yellow: Img } // Game +0xc, +0x10, +0x14
  /** Game+0x34: she cannot move (a tip is up) */
  cantMove: boolean
  /** 0x408540: she may dig */
  canDig(): boolean
  addEffect(e: Effect): void
  /** 0x409790: an fx animation, behind the actors (back) or in front */
  animEffect(back: boolean, name: string, p: [number, number, number], v: [number, number, number], a: [number, number, number]): void
  /** 0x40f340: she died: the lives go down and a page says how */
  died(msg1: string, msg2: string, msg3: string): void
  /** 0x410c10: an item picked up (the tutorial's tips); 0x410cc0: her item ran out */
  pickedUp(item: number): void
  itemTimedOut(): void
  /** draws text on the screen in a font (FUN_00428db0) */
  text(font: Font, s: string, x: number, y: number): void
  textWidth(font: Font, s: string): number
}

const dist = (vx: number, vy: number, vz: number) => Math.sqrt(vz * vz + vy * vy + vx * vx)

export class Granny {
  x = 0 // +4
  y = 0
  z = 0
  vx = 0 // +0x10
  vy = 0
  vz = 0
  ax = 0 // +0x1c
  ay = 0
  az = 0
  right = true // +0x28: facing right
  onGround = false // +0x29
  left!: Animator // +0x30
  rightAnim!: Animator // +0x34
  state = 0 // +0x38
  item = 0 // +0x3c
  spawn!: MapObject // +0x40
  private arrow!: Img // +0x44
  private arrowT = 90 // +0x48
  private font!: Font // +0x4c
  private skip: MapObject | null = null // +0x54: the cell she last stood in, not touched again until she leaves it
  private digTile: Grass | null = null // +0x58
  private itemSpawn: ItemSpawn | null = null // +0x5c
  keyAnim!: Animator // +0x60
  private itemTime = 0 // +0x68
  private jackT = 0 // +0x6c
  private sparkT = 0 // +0x70
  private msg = ['', '', ''] // +0x74, +0x7c, +0x84
  anim = '' // +0x90: the name last played
  private digReady = true // +0x98
  private digPhase = 0 // +0x9c (set, never read)
  private digCount = 0 // +0xa0
  keys = 0 // +0xa4
  constructor(private game: GrannyGame) {}

  /** 0x40a370 */
  static async make(game: GrannyGame, n: XNode, spawn: MapObject) {
    const g = new Granny(game)
    const an = child(n, 'animator')!,
      sfx = child(n, 'sfx')
    g.left = await Animator.make(child(an, 'art_left')!, child(an, 'animations')!, sfx, true)
    g.rightAnim = await Animator.make(child(an, 'art_right')!, child(an, 'animations')!, null, false)
    const ka = child(n, 'keyanim')!
    g.keyAnim = await Animator.make(child(ka, 'art')!, child(ka, 'animations')!, null, false)
    g.right = true
    g.state = 0
    g.item = 0
    g.setAnim('warpin', 1)
    ;[g.x, g.y, g.z] = spawn.spawnPoint()
    g.arrow = (await pic(child(n, 'arrow')))!
    g.arrowT = 90
    g.keys = 0
    g.spawn = spawn
    g.onGround = g.ground(0, true)
    g.digTile = null
    g.itemTime = 0
    g.digReady = true
    return g
  }
  setFont(f: Font) {
    this.font = f
  }

  /** the side's animator that shows */
  private get cur() {
    return this.right ? this.rightAnim : this.left
  }
  /** 0x40a6e0: plays an animation on both sides; idle and walk take her item's variant (key_, umbrella_, ...) */
  setAnim(name: string, mode: 0 | 1 | 2) {
    const pre = ['', 'key_', 'umbrella_', 'watercan_', 'jackhammer_', 'purse_'][this.item] ?? ''
    if (this.item && (name === 'idle' || name === 'walk')) name = pre + name
    this.left.play(name, mode)
    this.rightAnim.play(name, mode)
    this.anim = name
  }
  /** 0x40a9c0: her key listener (not in the attract mode) */
  key(code: string, down: boolean) {
    const bit = (b: number, on: boolean) => (this.keys = on ? this.keys | b : this.keys & ~b)
    switch (code) {
      case 'Enter':
      case 'Space':
        bit(KEY_DIG, down && this.game.canDig())
        return
      case 'ArrowLeft':
        bit(KEY_L, down && !this.game.cantMove)
        return
      case 'ArrowUp':
        bit(KEY_U, down && !this.game.cantMove)
        return
      case 'ArrowRight':
        bit(KEY_R, down && !this.game.cantMove)
        return
      case 'ArrowDown':
        bit(KEY_D, down && !this.game.cantMove)
        return
    }
  }

  /* ---- cells around her (0x41c240 .. 0x41c720) ---- */
  private get map() {
    return this.game.map
  }
  private row(dy: number) {
    return cellOf(ftol(this.y) + dy)
  }
  /** 0x41c6a0: the cell she is in */
  private here() {
    return this.map.cell(cellOf(ftol(this.x)), cellOf(ftol(this.y) - 16))
  }
  /** 0x41c720: the cell below */
  private below() {
    return this.map.cell(cellOf(ftol(this.x)), cellOf(ftol(this.y) - 16) + 1)
  }
  /** 0x41c650 / 0x41c600: the cell `off` to her left / right */
  private leftOf(off: number) {
    return this.map.cell(cellOf(ftol(this.x - off)), cellOf(ftol(this.y) - 16))
  }
  private rightOf(off: number) {
    return this.map.cell(cellOf(ftol(off + this.x)), cellOf(ftol(this.y) - 16))
  }
  /** 0x41c5b0 / 0x41c560: below to the left / right */
  private belowLeft() {
    return this.map.cell(cellOf(ftol(this.x)) - 1, cellOf(ftol(this.y) - 16) + 1)
  }
  private belowRight() {
    return this.map.cell(cellOf(ftol(this.x)) + 1, cellOf(ftol(this.y) - 16) + 1)
  }
  /** 0x41c3f0: the cell below is a ladder */
  private ladderBelow() {
    return !!this.below()?.ladder()
  }
  /** 0x41c450: x kept within `m` of the middle of her column */
  private centre(m: number) {
    const mid = single(cellOf(ftol(this.x)) * 32 + 16)
    if (single(m + mid) < this.x) this.x = single(m + mid)
    if (this.x < single(mid - m)) this.x = single(mid - m)
  }
  /** 0x41c390: lava where she will be this frame */
  private lavaAhead(dt: number) {
    const c = this.map.cell(ftol(this.x * 0.03125), cellOf(ftol(dt * this.vy + this.y)))
    return !!c && c.typeId() === 7
  }
  /** 0x41c240: ground under her feet (x - 10 and x + 10), a ladder counting with `ladders`: while moving down, only once
      she reaches it this frame */
  ground(dt: number, ladders: boolean) {
    const r = cellOf(ftol(this.y - 16)) + 1
    const a = this.map.cell(cellOf(ftol(this.x - 10)), r)
    const b = this.map.cell(cellOf(ftol(this.x + 10)), r)
    if (!a && !b) return false
    if (this.vy !== 0) {
      const gap = single(single(r * 32 - this.y) - single(dt * this.vy))
      if (0 < gap) return false
    }
    if (a && (a.solid() || (ladders && a.ladder()))) return true
    if (b && (b.solid() || (ladders && b.ladder()))) return true
    return false
  }

  /** the damping the game applies to her velocity each frame: dt * -0.3 of it, at most all of it */
  private damp(dt: number) {
    let f = single(dt * single(-0.3))
    if (f < -1) f = -1
    this.vx = single(f * this.vx + this.vx)
    this.vy = single(f * this.vy + this.vy)
    this.vz = single(f * this.vz + this.vz)
  }
  private accelerate(dt: number) {
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
  }

  /** 0x40ab10: picks up an item (from `spawn`, for `time` ticks), dropping the one she has */
  pickUp(item: number, spawn: ItemSpawn | null, time: number) {
    if (this.item !== 0) this.drop(true)
    this.item = item
    this.itemSpawn = spawn
    this.itemTime = time
    this.game.pickedUp(item)
    const name = ['', 'pickup_key', 'pickup_umbrella', 'pickup_watercan', 'pickup_jackhammer', 'pickup_purse'][item]
    if (name) this.left.sfx(name)
    if (this.state === 1) {
      this.setAnim('item_disappear', 1)
      this.state = 0x11
    } else if (this.state === 2) this.setAnim('walk', 1)
  }
  /** 0x40ace0: drops her item; with `back`, its spawn makes it again */
  drop(back: boolean) {
    if (this.item === 0) return
    this.item = 0
    if (back) this.itemSpawn?.respawn()
    if (this.state === 1) this.setAnim('idle', 1)
    else if (this.state === 2) this.setAnim('walk', 1)
  }
  /** 0x40ad60: caught by `by` (an agent or dog): she turns to it and dies, the page to say `msgs` */
  caught(by: { x: number }, m1: string, m2: string, m3: string) {
    if (this.state === 0xf || this.state === 0x10 || this.state === 0x13 || this.state === 0x12) return
    this.right = this.x < by.x
    this.state = 0xf
    this.setAnim('die', 1)
    this.msg = [m1, m2, m3]
  }
  /** she can be caught: not dying, dead, sinking or gone */
  get alive() {
    return this.state !== 0xf && this.state !== 0x10 && this.state !== 0x13 && this.state !== 0x12
  }
  /** through the exit (state 18: nothing more happens to her) */
  leave() {
    this.state = 0x12
  }
  /** she has an item and where it came from */
  get itemFrom() {
    return this.itemSpawn
  }

  /** 0x40ae40: false once she is gone (dead, the page shown) */
  update(g: CanvasRenderingContext2D, dt: number, texts: Text[]): boolean {
    this.ax = this.ay = this.az = 0
    if (this.state === 0x12) return true
    // the cell she is in: touched when she comes into it; a solid one lifts her a pixel and she is updated again
    let cell = this.here()
    if (cell === this.skip) cell = null
    else {
      this.skip = null
      if (cell) {
        cell.touched()
        if (cell.solid()) {
          this.y = single(this.y - 1)
          return this.update(g, dt, texts)
        }
      }
    }
    // the bog
    if (this.state !== 0x13 && (!cell || cell.typeId() !== 5) && this.lavaAhead(dt)) {
      this.state = 0x13
      this.vy = 0
      this.y = single((cellOf(ftol(this.y - 16)) + 1) * 32)
      this.setAnim('bog_die', 1)
    }
    const k = this.keys
    let st = this.state
    if (st === 1 || st === 2 || st === 3 || st === 4 || st === 5 || st === 8 || st === 10) {
      const off = st === 10 || st === 4 ? 20 : 12
      if (k & KEY_L && !(k & KEY_R)) {
        this.right = false
        const c = this.leftOf(off)
        if (!c || !c.solid()) this.ax = single(this.ax - 1.5)
      }
      if (k & KEY_R && !(k & KEY_L)) {
        this.right = true
        const c = this.rightOf(off)
        if (!c || !c.solid()) this.ax = single(this.ax + 1.5)
      }
      if (this.state === 3 || this.state === 4) {
        // on the bars: down drops her off, onto a ladder below if there is one
        const b = this.below()
        if (k & KEY_D && (!b || !b.solid())) {
          // centred on her column to fall through; onto a ladder, where she was
          let keepX = this.x
          this.vx = 0
          this.x = single(cellOf(ftol(this.x)) * 32 + 16)
          if (!this.ladderBelow()) {
            keepX = this.x
            this.state = 6
            this.setAnim('fall', 1)
            this.skip = cell
          } else this.state = 0xd
          this.x = keepX
        }
      } else {
        if (k & KEY_D && !(k & KEY_U) && this.ladderBelow()) {
          this.state = 0xd
          this.centre(4)
          this.keys = KEY_D
        }
        if (k & KEY_U && !(k & KEY_D) && cell && cell.ladder()) {
          this.state = 0xd
          this.centre(4)
          this.keys = KEY_U
        }
      }
    }
    // a hole she was digging fills back in once she moves a key
    if (this.digTile && this.keys !== 0) {
      this.digTile.fill()
      this.digTile = null
    }
    // her item sparkles as she moves
    this.sparkT = single(this.sparkT - dt)
    if (this.item !== 0 && this.sparkT < 0 && 1 < dist(this.vx, this.vy, this.vz)) {
      const fx = this.game.fx
      let im: Img | null = null
      switch (this.item) {
        case 1:
          im = fx.yellow
          break
        case 2:
        case 4:
          im = fx.white
          break
        case 3:
          im = fx.blue
          break
        case 5:
          im = randUnit() <= 0.5 ? fx.blue : fx.yellow
          break
      }
      if (im) {
        if (0.8 < randUnit()) im = fx.white
        const sx = randUnit() <= 0.5 ? 4 : 0
        const sy = randUnit() <= 0.5 ? 4 : 0
        const ry = single(randUnit() * 16)
        const y = single(this.y - 24)
        const x = single(this.x - 8 + single(randUnit() * 16))
        const s = new Sparkle(im, [sx, sy, 4, 4], [x, single(y + ry), 0], [single(this.vx * 0.25), -1, 0], [0, single(0.1), 0], 10)
        this.game.addSparkle(s)
      }
      const r = randUnit()
      this.sparkT = single(r + r)
    }
    // on a ladder
    if (this.state === 0xd) {
      if (this.keys & KEY_D && !(this.keys & KEY_U)) {
        this.ay = single(this.ay + 1.5)
        if (this.anim !== 'down_ladder') this.setAnim('down_ladder', 1)
      }
      if (this.keys & KEY_U && !(this.keys & KEY_D)) {
        this.ay = single(this.ay - 1)
        if (this.anim !== 'up_ladder') this.setAnim('up_ladder', 1)
      }
      // off the side, left or right, when nothing solid is beside her there
      const side = (toRight: boolean) => {
        const c = cellOf(ftol(this.x)) + (toRight ? 1 : -1)
        let a = this.map.cell(c, cellOf(ftol(this.y - 20)))
        let b = this.map.cell(c, cellOf(ftol(this.y)))
        if (a && !a.solid()) a = null
        if (b && !b.solid()) b = null
        if (a !== b) return
        this.right = toRight
        if (a && a.solid()) return
        this.y = single(this.y - 32)
        this.onGround = this.ground(dt, true)
        this.y = single(this.y + 32)
        if (!this.onGround) {
          this.state = 0xe
          this.setAnim('ladder_side', 1)
        } else {
          this.setAnim('walk', 1)
          this.state = 2
        }
      }
      if (this.keys & KEY_L && !(this.keys & KEY_R) && 32 < this.x) side(false)
      if (this.keys & KEY_R && !(this.keys & KEY_L) && this.x < 608) side(true)
    }
    // caught or dead: she slows to a stop
    if (this.state === 0xf || this.state === 0x10) {
      let f = single(dt * single(-0.3))
      this.ax = this.ay = this.az = 0
      if (f < -1) f = -1
      this.vx = single(f * this.vx + this.vx)
      this.vy = single(f * this.vy + this.vy)
      this.vz = single(f * this.vz + this.vz)
    }
    st = this.state
    if (st === 0xe) {
      this.vx = this.vy = this.vz = 0
      this.ax = this.ay = this.az = 0
      this.x = single(cellOf(ftol(this.x)) * 32 + 16)
    } else if (st === 0xd) {
      this.ax = single(single(cellOf(ftol(this.x)) * 32 + 16 - this.x) * single(0.05))
      this.accelerate(dt)
      this.damp(dt)
      if (this.vy <= 0) {
        if (this.vy < 0) {
          // climbing: off the top once no ladder is under her middle
          this.y = single(single(this.vy + this.y) + 15)
          const c = this.here()
          if (!c || !c.ladder()) {
            this.setAnim('idle', 1)
            this.state = 1
            this.onGround = true
            const b = this.below()
            if (b) {
              this.vy = 0
              this.y = single(b.row << 5)
            }
          } else this.y = single(this.y - single(this.vy + 15))
        }
      } else {
        if (this.ground(dt, false)) {
          this.state = 1
          this.setAnim('idle', 1)
          this.vy = 0
          this.y = single((cellOf(ftol(this.y)) + 1) * 32)
        }
        const c = this.here(),
          b = this.below()
        if ((!c || !c.ladder()) && (!b || !b.ladder())) {
          this.state = 6
          this.setAnim('fall', 1)
        }
      }
    } else {
      if (st === 9) this.ax = single(single(cellOf(ftol(this.x)) * 32 + 16 - this.x) * single(0.05))
      if (!cell || cell.typeId() !== 5 || cell === this.skip) {
        if (!this.onGround) {
          this.onGround = this.ground(dt, true)
          if (this.onGround) {
            this.setAnim('land', 1)
            this.state = 7
            this.vy = 0
          }
        } else {
          this.onGround = this.ground(dt, true)
          if (!this.onGround) {
            if (this.item === 2) {
              this.state = 0xb
              this.vx = 0
              this.setAnim('umbrella_unfold', 1)
            } else {
              this.state = 6
              this.setAnim('fall', 1)
            }
          }
        }
      } else this.onGround = true
      if (!this.onGround) {
        const s = this.state
        if (s === 6) {
          this.vx = 0
          this.ay = 2
          this.ax = single(single(cellOf(ftol(this.x)) * 32 + 16 - this.x) * single(0.1))
        } else if (s === 10 || s === 11) this.ay = 1
        this.accelerate(dt)
        this.damp(dt)
      } else this.onSolid(dt, cell)
    }
    // move
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.z = single(dt * this.vz + this.z)
    if (this.x < 10) {
      this.x = 10
      this.vx = 0
    }
    if (630 < this.x) {
      this.x = 630
      this.vx = 0
    }
    if (640 < this.y) {
      this.state = 0x10
      this.game.died('', 'You fell into the abyss', 'Good one')
    }
    return this.animate(g, dt, texts)
  }

  /* standing (on the ground, the bars, or in a cell of bars she came into) */
  private onSolid(dt: number, cell: MapObject | null) {
    const b = this.below()
    if (b && b.solid()) this.y = single(b.row * 32)
    if (this.state === 8 && this.keys & 0xf) {
      this.state = 1
      this.setAnim('idle', 1)
    }
    this.accelerate(dt)
    this.damp(dt)
    const s = this.state
    if (s !== 1 && s !== 2 && s !== 5 && s !== 3 && s !== 4 && s !== 6 && s !== 0xb && s !== 10) return
    let speed = dist(this.vx, this.vy, this.vz)
    if (!cell || cell.typeId() !== 5) {
      if (dt * single(0.3) <= speed) {
        if (this.state !== 2) {
          this.setAnim('walk', 2)
          this.state = 2
        }
      } else {
        if (this.state !== 1) this.setAnim('idle', 1)
        this.state = 1
      }
    } else {
      // the monkey bars
      const st = this.state
      if (st === 6 || st === 0xb || st === 10) {
        this.vy = 0
        this.y = single(single(cell.row + 1) * 32)
        speed = 0
      }
      if (dt * single(0.3) <= speed) {
        if (st !== 4) {
          this.setAnim('bars_walk', 1)
          this.state = 4
          this.y = single(single(cell.row + 1) * 32)
        }
      } else {
        if (st !== 3) this.setAnim('bars_idle', 1)
        this.state = 3
        this.y = single(single(cell.row + 1) * 32)
      }
    }
    // walking into a wall stops her at it; into the locked door with the key, the key flies to it
    if (this.vx <= 0) {
      if (this.vx < 0) {
        const c = this.leftOf(12)
        if (c && c.solid()) {
          if (c.typeId() === 0x11 && this.item === 1) this.throwKey(c)
          if (single(this.x + this.vx) < c.col * 32 + 0x2a) {
            this.x = single(c.col * 32 + 42)
            this.vx = 0
            this.ax = 0
          }
        }
      }
    } else {
      const c = this.rightOf(12)
      if (c && c.solid()) {
        if (c.typeId() === 0x11 && this.item === 1) this.throwKey(c)
        if (c.col * 32 - 10 < single(this.x + this.vx)) {
          this.x = single(c.col * 32 - 10)
          this.vx = 0
          this.ax = 0
        }
      }
    }
    // the dig key
    if (!(this.keys & KEY_DIG)) this.digReady = true
    else if (this.item === 4) {
      // the jackhammer goes down through dirt or rock, not next to lava
      let b2 = this.below()
      const bl = this.belowLeft(),
        br = this.belowRight()
      if (bl && bl.typeId() === 7) b2 = null
      if ((!br || br.typeId() !== 7) && b2 && (b2.typeId() === 2 || b2.typeId() === 1)) {
        const gr = b2 as Grass
        if (b2.typeId() === 1 && (gr.agent || gr.dog)) gr.fill()
        this.jackT = 0
        this.state = 9
        this.setAnim('jackhammer_dig', 1)
      }
    } else if (this.item === 5) {
      if (this.state !== 0xc) {
        this.state = 0xc
        this.setAnim('purse_swing', 1)
      }
    } else this.digNext()
  }

  /* digging the dirt beside her, in front of her feet */
  private digNext() {
    const keepX = this.x
    const c = cellOf(ftol(this.x)),
      c2 = cellOf(ftol(this.right ? this.x + 20 : this.x - 20))
    if (c2 === c) this.x = single(c * 32 + 16)
    const off = this.right ? 20 : -20
    const r = cellOf(ftol(this.y - 16))
    let target = this.map.cell(cellOf(ftol(off + this.x)), r + 1)
    const front = this.map.cell(cellOf(ftol(off + this.x)), r)
    if ((608 < this.x && this.right) || (this.x < 32 && !this.right)) target = null
    if ((!front || !front.solid()) && target && target.typeId() === 1) {
      this.keys = 0
      this.digPhase = 0
      this.digCount = 0
      this.state = 8
      this.setAnim('dig', 1)
      if (front && front.typeId() === 0x12) (front as unknown as { trample(t: number): void }).trample(300)
      this.digTile = target as Grass
      this.digTile.dig(1, 0xb)
      return
    }
    if (!this.digReady) return
    this.x = keepX
    if (!target) {
      if (!front || !front.solid()) return
      this.left.sfx('digissues_ledge')
    } else if (!front || !front.solid()) this.left.sfx('digissues_rock')
    else this.left.sfx('digissues_ledge')
    this.setAnim('dig', 1)
    this.state = 0x14
    this.keys = 0
    this.digReady = false
  }

  /** the key thrown at the locked door beside her (0x407580), and her key gone */
  private throwKey(door: MapObject) {
    const from: [number, number, number] = [this.x, single(this.y - 32), 0]
    const to: [number, number, number] = [single(door.col * 32 + 16), single(door.row * 32 + 16), 0]
    this.game.addSparkle(
      new Thrown(this.keyAnim, door as unknown as Target, this.itemSpawn, from, to, 20, this.game.fx.yellow, this.game),
    )
    this.drop(false)
  }

  /* the animations, her drawing, the arrow over her at the start, and her item's clock */
  private animate(g: CanvasRenderingContext2D, dt: number, texts: Text[]): boolean {
    let a = this.cur
    const both = (loop: boolean) => {
      this.left.advance(dt, loop)
      return this.rightAnim.advance(dt, loop)
    }
    switch (this.state) {
      case 0:
        if (both(false)) {
          // still warping in: now and then smoke rises from her
          if (0.9 < randUnit()) {
            const p: [number, number, number] = [single(single(randUnit() * 32 - 16) + this.x), this.y, this.z]
            const ay = single(randUnit() * single(-0.1))
            this.game.animEffect(false, 'smoke_up', p, [0, -0.5, 0], [0, ay, 0])
          }
          break
        }
        this.state = 1
        this.setAnim('idle', 1)
        a = this.cur
        break
      case 1:
      case 2:
      case 3:
      case 4:
      case 5:
      case 6:
      case 10:
        both(true)
        break
      case 7:
      case 0xc:
      case 0x11:
      case 0x14:
        if (!both(false)) {
          this.setAnim('idle', 1)
          a = this.cur
          this.state = 1
        }
        break
      case 8:
        if (both(false)) break
        if (++this.digCount !== 3) {
          this.setAnim('dig', 1)
          a = this.cur
          this.digTile?.dig(this.digCount + 1, 0xb)
          break
        }
        if (this.digTile) {
          if (!this.digTile.dug) this.digTile.dugOut()
          this.digTile = null
        }
        this.state = 1
        this.setAnim('idle', 1)
        a = this.cur
        break
      case 9: {
        a.advance(dt, true)
        this.jackT = single(dt + dt + this.jackT)
        if (this.jackT <= 32) {
          const b = this.below()
          if (b) {
            const stage = Math.min(3, Math.trunc(ftol(this.jackT) / 5))
            if (b.typeId() === 1) (b as Grass).dig(stage, 1)
            else if (b.typeId() === 2) (b as Rock).crack(stage, 1)
          }
          a.draw(g, ftol(this.x), ftol(this.y) + ftol(this.jackT))
          return true
        }
        const b = this.below()
        if (b) {
          if (b.typeId() === 1) (b as Grass).dugOut()
          else if (b.typeId() === 2) (b as Rock).breakUp()
        }
        this.state = 1
        this.y = single(this.y + 32)
        this.setAnim('idle', 1)
        a = this.cur
        break
      }
      case 0xb:
        if (!both(false)) {
          this.setAnim('umbrella_float', 1)
          a = this.cur
          this.state = 10
        }
        break
      case 0xd:
        if (single(0.1) < dist(this.vx, this.vy, this.vz)) both(true)
        break
      case 0xe: {
        if (both(false)) break
        this.x = single(this.right ? this.x + 32 : this.x - 32)
        const c = this.here(),
          b = this.below()
        if (c && c.ladder()) {
          this.state = 0xd
          this.setAnim('up_ladder', 1)
          a = this.cur
        } else if (b && b.solid()) {
          this.y = single(b.row * 32)
          this.setAnim('idle', 1)
          a = this.cur
          this.state = 1
          this.vy = 0
          this.onGround = true
        } else if (this.item === 2) {
          this.state = 0xb
          this.vx = 0
          this.setAnim('umbrella_unfold', 1)
          a = this.cur
        } else {
          this.state = 6
          this.setAnim('fall', 1)
          a = this.cur
          this.vy = single(dt + dt)
        }
        break
      }
      case 0xf:
        if (!both(false)) {
          this.state = 0x10
          this.setAnim('dead', 1)
          a = this.cur
        }
        break
      case 0x10:
        if (!both(false)) {
          this.game.died(this.msg[0], this.msg[1], this.msg[2])
          return false
        }
        break
      case 0x13:
        if (!both(false)) this.game.died('Watch out for that bog!', '', 'Good one')
        break
    }
    a.draw(g, ftol(this.x), ftol(this.y))
    // the arrow over her head, blinking, for 90 ticks
    this.arrowT = single(this.arrowT - dt)
    if (0 < this.arrowT && ftol(this.arrowT * 0.1) % 2 !== 0)
      g.drawImage(this.arrow.el, ftol(this.x) + 16, ftol(this.y - 64))
    // the key over her head
    if (this.item === 1 && this.state !== 0xe) this.keyAnim.draw(g, ftol(this.x), ftol(this.y) - 0x18)
    // her item's seconds left over her head; when they run out, it goes
    if (this.item !== 0) {
      this.itemTime = single(this.itemTime - dt)
      if (this.state !== 0xe) {
        if (0 <= this.itemTime) {
          const s = String(ftol(this.itemTime * single(1 / 30)))
          // over her head, or at her feet near the top of the screen
          const up = this.y < 48 ? 0 : 48
          const w = Math.trunc(this.game.textWidth(this.font, s) / 2)
          texts.push({ font: this.font, text: s, x: ftol(this.x - w), y: ftol(this.y - up) })
        } else {
          this.game.itemTimedOut()
          this.drop(true)
        }
      }
    }
    return true
  }
}
