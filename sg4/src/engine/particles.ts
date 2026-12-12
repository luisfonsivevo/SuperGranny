/* The particle emitter (0x411540; its file 0x411640, update 0x410b40, emitting 0x410840, drawing 0x410c20) as a
   ParticleChunk (PART) has it, its .prt file (alpha, color, size: over a particle's life; flow, angle, vel: over
   the emitter's cycle; each a list of keys at whole milliseconds, linear between them):
   - a particle lives till its age passes the life (the last alpha/color/size key, 1 if none); it moves by its
     velocity, gravity (default 300) pulling it down, turning 190/180 degrees a second;
   - while active, the emitter gives off particles at its place, `flow` a second, each at a random speed and angle
     (degrees, 0 right, 90 down) between the keys' two, on one of the texture's regions (coords) at random (the whole
     texture if none); flipped, their x speed is turned round;
   - drawn as squares of `size`, their top left corner half of it up and left of them. */
import { parse, Cur, type SList } from '../sexp.ts'
import { texture, loadedTexture, rect, type Tex } from './gfx.ts'
import { rand } from './sound.ts'
import { ParticleBlend } from '../game/codes.ts'

const f = Math.fround

/** a key track (0x104 bytes: a count and 16 keys of an int and three floats) */
class Track {
  keys: number[] = []
  vals: [number, number, number][] = []
  clear() {
    this.keys = []
    this.vals = []
  }
  /** 0x410550's search: the key's index, or where it would go */
  private find(k: number): [boolean, number] {
    const n = this.keys.length
    if (n < 1) return [false, 0]
    let hi = n - 1,
      lo = 0
    while (lo < hi) {
      const mid = (hi + lo) >> 1
      const d = k - this.keys[mid]
      if (d < 0) hi = mid
      else if (d < 1) return [true, mid]
      else lo = mid + 1
    }
    const d = k - this.keys[lo]
    return [d === 0, 0 < d ? lo + 1 : lo]
  }
  /** 0x410600 (a key given twice: its values replaced; the game then also counts a key more, of what memory
      held there, which is not done here) */
  set(k: number, v: [number, number, number]) {
    const [found, i] = this.find(k)
    if (found) {
      this.vals[i] = v
      return
    }
    this.keys.splice(i, 0, k)
    this.vals.splice(i, 0, v)
  }
  /** 0x410690 */
  at(k: number): [number, number, number] {
    const n = this.keys.length
    if (n === 0) return [0, 0, 0]
    if (k <= this.keys[0]) return this.vals[0]
    if (this.keys[n - 1] <= k) return this.vals[n - 1]
    const [found, i] = this.find(k)
    if (found) return this.vals[i]
    const k0 = this.keys[i - 1]
    const t = f((k - k0) / (this.keys[i] - k0))
    const a = this.vals[i - 1],
      b = this.vals[i]
    return [f(a[0] + t * (b[0] - a[0])), f((b[1] - a[1]) * t + a[1]), f((b[2] - a[2]) * t + a[2])]
  }
}

type Particle = {
  x: number // +0x00
  y: number // +0x04
  vx: number // +0x08
  vy: number // +0x0c
  g: number // +0x10
  rot: number // +0x18
  flag: boolean // +0x1c
  alive: boolean // +0x1d
  age: number // +0x20
  coords: [number, number, number, number] // +0x24
}

export class Emitter {
  alpha = new Track() // +0x000
  color = new Track() // +0x104
  size = new Track() // +0x208
  flow = new Track() // +0x30c
  angle = new Track() // +0x410
  vel = new Track() // +0x514
  life = 0 // +0x618
  cycle = 0 // +0x61c
  time = 0 // +0x620
  next = 0 // +0x624
  loaded = false // +0x628
  tex: Tex | null = null // +0x62c
  blend = ParticleBlend.Alpha // +0x638
  parts: Particle[] = [] // +0x63c, +0x640
  gravity = 300 // +0x644
  scale = 1 // +0x648
  active = false // +0x64c
  x = 0 // +0x650
  y = 0 // +0x654
  flag = false // +0x65c
  coords: [number, number, number, number][] = [] // +0x660
  flip = false // +0x670
  /** 0x411640 */
  load(l: SList) {
    if (this.loaded) {
      this.tex = null
      this.parts = []
      this.loaded = false
    }
    this.active = true
    this.x = this.y = 0
    this.flag = true
    this.gravity = 300
    for (const t of [this.alpha, this.color, this.size, this.flow, this.angle, this.vel]) t.clear()
    this.life = this.cycle = this.next = this.time = 0
    for (let i = 1; i < l.length; i++) {
      const e = l[i]
      if (!Array.isArray(e) || e.length < 2 || typeof e[0] !== 'string') continue
      const c = new Cur(e)
      const name = e[0].toLowerCase()
      const over = (tr: Track, n: number, life: boolean) => {
        const t = c.num()
        const v: [number, number, number] = [0, 0, 0]
        for (let k = 0; k < n; k++) v[k] = c.num()
        tr.set(Math.trunc(t * 1000), v)
        if (life) {
          if (this.life < t) this.life = t
        } else if (this.cycle < t) this.cycle = t
      }
      if (name === 'alpha') over(this.alpha, 1, true)
      else if (name === 'color') over(this.color, 3, true)
      else if (name === 'size') over(this.size, 1, true)
      else if (name === 'flow') over(this.flow, 1, false)
      else if (name === 'angle') over(this.angle, 2, false)
      else if (name === 'vel') over(this.vel, 2, false)
      else if (name === 'texture') this.setTexture(c.str())
      else if (name === 'coords') this.coords.push([c.num(), c.num(), c.num(), c.num()])
      else if (name === 'blending') {
        const b = c.str()
        if (b === 'add') this.blend = ParticleBlend.Add
        else if (b === 'alpha') this.blend = ParticleBlend.Alpha
        else if (b === 'subtr') this.blend = ParticleBlend.Subtract
      } else if (name === 'max_parts') {
        const n = Math.trunc(c.num())
        this.parts = []
        for (let k = 0; k < n; k++)
          this.parts.push({ x: 0, y: 0, vx: 0, vy: 0, g: 0, rot: 0, flag: false, alive: false, age: 0, coords: [0, 0, 0, 0] })
      } else if (name === 'gravity') this.gravity = c.num()
    }
    if (this.life === 0) this.life = 1
    if (this.cycle === 0) this.cycle = 1
    if (this.coords.length === 0) this.coords.push([0, 0, 1, 1])
    this.loaded = true
  }
  /** 0x4198c0 (0x411160): a texture by its file */
  setTexture(path: string) {
    this.tex = loadedTexture(path)
    if (!this.tex) void texture(path).then(t => (this.tex = t))
  }
  /** 0x410b40 */
  update(dt: number) {
    for (const p of this.parts) {
      if (!p.alive) continue
      if (p.age <= this.life) {
        p.age = f(p.age + dt)
        p.x = f(p.vx * dt + p.x)
        p.y = f(p.vy * dt + p.y)
        p.vy = f(this.gravity * dt * p.g + p.vy)
        p.rot = f((dt * 190) / 180 + p.rot)
      } else p.alive = false
    }
    this.emit(dt)
  }
  /** 0x410840 */
  private emit(dt: number) {
    if (!this.active) return
    const C = Math.trunc(this.cycle * 1000)
    const k = Math.trunc(1000 * this.time) % C
    const interval = f(1 / this.flow.at(k)[0])
    const [lo, hi] = this.vel.at(k)
    const [aLo, aHi] = this.angle.at(k)
    this.time = f(dt + this.time)
    if (!(this.next < this.time)) return
    do {
      const p = this.parts.find(q => !q.alive)
      if (p) {
        p.alive = true
        p.age = 0
        const speed = f(((rand() % 1000) * (hi - lo)) / 1000 + lo)
        const a = f(((rand() % 1000) * (aHi - aLo)) / 1000 + aLo)
        const rad = f((a * 3.1415927410125732) / 180)
        const cs = f(Math.cos(rad)),
          sn = f(Math.sin(rad))
        // (the game's rotation of (speed, 0): speed * cos - 0 * sin, cos * 0 + sin * speed)
        let vx = f(speed * cs)
        p.x = this.x
        p.y = this.y
        if (this.flip) vx = -vx
        p.vx = vx
        p.vy = f(sn * speed)
        p.g = 1
        p.rot = 0
        p.flag = this.flag
        p.coords = this.coords[rand() % this.coords.length]
      }
      this.next = f(this.next + interval)
    } while (this.next < this.time)
  }
  /** 0x410c20 */
  draw() {
    for (const q of this.quads()) rect(q.t, q.sx, q.sy, q.sw, q.sh, q.x, q.y, q.size, q.size, q.rot, q.alpha, q.rgb, q.blend)
  }
  /** its particles' squares as drawn, in order */
  quads() {
    const t = this.tex
    const out: {
      t: Tex | null
      sx: number
      sy: number
      sw: number
      sh: number
      x: number
      y: number
      size: number
      rot: number
      alpha: number
      rgb: number
      blend: 'add' | 'normal'
    }[] = []
    for (const p of this.parts) {
      if (!p.alive) continue
      const k = Math.trunc(p.age * 1000)
      const [r, g, b] = this.color.at(k)
      const size = f(this.scale * this.size.at(k)[0])
      const alpha = this.alpha.at(k)[0]
      const [u0, v0, u1, v1] = p.coords
      const byte = (v: number) => Math.max(0, Math.min(255, Math.trunc(v * 255)))
      const rgb = (byte(r) << 16) | (byte(g) << 8) | byte(b)
      const a = byte(alpha) / 255
      if (size === 0 || a <= 0) continue
      out.push({
        t,
        sx: t ? u0 * t.w : 0,
        sy: t ? v0 * t.h : 0,
        sw: t ? (u1 - u0) * t.w : 0,
        sh: t ? (v1 - v0) * t.h : 0,
        x: f(p.x - 0.5 * size),
        y: f(p.y - 0.5 * size),
        size,
        rot: p.rot,
        alpha: a,
        rgb,
        blend: this.blend === ParticleBlend.Add ? 'add' : 'normal',
      })
    }
    return out
  }
}

/** a .prt file's emitter (0x46aab0 then 0x411640) */
export function loadEmitter(e: Emitter, path: string) {
  e.load(parse(path))
}
