/* The level skin (Game+0x50c; vtable 0x4876d4, init 0x436fb0, draw 0x437700): the pictures the tiles are drawn from, the dig
   masks, the darkness of a level with its lights off, and the background, its objects drawn into a screen-sized picture
   (+0x18) each frame and that drawn to the screen.
   Background objects: SimpleMapBackgroundObject (0x437820 / 0x437920), AnimatedMapBackgroundObject (0x437be0 / 0x437ef0),
   MapBackgroundSprinkler (0x438100 / 0x4383a0) with its leaves (MapLeafSprinkle 0x4385d0 / 0x438670) and snowflakes
   (MapSnowflake 0x438880 / 0x4389a0). */
import type { Img } from '../archive.ts'
import { image, imageNow } from '../archive.ts'
import { node, val } from '../db.ts'
import { child, type XNode } from '../xml.ts'
import { ftol, rand, randUnit, single } from './float.ts'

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

/* 0x437920: moves, tiles the screen from there (across only without donttilex, down only without donttiley), then wraps:
   past the screen's width plus its own size either way it comes back on the other side (down, by the screen's width,
   as the original reads it, to go off the bottom) */
class Simple implements BackgroundObject {
  x = 0 // +0x14
  y = 0
  z = 0
  vx = 0 // +0x20
  vy = 0
  vz = 0
  private tileX: boolean // +0x10
  private tileY: boolean // +0x11
  constructor(
    private im: Img,
    n: XNode,
  ) {
    this.x = single(num(at(n, 'position'), 'x'))
    this.y = single(num(at(n, 'position'), 'y'))
    this.vx = single(num(at(n, 'velocity'), 'x'))
    this.vy = single(num(at(n, 'velocity'), 'y'))
    const bool = (k: string) => (parseInt(n.attrs[k], 10) || 0) !== 0 && n.attrs[k].toLowerCase() !== 'false'
    this.tileX = n.attrs.donttilex === undefined || !bool('donttilex')
    this.tileY = n.attrs.donttiley === undefined || !bool('donttiley')
  }
  draw(g: CanvasRenderingContext2D, dt: number) {
    const w = this.im.w,
      h = this.im.h
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.z = single(dt * this.vz + this.z)
    const nx = Math.max(1, Math.trunc(640 / w) + 1),
      ny = Math.max(1, Math.trunc(480 / h) + 1)
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        g.drawImage(this.im.el, ftol(w * i + this.x), ftol(h * j + this.y))
        if (!this.tileY) break
      }
      if (!this.tileX) break
    }
    if (w + 640 < this.x) this.x = -w
    if (this.x < -w) this.x = w + 640
    if (h + 640 < this.y) this.y = -h
    if (this.y < -h) this.y = h + 480
  }
}

/* 0x437ef0: waits out its pause (<initpause> first, then <animpause> after each round), not drawn; moves by its
   <velocity>, a frame every 2 ticks; once it has left the screen it comes back on the other side, after 15 ticks */
class Animated implements BackgroundObject {
  private t = 2 // +0x10
  private i = 0 // +0x14
  private pause: number // +0x28
  private vx: number // +0x3c
  private vy: number // +0x40
  private z = 0 // +0x38
  constructor(
    private frames: Img[],
    private x: number, // +0x30
    private y: number, // +0x34
    private animpause: number, // +0x2c
    n: XNode,
  ) {
    this.pause = n.attrs.initpause !== undefined || child(n, 'initpause') ? single(num(n, 'initpause')) : 0
    const v = child(n, 'velocity')
    this.vx = v ? single(num(v, 'x')) : 0
    this.vy = v ? single(num(v, 'y')) : 0
  }
  draw(g: CanvasRenderingContext2D, dt: number) {
    if (0 < this.pause) {
      this.pause = single(this.pause - dt)
      return
    }
    this.x = single(dt * this.vx + this.x)
    this.y = single(dt * this.vy + this.y)
    this.t = single(this.t - dt)
    if (this.t < 0) {
      this.i++
      this.t = 2
      if (this.i === this.frames.length) {
        this.i = 0
        this.pause = this.animpause
      }
    }
    const f = this.frames[this.i]
    g.drawImage(f.el, ftol(this.x), ftol(this.y))
    if (640 < this.x - f.w) {
      this.pause = 15
      this.x = -f.w
    }
    if (f.w + this.x < 0) {
      this.pause = 15
      this.x = 640
    }
    if (480 < this.y - f.h) {
      this.pause = 15
      this.y = -f.h
    }
    if (f.h + this.y < 0) {
      this.pause = 15
      this.y = 480
    }
  }
}

/* the sprinkler's particles: a leaf (0x4385d0 / 0x438670) or a snowflake (0x438880 / 0x4389a0) */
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
      // 0x4385d0: falls from a random place above the screen, turning through its frames every 2 ticks, fading in
      this.ay = single(randUnit() * single(0.1) + single(0.03))
      this.frame = rand() % frames.length
      this.x = single(randUnit() * 1280)
      this.y = single(randUnit() * 50)
    } else {
      // 0x438880: one random frame, from just above the screen at a random x, at a random fixed alpha
      this.frame = rand() % frames.length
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
/* 0x4383a0: every <time> ticks a new particle of its <class>; the wind is sin of a phase moving <sinspeed> a tick, times a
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
      // (a "water" sprinkler makes a 0x488a80 drop; no level skin of this game uses one)
    }
    this.phase = single(dt * this.speed + this.phase)
    const w = single(Math.sin(this.phase) * this.amp)
    this.wind[0] = 0 < w ? 0 : w
    this.live = this.live.filter(p => p.draw(g, dt, this.wind))
  }
}

export class LevelSkin {
  name = '' // +0x10 (the skin's path; <theme_name>, when it has one, at +0x?)
  dirt!: Img // +0x44
  fakeGrass!: Img // +0x70: <discoveredfakegrass>, a fake dirt tile found out
  fakeRock!: Img // +0x74: <discoveredfakerock>
  rock!: Img // +0x48
  superRock!: Img // +0x6c
  ladder!: Img // +0x4c
  ice!: Img // +0x60
  water!: Img // +0x64
  lava!: Img // +0x50
  bars!: Img // +0x54
  bubbles!: Img // +0x58
  platform!: Img // +0x68: <moving_platform>
  escapeLadder!: Img // +0x5c
  /** the bomb's chunks (0x447aa0): the dirt and the rock drawn through /game/fx/blow_alpha (Game+0x18), which the piece
      puts on the picture as its alpha for the draw */
  dirtBlown!: Img
  rockBlown!: Img
  editorTiles!: Img // +0xbc
  editorTilesUi!: Img // +0xc0
  crumbling: XNode | null = null // +0xc4: the crumbling tile's <animator> and <sfx>
  theme = '' // <theme_name>
  darkness: Img | null = null // +0x3c
  dig: Img[] = [] // +0x94, +0x98, +0x9c
  private objects: BackgroundObject[] = [] // +0x78
  /** +0x20: the background as last drawn (the holes being dug show it) */
  bg = canvas(640, 480)
  /** the dig picture's scratch surface */
  scratch = canvas(36, 36)
  /** 0x436fb0: every picture is required (the skin fails without one), apart from the darkness */
  static async load(path: string): Promise<LevelSkin | null> {
    const n = node(path)
    if (!n) return null
    const s = new LevelSkin()
    s.name = path
    const need = async (k: string) => pic(child(n, k))
    const keys = [
      'dirt',
      'discoveredfakegrass',
      'discoveredfakerock',
      'rock',
      'superrock',
      'ladder',
      'ice',
      'water',
      'lava',
      'monkeybars',
      'lavabubbles',
      'moving_platform',
      'escapeladder',
      'editor_tiles',
      'editor_tiles_ui',
    ]
    const got = await Promise.all(keys.map(need))
    if (got.some(x => !x)) return null
    const [dirt, fakeGrass, fakeRock, rock, superRock, ladder, ice, water, lava, bars, bubbles, platform, escapeLadder] =
      got as Img[]
    Object.assign(s, { dirt, fakeGrass, fakeRock, rock, superRock, ladder, ice, water, lava, bars, bubbles, platform })
    s.escapeLadder = escapeLadder
    s.editorTiles = got[13]!
    s.editorTilesUi = got[14]!
    const blow = val(node('game/fx/blow_alpha'), 'bitmap')!
    s.dirtBlown = await image({ b: val(child(n, 'dirt'), 'bitmap')!, a: blow })
    s.rockBlown = await image({ b: val(child(n, 'rock'), 'bitmap')!, a: blow })
    s.crumbling = child(n, 'crumbling')
    s.theme = val(n, 'theme_name') ?? ''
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
        s.objects.push(
          new Animated(frames, num(child(o, 'position'), 'x'), num(child(o, 'position'), 'y'), num(o, 'animpause'), o),
        )
      } else if (cls === 'MapBackgroundSprinkler') {
        const frames = (await Promise.all((child(o, 'frames')?.kids ?? []).map(k => pic(k)))).filter((x): x is Img => !!x)
        s.objects.push(new Sprinkler(val(o, 'class') ?? '', frames, o))
      }
    }
    return s
  }
  /** 0x437700: the background objects into +0x18, and that to the screen */
  draw(g: CanvasRenderingContext2D, dt: number) {
    const b = this.bg.getContext('2d')!
    for (const o of this.objects) o.draw(b, dt)
    g.drawImage(this.bg, 0, 0)
  }
}
