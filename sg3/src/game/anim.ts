/* Animation sets, ported from prog.exe:
   0x403f90 set constructor (art list + animation table), 0x4039b0 animation parse, 0x403330 frame parse,
   0x4038e0 play, 0x403b50 advance, 0x4037a0 draw. */
import { single, rand } from './float.ts'
import { playTable } from '../audio.ts'

export type { Img } from '../archive.ts'
import type { Img } from '../archive.ts'

export type Frame = {
  img: Img
  sx: number
  sy: number
  sw: number
  sh: number
  ax: number
  ay: number // anchor (+0x10/+0x14), already mirrored for flipped sets
  dur: number // ticks (float)
}

class Animation {
  frames: Frame[] = []
  frame = 0 // +0x20
  timer = 0 // +0x24
  constructor(readonly name: string) {}
}

/** 0x403330: "N:T" counts 32x32 cells across the set's images in order; "(x,y,w,h,ax,ay):T" is explicit with image = x/256. */
function parseFrame(tok: string, arts: Img[], flip: boolean): Frame {
  if (!tok.includes('(')) {
    const [ns, ts] = tok.split(':')
    const n = parseInt(ns, 10)
    const dur = single(parseFloat(ts))
    let img = arts[0],
      acc = 0,
      i = 0,
      perRow = 1,
      cells = 0
    if (n >= 0) {
      for (;;) {
        img = arts[i]
        perRow = img.w >> 5
        cells = (img.h >> 5) * perRow
        acc += cells
        i++
        if (n < acc) break
      }
    }
    const local = n + (cells - acc)
    return { img, sx: (local % perRow) << 5, sy: ((local / perRow) | 0) << 5, sw: 32, sh: 32, ax: 16, ay: 32, dur }
  }
  const p = tok
    .split(/[(),:]+/)
    .filter(Boolean)
    .map(Number)
  let [x, y, w, h, ax, ay, dur] = p
  if (flip) ax = w - ax
  const img = arts[(x / 256) | 0]
  return { img, sx: x % 256, sy: y, sw: w, sh: h, ax, ay, dur: single(dur) }
}

export class AnimSet {
  private anims = new Map<string, Animation>()
  cur: Animation | null = null // +0x28
  /** the object's sfx.txt set (+0x14): play(name) also plays that set's entry of the same name */
  sound?: string
  constructor(table: Record<string, string>, arts: Img[], flip = false, sound?: string) {
    this.sound = sound
    for (const [name, list] of Object.entries(table)) {
      const a = new Animation(name)
      for (const tok of list.trim().split(/\s+/)) a.frames.push(parseFrame(tok, arts, flip))
      a.timer = a.frames[0].dur
      this.anims.set(name, a)
    }
  }
  /** 0x4038e0: select by name, rewind to frame 0 with its duration; with `sound` also its sound set's entry (index `idx`,
      -1 = a random one) */
  play(name: string, sound = true, idx = -1) {
    const a = this.anims.get(name) ?? null
    this.cur = a
    if (a) {
      a.frame = 0
      a.timer = a.frames[0].dur
    }
    if (sound && this.sound) playTable(this.sound, name, rand, idx)
    return a
  }
  /** Total length in ticks (+0x1c of the animation). */
  length() {
    return this.cur ? this.cur.frames.reduce((s, fr) => single(s + fr.dur), 0) : 0
  }
  /** 0x403b50: returns false once a non-looping animation has passed its last frame. */
  advance(dt: number, loop: boolean): boolean {
    const a = this.cur
    if (!a) return true
    let ok = true
    a.timer = single(a.timer - dt)
    while (a.timer < 0) {
      a.frame++
      if (!loop) {
        if (a.frames.length <= a.frame) {
          a.frame = a.frames.length - 1
          ok = false
        }
      } else a.frame %= a.frames.length
      a.timer = single(a.frames[a.frame].dur + a.timer)
    }
    return ok
  }
  /** the frame showing, if any */
  frame(): Frame | null {
    const a = this.cur
    return a ? a.frames[a.frame] : null
  }
  /** 0x4037a0: blit the current frame at (x - ax, y - ay). */
  draw(g: CanvasRenderingContext2D, x: number, y: number) {
    const a = this.cur
    if (!a) return
    const fr = a.frames[a.frame]
    g.drawImage(fr.img.el, fr.sx, fr.sy, fr.sw, fr.sh, x - fr.ax, y - fr.ay, fr.sw, fr.sh)
  }
}
