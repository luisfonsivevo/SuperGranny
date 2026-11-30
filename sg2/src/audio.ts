/* Music and sounds, decoded from the archive. Browsers only start audio after a user gesture, so a track asked for
   before the first click or key press starts then. */
import { bytes, has, text } from './archive.ts'
import { parseXml, at, child } from './xml.ts'

/* Everything plays through Web Audio, decoded straight from the archive's bytes: no <audio> element and no URL,
   which sandboxed previewers may block for media. The context starts suspended and resumes on the first click or key. */
let ctx: AudioContext | null = null
/* not the game's: every sound goes through one master gain (out()), silent while the page is out of focus (another
   window or tab in front) and back on when it returns */
let master: GainNode | null = null
const focused = () => !document.hidden && document.hasFocus()
const muteForFocus = () => {
  if (master) master.gain.value = focused() ? 1 : 0
}
for (const ev of ['focus', 'blur']) addEventListener(ev, muteForFocus)
document.addEventListener('visibilitychange', muteForFocus)
const ac = () => {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.connect(ctx.destination)
    muteForFocus()
  }
  return ctx
}
/** where every sound is connected: the master gain */
const out = () => (ac(), master!)
for (const ev of ['pointerdown', 'keydown'])
  addEventListener(
    ev,
    () => {
      void ac().resume()
    },
    { capture: true },
  )

const buffers = new Map<string, Promise<AudioBuffer | null>>()
function decode(path: string) {
  let b = buffers.get(path)
  if (!b) {
    b = ac()
      .decodeAudioData(bytes(path).slice().buffer)
      .catch(() => null)
    buffers.set(path, b)
  }
  return b
}

/* ---- the music (app+0x90, 0x458e30 / 0x458f60): one track playing and the ones it replaced fading out. Each track's
   volume is 0..255 (FSOUND's), the music volume (+0) a 0..1 float. A new track starts at 0 and rises, each frame, by
   rate * volume * dt up to volume * 255 (above that it is set to it at once); the replaced ones fall by the same amount
   with the new track's rate, and stop below 0. The game's tracks and the looped UIMusic rise at 5 a tick, a UIMusic
   that does not loop at 100000 (at once). */
type Track = { src: AudioBufferSourceNode | null; gain: GainNode; vol: number; stopped: boolean }
let current = '' // +0x1c
let playing: Track | null = null // +0x14
const fading: Track[] = [] // +4
let rate = 0 // +0x10
let musicF = Math.fround(128 / 255) // +0
const stopTrack = (t: Track) => {
  t.stopped = true
  try {
    t.src?.stop()
  } catch {
    /* ended */
  }
}
/** 0x4555e0: set from 0..255 (times 1/255), clamped to 0..1 */
export function setMusic(n: number) {
  musicF = Math.fround(Math.min(1, Math.max(0, n / 255)))
}
/** 0x455640: ftol(volume * 255) */
export function getMusic() {
  return Math.trunc(Math.fround(musicF * 255))
}
export const volumes = { sfx: 0.75, voice: 1 } // DAT_004a1174 / DAT_004a1170
/** 0x458e30: UIMusic / the level track: the same file keeps playing; another replaces it, the old one fading out */
export function music(path: string, loop = true, fade = 5) {
  if (current === path) return
  current = path
  if (playing) fading.push(playing)
  playing = null
  rate = fade
  if (!has(path)) return
  const gain = ac().createGain()
  gain.gain.value = 0
  gain.connect(out())
  const t: Track = { src: null, gain, vol: 0, stopped: false }
  playing = t
  decode(path).then(buf => {
    if (!buf || t.stopped) return
    const s = ac().createBufferSource()
    s.buffer = buf
    s.loop = loop
    s.connect(gain)
    s.start()
    t.src = s
  })
}
/** 0x458f60, each frame (dt at most 10): the track up to its volume, the replaced ones down and out */
export function musicTick(dt: number) {
  const step = Math.fround(rate * musicF * dt)
  if (playing) {
    const max = Math.fround(musicF * 255)
    playing.vol = Math.fround(step + playing.vol) <= max ? Math.fround(playing.vol + step) : max
    playing.gain.gain.value = Math.trunc(playing.vol) / 255
  }
  for (let i = 0; i < fading.length; i++) {
    const t = fading[i]
    if (0 <= Math.fround(t.vol - step)) {
      t.vol = Math.fround(t.vol - step)
      t.gain.gain.value = Math.trunc(t.vol) / 255
    } else {
      stopTrack(t)
      fading.splice(i--, 1)
    }
  }
}

/* ---- sound effects: overlapping one-shots ---- */
export function sfx(path: string, volume = volumes.sfx) {
  if (!has(path)) return
  decode(path).then(buf => {
    if (!buf) return
    const s = ac().createBufferSource(),
      g = ac().createGain()
    g.gain.value = volume
    s.buffer = buf
    s.connect(g).connect(out())
    s.start()
  })
}

/** ui.txt <mouseover>/<activate> -> sfx.txt <menu> files: selecting and pressing a menu item */
export function menuSound(which: 'mouseover' | 'activate') {
  const f = child(at(parseXml(text('assets/xml/sfx.txt')), 'sfx/menu'), which)?.attrs.file
  if (f) sfx(f)
}
/** UISlider's <checksound> (its draw, 0x43f3e0): the slider's own channel is stopped and the sound restarted at the slider's value */
const checks = new Map<string, AudioBufferSourceNode>()
export function checkSound(file: string, volume: number) {
  if (!has(file)) return
  try {
    checks.get(file)?.stop()
  } catch {
    /* ended */
  }
  checks.delete(file)
  decode(file).then(buf => {
    if (!buf) return
    const s = ac().createBufferSource(),
      g = ac().createGain()
    g.gain.value = volume
    s.buffer = buf
    s.connect(g).connect(out())
    s.start()
    checks.set(file, s)
  })
}

/* ---- channels: a one-shot that can be asked whether it is still playing (FUN_00429910) ---- */
export type Channel = { playing: boolean; stop(): void }
/** plays a file on its own channel at a volume (0..1) */
export function play(path: string, volume: number): Channel {
  const ch: Channel & { src: AudioBufferSourceNode | null; stopped: boolean } = {
    playing: true,
    src: null,
    stopped: false,
    stop() {
      this.stopped = true
      this.playing = false
      try {
        this.src?.stop()
      } catch {
        /* ended */
      }
    },
  }
  if (!has(path)) {
    ch.playing = false
    return ch
  }
  decode(path).then(buf => {
    if (!buf || ch.stopped) {
      ch.playing = false
      return
    }
    const s = ac().createBufferSource(),
      g = ac().createGain()
    g.gain.value = volume
    s.buffer = buf
    s.connect(g).connect(out())
    s.onended = () => {
      ch.playing = false
    }
    s.start()
    ch.src = s
  })
  return ch
}
