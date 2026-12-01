/* The level skin (Game+0x90; vtable 0x43546c, init 0x415580, draw 0x415990): the pictures the tiles are drawn from, the dig
   masks, the darkness of a level with its lights off, and the background, its objects drawn into a screen-sized picture
   (+0x18) each frame and that drawn to the screen.
   Background objects: SimpleMapBackgroundObject (0x415ab0 / 0x415b40), AnimatedMapBackgroundObject (0x415e20 / 0x416010),
   MapBackgroundSprinkler (0x4160d0 / 0x416370) with its leaves (MapLeafSprinkle 0x4165a0 / 0x416650) and snowflakes
   (MapSnowflake 0x416860 / 0x416930). */
import type { Img } from '../archive.ts'
import { image, imageNow } from '../archive.ts'
import { node, val } from '../db.ts'
import { child, type XNode } from '../xml.ts'
import { ftol, randUnit, single } from './float.ts'

/** a picture node (FUN_004267b0): its bitmap with its alphamap */
export async function pic(n: XNode | null | undefined): Promise<Img | null> {
  const b = val(n, 'bitmap')
  if (!b) return null
  const a = val(n, 'alphamap')
  return image(a ? { b, a } : { b })
}
/** the same, loaded beforehand (pic) */
export function picNow(n: XNode | null | undefined): Img | null {
  const b = val(n, 'bitmap')
  if (!b) return null
  const a = val(n, 'alphamap')
  return imageNow(a ? { b, a } : { b })
}
const num = (n: XNode | null | undefined, k: string) => parseFloat(val(n, k) ?? '0') || 0
const at = (n: XNode | null, path: string) => path.split('/').reduce<XNode | null>((m, p) => child(m, p), n)
const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })

type BackgroundObject = {
  draw(g: CanvasRenderingContext2D, dt: number): void
}

/* 0x415b40: moves, wraps into one picture's size either way, and tiles the screen from there */
class Simple implements BackgroundObject {
  x = 0 // +0x14
  y = 0
  z = 0
  vx = 0 // +0x20
  vy = 0
  vz = 0
  constructor(
    private im: Img,
    n: XNode,
  ) {
    this.x = single(num(at(n, 'position'), 'x'))
    this.y = single(num(at(n, 'position'), 'y'))
    this.vx = single(num(at(n, 'velocity'), 'x'))
    this.vy = single(num(at(n, 'velocity'), 'y'))
  }
  draw(g: CanvasRenderingContext2D, dt: number) {
    const w = this.im.w,
      h = this.im.h
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.z = single(dt * this.vz + this.z)
    while (w < this.x) this.x = single(this.x - w)
    while (this.x < -w) this.x = single(w + this.x)
    while (h < this.y) this.y = single(this.y - h)
    while (this.y < -h) this.y = single(h + this.y)
    const nx = Math.max(1, Math.trunc(640 / w) + 1),
      ny = Math.max(1, Math.trunc(480 / h) + 1)
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) g.drawImage(this.im.el, ftol(w * i + this.x), ftol(h * j + this.y))
  }
}

/* 0x416010: a frame every 2 ticks; after the last, the first frame waits <animpause> ticks, not drawn */
class Animated implements BackgroundObject {
  private t = 2 // +0x10
  private i = 0 // +0x14
  private pause = 0 // +0x28
  constructor(
    private frames: Img[],
    private x: number,
    private y: number,
    private animpause: number,
  ) {}
  draw(g: CanvasRenderingContext2D, dt: number) {
    if (0 < this.pause) {
      this.pause = single(this.pause - dt)
      return
    }
    this.t = single(this.t - dt)
    if (this.t < 0) {
      this.i++
      this.t = 2
      if (this.i === this.frames.length) {
        this.i = 0
        this.pause = this.animpause
      }
    }
    g.drawImage(this.frames[this.i].el, ftol(this.x), ftol(this.y))
  }
}

/* the sprinkler's particles: a leaf (0x4165a0 / 0x416650) or a snowflake (0x416860 / 0x416930) */
type Wind = [number, number, number]
class Particle {
  x = 0
  y = 0
  z = 0
  vx = 0
  vy = 0
  vz = 0
  ax = 0
  ay = 0
  az = 0
  constructor(
    private leaf: boolean,
    private frames: Img[],
  ) {
    if (leaf) {
      // 0x4165a0: falls from a random place above the screen, turning through its frames every 2 ticks, fading in
      this.ay = single(randUnit() * single(0.1) + single(0.03))
      this.frame = ftol(randUnit() * frames.length)
      this.x = single(randUnit() * 1280)
      this.y = single(randUnit() * 50)
    } else {
      // 0x416860: one random frame, from just above the screen at a random x, at a random fixed alpha
      this.frame = ftol(randUnit() * frames.length)
      this.ay = single(randUnit() * single(0.1) + single(0.03))
      this.x = single(randUnit() * 640)
      this.y = -frames[this.frame].h
      this.alpha = single(randUnit() * 192 + 64)
    }
  }
  private frame = 0
  private t = 2
  private age = 0
  private alpha = 255
  /** false once it has fallen off the bottom */
  draw(g: CanvasRenderingContext2D, dt: number, w: Wind): boolean {
    this.vx = single(dt * this.ax + this.vx)
    this.vy = single(dt * this.ay + this.vy)
    this.vz = single(dt * this.az + this.vz)
    this.vx = single(dt * w[0] + this.vx)
    this.vy = single(dt * w[1] + this.vy)
    this.vz = single(dt * w[2] + this.vz)
    const k = single(dt * single(-0.05))
    this.vx = single(k * this.vx + this.vx)
    this.vy = single(k * this.vy + this.vy)
    this.vz = single(k * this.vz + this.vz)
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.z = single(dt * this.vz + this.z)
    let a = this.alpha
    if (this.leaf) {
      this.t = single(this.t - dt)
      while (this.t < 0) {
        this.t = single(this.t + 2)
        this.frame++
        if (this.frames.length <= this.frame) this.frame = 0
      }
      this.age = single(dt + this.age)
      a = this.age <= 255 ? ftol(this.age) : 255
    }
    const f = this.frames[this.frame]
    g.globalAlpha = Math.max(0, Math.min(255, ftol(a))) / 255
    g.drawImage(f.el, ftol(this.x) - (f.w >> 1), ftol(this.y) - (f.h >> 1))
    g.globalAlpha = 1
    return this.y < 480
  }
}
/* 0x416370: every <time> ticks a new particle of its <class>; the wind is sin of a phase moving <sinspeed> a tick, times a
   random share of <wind>, and only ever blows left */
class Sprinkler implements BackgroundObject {
  private every: number // +0x24
  private t: number // +0x2c
  private amp: number // +0x28
  private phase = 0 // +0x3c
  private wind: Wind = [0, 0, 0] // +0x44
  private live: Particle[] = []
  constructor(
    private kind: string,
    private frames: Img[],
    n: XNode,
  ) {
    this.every = single(num(n, 'time'))
    this.amp = single(randUnit() * single(num(n, 'wind')))
    this.speed = single(num(n, 'sinspeed'))
    this.t = this.every
  }
  private speed: number
  draw(g: CanvasRenderingContext2D, dt: number) {
    this.t = single(this.t - dt)
    if (this.t < 0) {
      this.t = this.every
      if (this.kind === 'leaf' || this.kind === 'snow') this.live.push(new Particle(this.kind === 'leaf', this.frames))
      // (a "water" sprinkler makes a 0x435b28 drop; no level skin of this game uses one)
    }
    this.phase = single(dt * this.speed + this.phase)
    const w = single(Math.sin(this.phase) * this.amp)
    this.wind[0] = 0 < w ? 0 : w
    this.live = this.live.filter(p => p.draw(g, dt, this.wind))
  }
}

export class LevelSkin {
  name = '' // +0x10
  dirt!: Img // +0x3c
  rock!: Img // +0x40
  ladder!: Img // +0x44
  lava!: Img // +0x48
  bars!: Img // +0x4c
  bubbles!: Img // +0x50
  darkness: Img | null = null // +0x34
  dig: Img[] = [] // +0x70, +0x74, +0x78
  private objects: BackgroundObject[] = [] // +0x54
  /** +0x18: the background as last drawn (the holes being dug show it) */
  bg = canvas(640, 480)
  /** +0x7c: the dig picture's scratch surface */
  scratch = canvas(36, 36)
  /** 0x415580 */
  static async load(path: string): Promise<LevelSkin | null> {
    const n = node(path)
    if (!n) return null
    const s = new LevelSkin()
    s.name = path
    const need = async (k: string) => pic(child(n, k))
    const [dirt, rock, ladder, lava, bars, bubbles] = await Promise.all(
      ['dirt', 'rock', 'ladder', 'lava', 'monkeybars', 'lavabubbles'].map(need),
    )
    if (!dirt || !rock || !ladder || !lava || !bars || !bubbles) return null
    Object.assign(s, { dirt, rock, ladder, lava, bars, bubbles })
    if (child(n, 'darkness')) s.darkness = await need('darkness')
    // the dig masks are grey pictures used as alpha (a surface's alpha source, FUN_00424e70)
    s.dig = await Promise.all(['dig0', 'dig1', 'dig2'].map(k => image({ b: val(child(n, k), 'bitmap')!, lum: true })))
    s.scratch = canvas(s.dig[0].w, s.dig[0].h)
    for (const o of child(n, 'background')?.kids ?? []) {
      const cls = o.attrs._class
      if (cls === 'SimpleMapBackgroundObject') {
        const im = await pic(child(o, 'bitmap'))
        if (im) s.objects.push(new Simple(im, o))
      } else if (cls === 'AnimatedMapBackgroundObject') {
        const frames = (await Promise.all((child(o, 'frames')?.kids ?? []).map(k => pic(k)))).filter((x): x is Img => !!x)
        s.objects.push(new Animated(frames, num(child(o, 'position'), 'x'), num(child(o, 'position'), 'y'), num(o, 'animpause')))
      } else if (cls === 'MapBackgroundSprinkler') {
        const frames = (await Promise.all((child(o, 'frames')?.kids ?? []).map(k => pic(k)))).filter((x): x is Img => !!x)
        s.objects.push(new Sprinkler(val(o, 'class') ?? '', frames, o))
      }
    }
    return s
  }
  /** 0x415990: the background objects into +0x18, and that to the screen */
  draw(g: CanvasRenderingContext2D, dt: number) {
    const b = this.bg.getContext('2d')!
    for (const o of this.objects) o.draw(b, dt)
    g.drawImage(this.bg, 0, 0)
  }
}
