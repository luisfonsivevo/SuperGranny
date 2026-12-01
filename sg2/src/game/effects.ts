/* The game's effects:
     AnimEffect  vtable 0x48768c (made by 0x410e90 / 0x410f50 from game.txt <animeffect>, started 0x411060, update 0x411110):
                 an animation of the fx set that moves; done when the animation ends (then kept for reuse, 0x4147a0)
     Sparkle     vtable 0x487590 (set 0x411680, update 0x411720): a 4 x 4 piece of an fx picture that moves and fades
     Thrown      vtable 0x4876ac (set 0x411990, update 0x411bf0): Granny's key or watering can flying to its target
     TextEffect  vtable 0x488c90 (set 0x412090, update 0x4120d0): a word that fades
   Debris (the dug-up pieces) is in map.ts. */
import type { Img } from '../archive.ts'
import { Animator } from './anim.ts'
import { Debris, type Effect } from './map.ts'
import { ftol, randUnit, single } from './float.ts'
import type { Font } from '../ui.ts'
import type { Text } from '../menu.ts'
import { PlayMode, TileType } from './codes.ts'

type V3 = [number, number, number]

export class AnimEffect implements Effect {
  p: V3 = [0, 0, 0] // +0x10
  v: V3 = [0, 0, 0] // +0x1c
  a: V3 = [0, 0, 0] // +0x28
  constructor(readonly anim: Animator) {}
  /** 0x411060 */
  start(name: string, p: V3, v: V3, a: V3) {
    this.p = [...p]
    this.v = [...v]
    this.a = [...a]
    this.anim.play(name, PlayMode.Once)
  }
  /** 0x411110: false once its animation has ended (it is not drawn that frame) */
  update(g: CanvasRenderingContext2D, dt: number) {
    if (!this.anim.advance(dt, false)) return false
    for (let i = 0; i < 3; i++) this.v[i] = single(dt * this.a[i] + this.v[i])
    for (let i = 0; i < 3; i++) this.p[i] = single(dt * this.v[i] + this.p[i])
    this.anim.draw(g, ftol(this.p[0]), ftol(this.p[1]))
    return true
  }
}

/** 0x411680 set, 0x411720 update (vtable 0x487590): a piece of an fx picture that moves and fades. Every maker passes no
    spin, so the turned blit (0x452840, a GapiDraw Blt at twice the size about its point) is never taken; none sets the
    alphamap swap (+0x10) either. */
export class Sparkle implements Effect {
  private angle = 0 // +0x38
  private alpha = 255 // +0x44
  constructor(
    private im: Img, // +0xc
    private src: [number, number, number, number], // +4
    private p: V3, // +0x14
    private v: V3, // +0x20
    private a: V3, // +0x2c
    private fade: number, // +0x48: alpha lost a tick
    private spin = 0, // +0x3c
    private damp = 1, // +0x40
  ) {}
  /** false once faded out or off the screen */
  update(g: CanvasRenderingContext2D, dt: number) {
    if (this.damp !== 1) {
      const k = Math.pow(this.damp, dt)
      for (let i = 0; i < 3; i++) this.v[i] = single(k * this.v[i])
    }
    for (let i = 0; i < 3; i++) this.v[i] = single(dt * this.a[i] + this.v[i])
    for (let i = 0; i < 3; i++) this.p[i] = single(dt * this.v[i] + this.p[i])
    this.angle = single(dt * this.spin + this.angle)
    this.alpha = single(this.alpha - dt * this.fade)
    if (this.alpha < 0) return false
    const [sx, sy, w, h] = this.src
    g.globalAlpha = Math.min(255, ftol(this.alpha)) / 255
    g.drawImage(this.im.el, sx, sy, w, h, ftol(this.p[0]), ftol(this.p[1]), w, h)
    g.globalAlpha = 1
    const [x, y] = this.p
    return -w < x && -h < y && x < w + 640 && y < h + 480
  }
}

/** 0x411450 / 0x4114c0 set, 0x411570 update (vtable 0x4876a4): a piece (as Debris, still) carried in a straight line
    from one point to another over `life` ticks, then gone */
export class FromTo extends Debris {
  private left: number // +0x60
  private total: number // +0x5c
  constructor(
    im: Img,
    src: [number, number, number, number],
    private from: V3, // +0x44
    private to: V3, // +0x50
    life: number,
  ) {
    super(im, src, [...from], [0, 0, 0], [0, 0, 0], 0, 1)
    this.left = this.total = life
  }
  update(g: CanvasRenderingContext2D, dt: number) {
    this.left = single(this.left - dt)
    if (this.left < 0) return false
    const k = single(1 - this.left / this.total)
    for (let i = 0; i < 3; i++) this.p[i] = single(k * single(this.to[i] - this.from[i]) + this.from[i])
    return super.update(g, dt)
  }
}

/** what a thrown item reaches: the locked door (type 0x11), a vine base (0x13) or a trap (0x14) */
export type Target = {
  typeId(): TileType
  /** 0x443800 (the door opens), 0x4447f0 (the vine grows), 0x444fb0 (the trap grows) */
  reached(): void
}
export type ThrowGame = {
  addSparkle(e: Effect): void
  /** a vine base or trap of the map still unwatered (VineBase +0x24, AgentTrap +0x28 unset) */
  thirsty(): boolean
  /** a locked door of the map still locked (+0x20 0) */
  stillLocked(): boolean
}
/** the powerup spawn the item came from (Granny+0x5c): slot 9 puts the item back */
export type ItemSpawn = {
  respawn(): void
}
export class Thrown implements Effect {
  private sparkT = 0 // +0x28
  constructor(
    private anim: Animator, // +4: the item's animator, playing "idle" (+8)
    private target: Target, // +0x30
    private spawn: ItemSpawn | null, // +0x34
    private p: V3, // +0xc
    private to: V3, // +0x18
    private time: number, // +0x24
    private fx: Img, // +0x2c
    private game: ThrowGame,
  ) {
    this.anim.play('idle', PlayMode.Once)
  }
  /** 0x411a10: a sparkle from where it is */
  private sparkle(v: V3) {
    const sx = randUnit() <= 0.5 ? 4 : 0
    const sy = randUnit() <= 0.5 ? 4 : 0
    const y = single(this.p[1] - 4 + single(single(randUnit() + 1) * 8))
    const x = single(this.p[0] - 8 + single(randUnit() * 8))
    this.game.addSparkle(new Sparkle(this.fx, [sx, sy, 4, 4], [x, y, 0], [...v], [0, single(0.01), 0], 10))
  }
  /** 0x411bf0: circles in on its target, a pixel nearer a tick while turning 3 a tick across its line to it, sparkling;
      within a pixel of it, a burst of 100 sparkles and the target takes it. The item is put back at its spawn (slot 25)
      while there is more for it: a key while another door is still locked, a watering can while some vine base or trap
      is still dry. */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.time = single(this.time - dt)
    const d: V3 = [single(this.p[0] - this.to[0]), single(this.p[1] - this.to[1]), single(this.p[2] - this.to[2])]
    let ax = single(-d[0]),
      ay = d[1],
      az = 0
    const l2 = Math.sqrt(ax * ax + ay * ay)
    if (l2 !== 0) {
      ay = single(ay / l2)
      ax = single(ax / l2)
      az = 0 // 0 / the length
    }
    const old: V3 = [d[0], d[1], d[2]]
    const k = single(dt * 3)
    d[0] = single(k * ay + d[0])
    d[1] = single(ax * k + d[1])
    d[2] = single(az * k + d[2])
    const l3 = Math.sqrt(d[2] * d[2] + d[1] * d[1] + d[0] * d[0])
    if (l3 !== 0) for (let i = 0; i < 3; i++) d[i] = single(d[i] / l3)
    const r = single(Math.sqrt(old[2] * old[2] + old[1] * old[1] + old[0] * old[0]) - dt)
    for (let i = 0; i < 3; i++) this.p[i] = single(single(r * d[i]) + this.to[i])
    this.anim.advance(dt + dt, true)
    this.anim.draw(g, ftol(this.p[0]), ftol(this.p[1]) + 16)
    this.sparkT = single(this.sparkT - dt)
    if (this.sparkT < 0) {
      const t = randUnit()
      this.sparkT = single(t + t)
      this.sparkle([0, single(-0.1), 0])
    }
    const dx = this.p[0] - this.to[0],
      dy = this.p[1] - this.to[1],
      dz = this.p[2] - this.to[2]
    if (!(Math.sqrt(dx * dx + dy * dy + dz * dz) < 1)) return true
    for (let i = 0; i < 100; i++) {
      const ry = single(randUnit() - 0.5)
      let vx = single(randUnit() - 0.5),
        vy = ry,
        vz = 0
      const n = Math.sqrt(vx * vx + ry * ry)
      if (n !== 0) {
        vx = single(vx / n)
        vz = 0 // 0 / the length
        vy = single(ry / n)
      }
      const s = randUnit()
      this.sparkle([single(s * vx), single(vy * s), single(vz * s)])
    }
    const t = this.target.typeId()
    if (t !== TileType.LockedDoor && t !== TileType.VineBase && t !== TileType.AgentTrap) return true
    this.target.reached()
    if (t === TileType.LockedDoor ? this.game.stillLocked() : this.game.thirsty()) this.spawn?.respawn()
    return false
  }
}

/** a word that stays put and fades out over the second half of its life (vtable 0x488c90, set 0x412090, update
    0x4120d0); it goes in the sparkles' list. Its text goes to `sink` (the screen's text layer) each frame. */
export class TextEffect implements Effect {
  private life: number // +0x10
  private max: number // +0x14
  constructor(
    private text: string, // +0x18
    private p: V3, // +4
    private font: Font, // +0x20
    life: number,
    private sink: () => Text[], // the game's text list of the frame being drawn
  ) {
    this.life = this.max = life
  }
  update(_g: CanvasRenderingContext2D, dt: number) {
    let a = single(this.life * 255) / single(this.max * 0.5)
    if (255 < a) a = 255
    this.sink().push({ font: this.font, text: this.text, x: ftol(this.p[0]), y: ftol(this.p[1]), alpha: ftol(a) })
    this.life = single(this.life - dt)
    return 0 < this.life
  }
}
