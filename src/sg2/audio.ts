/* Music and sounds, decoded from the archive. Browsers only start audio after a user gesture, so a track asked for
   before the first click or key press starts then. */
import { bytes, has, text } from './archive.ts'
import { parseXml, at, child } from './xml.ts'

/* Everything plays through Web Audio, decoded straight from the archive's bytes: no <audio> element and no URL,
   which sandboxed previewers may block for media. The context starts suspended and resumes on the first click or key. */
let ctx: AudioContext | null = null
const ac = () => (ctx ??= new AudioContext())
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

let current = '',
  track: AudioBufferSourceNode | null = null,
  gen = 0
/* the music volume (app+0x90 -> a 0..1 float; the game reads and sets it as 0..255) */
let musicGain: GainNode | null = null
let musicF = Math.fround(128 / 255)
const mg = () => {
  if (!musicGain) {
    musicGain = ac().createGain()
    musicGain.gain.value = musicF
    musicGain.connect(ac().destination)
  }
  return musicGain
}
/** 0x4555e0: set from 0..255 (times 1/255), clamped to 0..1 */
export function setMusic(n: number) {
  musicF = Math.fround(Math.min(1, Math.max(0, n / 255)))
  if (musicGain) musicGain.gain.value = musicF
}
/** 0x455640: ftol(volume * 255) */
export function getMusic() {
  return Math.trunc(Math.fround(musicF * 255))
}
export const volumes = { sfx: 0.75, voice: 1 } // DAT_004a1174 / DAT_004a1170
/** UIMusic / the level track: the same file keeps playing; another replaces it */
export function music(path: string, loop = true) {
  if (!has(path) || current === path) return
  current = path
  const my = ++gen
  track?.stop()
  track = null
  decode(path).then(buf => {
    if (!buf || my !== gen) return
    const s = ac().createBufferSource()
    s.buffer = buf
    s.loop = loop
    s.connect(mg())
    s.start()
    track = s
  })
}
export function stopMusic() {
  current = ''
  gen++
  track?.stop()
  track = null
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
    s.connect(g).connect(ac().destination)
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
    s.connect(g).connect(ac().destination)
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
    s.connect(g).connect(ac().destination)
    s.onended = () => {
      ch.playing = false
    }
    s.start()
    ch.src = s
  })
  return ch
}
