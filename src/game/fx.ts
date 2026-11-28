/* The game's effect classes, ported from prog.exe (vtables recovered from RTTI):
     AnimatedEffect        0x4c5dcc  update 0x4114e0   an animation from <animeffect> (/animations/fx) moving with a velocity and acceleration
     ParticleEffect        0x4c5de8  update 0x411680   a sub-rectangle of an image moving until it leaves the screen
     FadingParticleEffect  0x4c4c24  update 0x411a90   the same, losing alpha every tick until it is gone
     StringEffect          0x4cd0f4  update 0x412370   a text that stands still and fades out over the second half of its life
   Effects live in the game's four lists (see Game.frame); update draws and returns false when the effect is finished. */
import { single, ftol } from './float.ts'
import { AnimSet, type Img } from './anim.ts'
import type { TextLayer } from './text.ts'

export type Effect = { update(g: CanvasRenderingContext2D, dt: number): boolean }
export type V3 = { x: number; y: number; z: number }
export type SrcRect = { x: number; y: number; w: number; h: number }
export const vector = (x = 0, y = 0, z = 0): V3 => ({ x: single(x), y: single(y), z: single(z) })

/** 0x4113a0 play(name, pos, vel, acc) + 0x4114e0 update. +0x34 (the timed/looping mode) is never set by the effects tutorial 1 uses. */
export class AnimatedEffect implements Effect {
  timed = false // +0x34
  life = 0 // +0x38
  constructor(
    readonly set: AnimSet,
    name: string,
    readonly p: V3,
    readonly v: V3,
    readonly a: V3,
  ) {
    set.play(name)
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    if (!this.timed) {
      if (!this.set.advance(dt, false)) return false
    } else {
      this.set.advance(dt, true)
      this.life = single(this.life - dt)
      if (this.life < 0) return false
    }
    const { p, v, a } = this
    v.x = single(dt * a.x + v.x)
    v.y = single(a.y * dt + v.y)
    v.z = single(a.z * dt + v.z)
    p.x = single(v.x * dt + p.x)
    p.y = single(v.y * dt + p.y)
    p.z = single(dt * v.z + p.z)
    this.set.draw(g, ftol(p.x), ftol(p.y))
    return true
  }
}

/** 0x4115f0 init(image, rect, pos, vel, acc, spin, damping) + 0x411680 update. */
export class ParticleEffect implements Effect {
  rot = 0 // +0x38
  constructor(
    readonly img: Img,
    readonly r: SrcRect,
    readonly p: V3,
    readonly v: V3,
    readonly a: V3,
    readonly spin = 0,
    readonly damp = 1,
  ) {}
  /** velocity damping (pow(damp, dt), only when damp != 1), acceleration, position, spin */
  step(dt: number) {
    const { p, v, a } = this
    if (this.damp !== 1) {
      const k = single(Math.pow(this.damp, dt))
      v.x = single(k * v.x)
      v.y = single(k * v.y)
      v.z = single(k * v.z)
    }
    v.x = single(a.x * dt + v.x)
    v.y = single(a.y * dt + v.y)
    v.z = single(a.z * dt + v.z)
    p.x = single(v.x * dt + p.x)
    p.y = single(v.y * dt + p.y)
    p.z = single(v.z * dt + p.z)
  }
  blit(g: CanvasRenderingContext2D, alpha: number) {
    const { img, r } = this
    if (alpha <= 0) return
    const prev = g.globalAlpha
    g.globalAlpha = Math.min(alpha, 255) / 255
    g.drawImage(img.el, r.x, r.y, r.w, r.h, ftol(this.p.x), ftol(this.p.y), r.w, r.h)
    g.globalAlpha = prev
  }
  /** alive while -w < x < w + 640 and -h < y < h + 480 */
  onScreen() {
    const { p, r } = this
    return -r.w < p.x && -r.h < p.y && p.x < r.w + 640 && p.y < r.h + 480
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.step(dt)
    this.rot = single(dt * this.spin + this.rot)
    this.blit(g, 255)
    return this.onScreen()
  }
}

/** 0x411a40 init (alpha +0x44 = 255, fade per tick +0x48) + 0x411a90 update. A spinning one is drawn rotated (0x47bd70); every
    fading particle in tutorial 1 has spin 0, so only the plain alpha blit (0x4111d0) is reproduced. */
export class FadingParticleEffect extends ParticleEffect {
  alpha = single(255)
  constructor(
    img: Img,
    r: SrcRect,
    p: V3,
    v: V3,
    a: V3,
    readonly fade: number,
    spin = 0,
    damp = 1,
  ) {
    super(img, r, p, v, a, spin, damp)
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.step(dt)
    const rot = single(this.spin * dt + this.rot)
    this.rot = rot
    this.alpha = single(this.alpha - this.fade * dt)
    if (this.alpha < 0) return false
    this.blit(g, ftol(this.alpha))
    return this.onScreen()
  }
}

/** 0x412330 init(text, pos, font, life) + 0x412370 update: alpha = min(255, life*255 / (lifeTotal*0.5)). */
export class StringEffect implements Effect {
  life: number
  constructor(
    readonly text: TextLayer,
    readonly s: string,
    readonly x: number,
    readonly y: number,
    readonly lifeTotal: number,
  ) {
    this.life = single(lifeTotal)
  }
  update(_g: CanvasRenderingContext2D, dt: number): boolean {
    let a = single((this.life * 255.0) / (this.lifeTotal * 0.5))
    if (255 < a) a = 255
    this.text.draw(this.s, ftol(this.x), ftol(this.y), ftol(a) / 255)
    this.life = single(this.life - dt)
    return 0 < this.life
  }
}

/** FromToParticleEffect (0x4118f0 init, 0x411960 update): a still particle carried in a straight line from one point to
    another over `life` ticks, then gone */
export class FromToParticleEffect extends ParticleEffect {
  left: number
  constructor(
    img: Img,
    r: SrcRect,
    readonly from: V3,
    readonly to: V3,
    readonly life: number,
  ) {
    super(img, r, vector(from.x, from.y, from.z), vector(), vector(), 0, 1)
    this.left = single(life)
  }
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    this.left = single(this.left - dt)
    if (!(0 <= this.left)) return false
    const k = single(1.0 - this.left / this.life),
      p = this.p,
      a = this.from,
      b = this.to
    p.x = single(a.x + k * (b.x - a.x))
    p.y = single(a.y + (b.y - a.y) * k)
    p.z = single(k * (b.z - a.z) + a.z)
    return super.update(g, dt)
  }
}
