/* Animators (0x404550): an object's art (its <art_left> or <art_right> pictures), its animations by name, and its sounds by
   name (the object's sfx.txt set). Animation parse 0x4041e0, frame parse 0x403eb0, play 0x4048a0, advance 0x4044c0, draw
   0x404410; sound lists 0x4484a0, an entry 0x448250, play 0x448590. */
import type { Img, Recipe } from '../archive.ts'
import { image, imageNow } from '../archive.ts'
import { val } from '../db.ts'
import type { XNode } from '../xml.ts'
import { play, volumes, type Channel } from '../audio.ts'
import { rand } from './float.ts'
import { PlayMode, SoundKind } from './codes.ts'

type Frame = { img: Img; sx: number; sy: number; sw: number; sh: number; ax: number; ay: number; dur: number }

/* 0x403eb0: "n:t" is cell n of 32 x 32 cells, 64 to a picture (8 a row), anchored at (16, 32); "(x,y,w,h,ax,ay):t" is
   picture x / 256 at (x % 256, y), anchored at (ax, ay), with ax taken from the right for the left-facing art */
function parseFrame(tok: string, arts: Img[], left: boolean): Frame {
  if (!tok.startsWith('(')) {
    const [ns, ts] = tok.split(':')
    const n = parseInt(ns, 10)
    const c = n % 64
    return {
      img: arts[Math.trunc(n / 64)],
      sx: (c % 8) << 5,
      sy: Math.trunc(c / 8) << 5,
      sw: 32,
      sh: 32,
      ax: 16,
      ay: 32,
      dur: Math.fround(parseFloat(ts)),
    }
  }
  const p = tok
    .split(/[(),:]+/)
    .filter(Boolean)
    .map(Number)
  const [x, y, w, h, , ay] = p
  let ax = p[4]
  if (left) ax = w - ax
  return { img: arts[Math.trunc(x / 256)], sx: x % 256, sy: y, sw: w, sh: h, ax, ay, dur: Math.fround(p[6]) }
}

class Animation {
  frames: Frame[]
  frame = 0 // +0x20
  timer = 0 // +0x24
  owner: Animator | null = null // +0x18: the animator whose sound replays each time it loops
  constructor(list: string, arts: Img[], left: boolean) {
    this.frames = list
      .trim()
      .split(/\s+/)
      .map(t => parseFrame(t, arts, left))
    this.timer = this.frames[0].dur
  }
}

/* ---- sounds ---- */
type Entry = { kind: SoundKind; file: string }
/** the voice lines already spoken in this level (DAT_004a96f8; emptied as a level loads, 0x448740) */
export const spoken = new Set<string>()
/** the voice playing (DAT_004a96f0), and the tutorial's narration (DAT_004a9710) */
export const voice: { now: Channel | null; tutorial: Channel | null; inTutorial: boolean } = {
  now: null,
  tutorial: null,
  inTutorial: false,
}
export class SoundList {
  private list: Entry[]
  constructor(n: XNode) {
    this.list = n.kids.map(k => {
      const t = val(k, 'type') ?? ''
      return { kind: t === 'sfx' ? SoundKind.Sfx : t === 'music' ? SoundKind.Music : SoundKind.Voice, file: val(k, 'file') ?? '' }
    })
  }
  /** 0x448590: entry `at`, or (at < 0) a random one (rand() % count); a voice line is picked again at random (up to 10
      times) while it may not play: while a voice is playing, while the tutorial's narration is (in a tutorial), when the
      line was already spoken this level, and in a tutorial at all; it is dropped if the last pick still may not */
  play(at = -1) {
    const n = this.list.length
    if (!n) return
    const pick = () => this.list[rand() % n]
    const tut = voice.inTutorial
    const blocked = () => (tut && !!voice.tutorial?.playing) || !!voice.now?.playing || spoken.has(e.file) || tut
    let e = at < 0 ? pick() : this.list[at]
    for (let i = 0; e.kind === SoundKind.Voice && blocked() && i < 10; i++) e = pick()
    if (e.kind === SoundKind.Voice && blocked()) return
    if (e.kind === SoundKind.Sfx) play(e.file, volumes.sfx)
    else if (e.kind === SoundKind.Voice) {
      voice.now = play(e.file, volumes.voice)
      spoken.add(e.file)
    } else play(e.file, 1)
  }
}

export class Animator {
  private anims = new Map<string, Animation>()
  private sounds = new Map<string, SoundList>()
  cur: Animation | null = null // +0x28
  sound: SoundList | null = null // +0x2c
  name = ''
  private constructor() {}
  /** 0x404550: `art` its pictures, `anims` its <animations>, `sfx` its sound set (or null); `left`: anchors from the right */
  static async make(art: XNode, anims: XNode, sfx: XNode | null, left: boolean) {
    await Animator.load(art)
    return Animator.makeNow(art, anims, sfx, left)
  }
  /** its pictures loaded, so makeNow can be used during play */
  static async load(art: XNode) {
    await Promise.all(Animator.recipes(art).map(image))
  }
  private static recipes(art: XNode) {
    const out: Recipe[] = []
    for (const k of art.kids) {
      const b = val(k, 'bitmap')
      if (!b) continue
      const am = val(k, 'alphamap')
      out.push(am ? { b, a: am } : { b })
    }
    return out
  }
  /** the same, its pictures loaded beforehand (Animator.load) */
  static makeNow(art: XNode, anims: XNode, sfx: XNode | null, left: boolean) {
    const a = new Animator()
    const imgs: Img[] = Animator.recipes(art).map(imageNow)
    for (const k of anims.kids) {
      const an = new Animation(k.text, imgs, left)
      a.anims.set(k.tag, an)
      if (!a.cur) a.cur = an
    }
    for (const k of sfx?.kids ?? []) a.sounds.set(k.tag, new SoundList(k))
    return a
  }
  /** 0x4048a0: `mode` says when its sound plays; `at`: which entry of the sound
      list (-1: a random one) */
  play(name: string, mode: PlayMode = PlayMode.Once, at = -1) {
    const an = this.anims.get(name) ?? null
    this.cur = an
    this.name = name
    if (an) {
      an.owner = mode === PlayMode.Loop ? this : null
      an.frame = 0
      an.timer = an.frames[0].dur
    }
    if (mode === PlayMode.Silent) this.sound = null
    else {
      this.sound = this.sounds.get(name) ?? null
      this.sound?.play(at)
    }
    return an
  }
  /** 0x404870: a sound of the set by name (a random entry) */
  sfx(name: string) {
    this.sounds.get(name)?.play()
  }
  /** 0x4044c0: false once a non-looping animation has passed its last frame */
  advance(dt: number, loop: boolean): boolean {
    const a = this.cur
    if (!a) return true
    let ok = true
    a.timer = Math.fround(a.timer - dt)
    while (a.timer < 0) {
      a.frame++
      if (!loop) {
        if (a.frames.length <= a.frame) {
          ok = false
          a.frame = a.frames.length - 1
        }
      } else {
        if (a.frames.length <= a.frame && a.owner?.sound) a.owner.sound.play()
        a.frame %= a.frames.length
      }
      a.timer = Math.fround(a.frames[a.frame].dur + a.timer)
    }
    return ok
  }
  /** 0x404410: the frame at (x - ax, y - ay) */
  draw(g: CanvasRenderingContext2D, x: number, y: number) {
    const a = this.cur
    if (!a) return
    const f = a.frames[a.frame]
    g.drawImage(f.img.el, f.sx, f.sy, f.sw, f.sh, x - f.ax, y - f.ay, f.sw, f.sh)
  }
  /** the current animation's length in ticks (+0x1c) */
  get length() {
    return this.cur ? this.cur.frames.reduce((s, f) => Math.fround(s + f.dur), 0) : 0
  }
}
