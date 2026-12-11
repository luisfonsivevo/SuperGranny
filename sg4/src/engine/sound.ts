/* Sounds (the sound manager at 0x530304, on BASS).
   - sounds.txt (0x418830): (set name (event sample...)...), of which the "global" set is loaded at the start (the
     characters' sets come with a level). A sample is a word (a file, weight 1) or a list [file weight voice?].
   - Playing an event (0x418d60 then 0x417450): a random one of its samples by weight (rand() % total against the
     running sum); a voice sample (its third number non-zero) is passed over while another voice plays, or always
     while voices are off (DAT_0053033c: off in a level whose first Tutorial is a true tutorial, 0x44bd80), the pick
     made again (ten tries at most). Every event there is (0x418110 adds each to DAT_00530344) counts for "another
     voice plays".
   - A sample plays on three channels at most (BASS_SampleLoad's max 3, BASS_SAMPLE_OVER_POS): a fourth takes the
     one that has played longest. It keeps the channel it last started (+4): "playing" (0x417140, 0x4170d0) is that
     channel's; stopping (0x417070) stops all its channels and forgets it.
   - Music (0x4190d0): a file streamed, looping; a different file than the one playing fades the old one out over three
     seconds (0x417700) and the new one in from silence over three seconds; the same file again does nothing.
   - Volumes (0x416f50, 0x416f70): the player's sound and music volumes (0..1) as BASS's global sample and stream
     volumes. */
import { bytes, has } from '../archive.ts'
import { parse, Cur } from '../sexp.ts'

type Sample = {
  file: string
  weight: number
  voice: boolean
  buf: AudioBuffer | null
  playing: AudioBufferSourceNode[]
  last: AudioBufferSourceNode | null
}
type Event = { samples: Sample[]; total: number }

let ac: AudioContext | null = null
let sfxGain: GainNode, musicGain: GainNode
const events = new Map<string, Event>()
const buffers = new Map<string, Promise<AudioBuffer | null>>()
let sfxVolume = 1,
  musicVolume = 1

/* the sound effects and the music both go through one master gain. While the game's window is not the active one
   (WM_ACTIVATEAPP, 0x401540: the page out of focus or hidden) everything is paused where it is (BASS_Pause, 0x416f30),
   and goes on from there when it is again (BASS_Start, 0x416f40). */
let master: GainNode | null = null
let started = false
const focused = () => !document.hidden && document.hasFocus()
const pauseForFocus = () => {
  if (!ac || !started) return
  if (focused()) void ac.resume()
  else void ac.suspend()
}
for (const ev of ['focus', 'blur']) addEventListener(ev, pauseForFocus)
document.addEventListener('visibilitychange', pauseForFocus)

function context() {
  if (!ac) {
    ac = new AudioContext()
    master = ac.createGain()
    master.connect(ac.destination)
    sfxGain = ac.createGain()
    sfxGain.gain.value = sfxVolume
    sfxGain.connect(master)
    musicGain = ac.createGain()
    musicGain.gain.value = musicVolume
    musicGain.connect(master)
  }
  return ac
}
/** the browser starts audio on the first click or key */
export function resume() {
  const c = context()
  started = true
  if (c.state === 'suspended' && focused()) void c.resume()
  startMusic()
}

function decode(file: string) {
  const key = file.replace(/\\/g, '/').toLowerCase()
  let p = buffers.get(key)
  if (!p) {
    p = has(file)
      ? context()
          .decodeAudioData(bytes(file).slice().buffer as ArrayBuffer)
          .catch(() => null)
      : Promise.resolve(null)
    buffers.set(key, p)
  }
  return p
}

/** 0x418830: a sound set of sounds.txt */
export async function loadSet(file: string, set: string) {
  const root = parse(file)
  const loads: Promise<unknown>[] = []
  for (let i = 1; i < root.length; i++) {
    const s = root[i]
    if (!Array.isArray(s) || typeof s[0] !== 'string' || s[0].toLowerCase() !== 'set') continue
    if (new Cur(s).str() !== set) continue
    for (let k = 2; k < s.length; k++) {
      const e = s[k]
      if (!Array.isArray(e) || typeof e[0] !== 'string') continue
      const ev: Event = { samples: [], total: 0 }
      for (let j = 1; j < e.length; j++) {
        const x = e[j]
        let smp: Sample | null = null
        if (Array.isArray(x)) {
          if (!x.length) continue
          const c = new Cur(x)
          const f = c.str()
          const weight = Math.trunc(c.num())
          const voice = c.more() ? Math.trunc(c.num()) !== 0 : false
          smp = { file: f, weight, voice, buf: null, playing: [], last: null }
        } else if (typeof x === 'string') smp = { file: x, weight: 1, voice: false, buf: null, playing: [], last: null }
        if (!smp) continue
        const sm = smp
        loads.push(decode(sm.file).then(b => (sm.buf = b)))
        ev.samples.push(sm)
        ev.total += sm.weight
      }
      events.set(e[0], ev)
      all.add(ev)
    }
  }
  await Promise.all(loads)
}

/** an object's own event (UISound's): one sample added (0x4183f0) */
export function ownEvent(): Event {
  const ev = { samples: [], total: 0 }
  all.add(ev)
  return ev
}
export function addSample(ev: Event, file: string, weight: number, voice = false) {
  const sm: Sample = { file, weight, voice, buf: null, playing: [], last: null }
  ev.samples.push(sm)
  ev.total += weight
  return decode(file).then(b => (sm.buf = b))
}
export type { Event as SoundEvent }

/** MSVC's rand() */
let seed = 1
export function rand() {
  seed = (Math.imul(seed, 214013) + 2531011) >>> 0
  return (seed >>> 16) & 0x7fff
}
export const srand = (s: number) => (seed = s >>> 0)

/** every event (DAT_00530344) */
const all = new Set<Event>()
/** DAT_0053033c: voice samples may play */
export const voices = { on: true }
/** 0x417140: its last channel playing */
const samplePlaying = (s: Sample) => !!s.last && s.playing.includes(s.last)
/** 0x4172f0: a voice sample of any event playing */
const voicePlaying = () => {
  for (const e of all) for (const s of e.samples) if (s.voice && samplePlaying(s)) return true
  return false
}

/** 0x418d60: an event's sound */
export function play(name: string, loop = false) {
  const ev = events.get(name)
  if (ev) playEvent(ev, loop)
}
/** 0x418e30 (0x417070): an event's sounds stopped */
export function stop(name: string) {
  const ev = events.get(name)
  if (ev) stopEvent(ev)
}
export function stopEvent(ev: Event) {
  for (const s of ev.samples) {
    s.last = null
    for (const n of s.playing.splice(0))
      try {
        n.stop()
      } catch {
        /* not started */
      }
  }
}
/** 0x418ef0 (0x4170d0): one of an event's sounds is playing */
export function isPlaying(name: string) {
  const ev = events.get(name)
  return !!ev && eventPlaying(ev)
}
export const eventPlaying = (ev: Event) => ev.samples.some(samplePlaying)
/** 0x417450 */
export function playEvent(ev: Event, loop = false) {
  if (!ev.samples.length || !ac) return
  for (let tries = 0; tries < 10; tries++) {
    const r = rand() % ev.total
    let sum = 0
    for (const s of ev.samples) {
      sum += s.weight
      if (r < sum) {
        if (s.voice && (!voices.on || voicePlaying())) break
        if (s.buf) {
          // a fourth channel: the one that has played longest is taken
          if (s.playing.length >= 3) {
            const old = s.playing.shift()!
            old.onended = null
            try {
              old.stop()
            } catch {
              /* not started */
            }
          }
          const n = ac.createBufferSource()
          n.buffer = s.buf
          n.loop = loop
          n.connect(sfxGain)
          s.playing.push(n)
          s.last = n
          n.onended = () => {
            const i = s.playing.indexOf(n)
            if (i >= 0) s.playing.splice(i, 1)
          }
          n.start()
        }
        return
      }
    }
  }
}

let musicFile = ''
let musicNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null
/** 0x4190d0 */
export function music(file: string) {
  if (file === musicFile) return
  stopMusic()
  musicFile = file
  startMusic()
}
/* audio only runs once the page has had a click or a key: the music asked for before then starts then */
function startMusic() {
  const c = ac,
    file = musicFile
  if (!c || !file || musicNode) return
  musicNode = { src: c.createBufferSource(), gain: c.createGain() }
  const node = musicNode
  decode(file).then(b => {
    if (!b || musicNode !== node) return
    node.src.buffer = b
    node.src.loop = true
    node.gain.gain.setValueAtTime(0, c.currentTime)
    node.gain.gain.linearRampToValueAtTime(1, c.currentTime + 3)
    node.src.connect(node.gain).connect(musicGain)
    node.src.start()
  })
}
/** 0x417700 */
export function stopMusic() {
  musicFile = ''
  if (musicNode && ac) {
    const { src, gain } = musicNode
    gain.gain.cancelScheduledValues(ac.currentTime)
    gain.gain.setValueAtTime(gain.gain.value, ac.currentTime)
    gain.gain.linearRampToValueAtTime(0, ac.currentTime + 3)
    if (src.buffer) src.stop(ac.currentTime + 3)
  }
  musicNode = null
}

/** 0x416f50 / 0x416f70 */
export function setVolumes(sfx: number, mus: number) {
  sfxVolume = sfx
  musicVolume = mus
  if (ac) {
    sfxGain.gain.value = sfx
    musicGain.gain.value = mus
  }
}
