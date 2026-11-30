/* Animation files (.ani, read by 0x47b880) and their playback (0x4768d0).
   An .ani file is a list of animations by name:
   - (emptyAnim name): no frames
   - (defaultFile file w h): the image and cell size for the framedAnims after it that name none
   - (fileAnim name (fps n) (frame file x y w h px py)...): each frame a rectangle of its own image, pivot (px, py)
   - (framedAnim name [file w h] (fps n) (frames ...) (shift x y)): cells of one image; a frame is a cell index (rows of
     image width / w cells, left to right) with its pivot at the cell's centre, or (x y w h px py); shift sets every
     frame's pivot
   fps defaults to 30. Playback: time += dt; the frame is round(fps * time); past the last frame a looping animation
   starts over, any other goes back to the animation it came from. */
import { parse, Cur, head, type SList } from '../sexp.ts'
import { loadedTexture, texture, type Tex } from './gfx.ts'

export type Frame = { tex: Tex | null; sx: number; sy: number; w: number; h: number; px: number; py: number }
export type Anim = { name: string; fps: number; frames: Frame[] }
export type AnimSet = { file: string; anims: Map<string, Anim>; list: Anim[] }

const sets = new Map<string, Promise<AnimSet>>()
const ready = new Map<string, AnimSet>()

/** an .ani file, its textures loaded */
export function animSet(file: string): Promise<AnimSet> {
  const key = file.replace(/\\/g, '/').toLowerCase()
  let p = sets.get(key)
  if (!p) {
    p = load(file).then(s => (ready.set(key, s), s))
    sets.set(key, p)
  }
  return p
}
/** an .ani file already loaded (animSet awaited before) */
export const loadedSet = (file: string) => ready.get(file.replace(/\\/g, '/').toLowerCase()) ?? null

async function load(file: string): Promise<AnimSet> {
  const root = parse(file)
  const set: AnimSet = { file, anims: new Map(), list: [] }
  const files = new Set<string>()
  let defFile = '',
    defW = 0,
    defH = 0
  // the textures first (the frames' cell arithmetic needs their sizes)
  for (let i = 1; i < root.length; i++) {
    const l = root[i]
    if (!Array.isArray(l)) continue
    const h = head(l).toLowerCase()
    if (h === 'defaultfile') files.add(String(l[1]))
    else if (h === 'framedanim' && typeof l[2] === 'string') files.add(l[2])
    else if (h === 'fileanim')
      for (const f of l) if (Array.isArray(f) && head(f).toLowerCase() === 'frame') files.add(String(f[1]))
  }
  await Promise.all([...files].map(texture))
  const add = (a: Anim) => {
    set.anims.set(a.name, a)
    set.list.push(a)
  }
  for (let i = 1; i < root.length; i++) {
    const l = root[i]
    if (!Array.isArray(l)) continue
    const c = new Cur(l)
    const h = head(l).toLowerCase()
    if (h === 'emptyanim') add({ name: c.str(), fps: 30, frames: [] })
    else if (h === 'defaultfile') {
      defFile = c.str()
      defW = c.num()
      defH = c.num()
    } else if (h === 'fileanim') {
      const a: Anim = { name: c.str(), fps: 30, frames: [] }
      for (let k = 2; k < l.length; k++) {
        const s = l[k]
        if (!Array.isArray(s)) continue
        const sc = new Cur(s)
        const sh = head(s).toLowerCase()
        if (sh === 'fps') a.fps = sc.num()
        else if (sh === 'frame') {
          const tex = loadedTexture(sc.str())
          const x = sc.num(),
            y = sc.num(),
            w = sc.num(),
            fh = sc.num(),
            px = sc.num(),
            py = sc.num()
          a.frames.push({ tex, sx: x, sy: y, w, h: fh, px, py })
        }
      }
      add(a)
    } else if (h === 'framedanim') {
      const a: Anim = { name: c.str(), fps: 30, frames: [] }
      let f = defFile,
        cw = defW,
        ch = defH
      if (c.nextIsWord()) {
        f = c.str()
        cw = c.num()
        ch = c.num()
      }
      const tex = loadedTexture(f)
      let shift: [number, number] | null = null
      for (let k = c.i + 1; k < l.length; k++) {
        const s = l[k]
        if (!Array.isArray(s)) continue
        const sh = head(s).toLowerCase()
        if (sh === 'fps') a.fps = new Cur(s).num()
        else if (sh === 'shift') {
          const sc = new Cur(s)
          shift = [sc.num(), sc.num()]
        } else if (sh === 'frames') frames(s, tex, cw, ch, a.frames)
      }
      if (shift) for (const fr of a.frames) [fr.px, fr.py] = shift
      add(a)
    }
  }
  return set
}

/** (frames n n ...) or (frames (x y w h px py) ...) */
function frames(s: SList, tex: Tex | null, cw: number, ch: number, out: Frame[]) {
  const cols = tex && cw ? Math.trunc(tex.w / cw) : 0
  for (let k = 1; k < s.length; k++) {
    const v = s[k]
    if (Array.isArray(v)) {
      const c = new Cur(v, -1)
      const x = c.num(false),
        y = c.num(),
        w = c.num(),
        h = c.num(),
        px = c.num(),
        py = c.num()
      out.push({ tex, sx: x, sy: y, w, h, px, py })
    } else if (typeof v === 'string') {
      const n = Math.trunc(parseFloat(v)) || 0
      const row = cols ? Math.trunc(n / cols) : 0,
        col = cols ? n % cols : 0
      out.push({ tex, sx: col * cw, sy: row * ch, w: cw, h: ch, px: cw * 0.5, py: ch * 0.5 })
    }
  }
}

/** A playing animation (the sprite's player, at the chunk's +0x4c): the current animation, its time and frame, and
    the one to go back to when a non-looping one ends. */
export class Player {
  set: AnimSet | null = null
  cur = 0 // +0x00: the animation's index
  back = 0 // +0x04: the one to go back to (0x4767f0 names it)
  backName = '' // +0x08
  name = '' // +0x24: the name it was played by
  time = 0 // +0x40
  frame = 0 // +0x44
  loop = true // +0x48 (the constructor 0x475de0 sets it)
  goBack = false // +0x49: a non-looping animation, ended, goes back to `back` (else it stays ended, unseen)
  wrapped = false // +0x4a: it started over this update
  finished = false // +0x4b
  /** 0x47b880 then 0x475010: a new animation file, at its first animation */
  setFile(set: AnimSet) {
    this.set = set
    this.start(0)
  }
  /** 0x475010 */
  start(i: number) {
    this.time = 0
    this.frame = 0
    this.finished = false
    this.cur = i
  }
  anim(): Anim | undefined {
    return this.set?.list[this.cur]
  }
  /** 0x4767f0: the animation to go back to when a non-looping one ends */
  setBack(name: string) {
    const a = this.set?.anims.get(name)
    if (!a) return false
    this.back = this.set!.list.indexOf(a)
    this.backName = name
    return true
  }
  /** 0x476870 (0x4761b0): plays the animation `name`; false when the file has none of that name */
  play(name: string, loop = true, goBack = false) {
    if (!this.set || !this.set.list.length) {
      this.cur = 0
      return false
    }
    const a = this.set.anims.get(name)
    if (!a) {
      this.loop = loop
      return false
    }
    const i = this.set.list.indexOf(a)
    // the same animation again only restarts once it has ended or just started over
    if (i !== this.cur || (!this.loop && this.finished) || this.wrapped) {
      this.time = 0
      this.frame = 0
      this.cur = i
      this.finished = false
    }
    this.name = name
    this.goBack = goBack
    this.loop = loop
    return true
  }
  /** 0x475030: a non-looping animation has ended */
  ended() {
    return !this.loop && this.finished
  }
  /** 0x4768d0 */
  update(dt: number) {
    this.wrapped = false
    const a = this.anim()
    if (!a) return
    this.time = Math.fround(this.time + dt)
    this.frame = roundEven(a.fps * this.time)
    if (this.frame >= a.frames.length) {
      if (this.loop) {
        this.frame = 0
        this.time = 0
        this.finished = false
        this.wrapped = true
        return
      }
      if (!this.goBack) {
        this.finished = true
        return
      }
      this.time = 0
      this.frame = 0
      this.cur = this.back
      this.name = this.backName
      this.finished = false
    }
  }
  /** the frame to draw, if any (0x475510: a looping animation, or one not yet finished) */
  current(): Frame | undefined {
    if (!this.loop && this.finished) return undefined
    return this.anim()?.frames[this.frame]
  }
}

/** the FPU's default rounding (fistp): to nearest, ties to even */
export function roundEven(x: number) {
  const r = Math.round(x)
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r
}
