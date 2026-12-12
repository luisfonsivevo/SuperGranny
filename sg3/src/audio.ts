/* Music and sounds, decoded from the archive. Browsers only start audio after a user gesture, so a track asked for
   before the first click or key press starts then. */
import { bytes, has, text } from './archive.ts'
import { parseXml, at, child, textOf, type XNode } from './xml.ts'
import { pages } from './ui.ts'
import { node as dbNode } from './db.ts'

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

/* ---- the music (0x4ef7d8+0x94, 0x4814a0 / 0x480de0): one track playing and the ones it replaced fading out. Each
   track's volume is 0..255 (FSOUND's), the music volume (+0) a 0..1 float. A new track starts at 0 and rises, each frame,
   by rate * volume * dt up to volume * 255 (above that it is set to it at once); the replaced ones fall by the same
   amount with the new track's rate, and stop below 0. The game's tracks and the looped UIMusic rise at 5 a tick, a
   UIMusic that does not loop at 100000 (at once). */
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
/** 0x47d380: set from 0..255 (times 1/255), clamped to 0..1 */
export function setMusic(n: number) {
  musicF = Math.fround(Math.min(1, Math.max(0, n / 255)))
}
/** 0x47d3d0: ftol(volume * 255) */
export function getMusic() {
  return Math.trunc(Math.fround(musicF * 255))
}
export const volumes = { sfx: 0.75, voice: 1 } // 0x4ef7ec / 0x4ef7e8
/** 0x4814a0: UIMusic / the level track: the same file keeps playing; another replaces it, the old one fading out */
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
/** 0x480de0, each frame (dt at most 2): the track up to its volume, the replaced ones down and out */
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

/* the framework's frame (0x4816d0, "ProcessNextFrame") runs the fades whatever is on the screen: dt is the time since the
   last frame in ticks (ms / 33.333), averaged with the last frame's, and at most 2 for the fades */
let fadeDt = 1,
  fadeLast = 0
const fadeFrame = (now: number) => {
  if (fadeLast) fadeDt = Math.fround(((now - fadeLast) / 33.333333 + fadeDt) * 0.5)
  fadeLast = now
  musicTick(fadeDt <= 2 ? fadeDt : 2)
  requestAnimationFrame(fadeFrame)
}
requestAnimationFrame(fadeFrame)

/* ---- which page plays what: the page's UIMusic (its own, or one inherited through _extends) ---- */
export function musicForPage(name: string) {
  const m = pages[name]?.find(it => it.cls === 'UIMusic')
  if (m?.file) music(m.file, m.loop ?? true, (m.loop ?? true) ? 5 : 100000) // 0x45c120: a looped track fades in, another starts at once
}

/** Game load (0x4155xx): <music> of the map indexes game.txt's <music> tracks; bonus levels play <bonustrack> */
let game: XNode | null = null
export function levelMusic(index: number, bonus: boolean) {
  const g = at((game ??= parseXml(text('assets/xml/game.txt'))), 'game')
  const file = bonus ? textOf(child(g, 'bonustrack')) : textOf(child(g, 'music')?.kids[index])
  if (file) music(file, true)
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

/* ---- sfx.txt tables (0x470cxx / 0x471290) ----
   <set><anim><sfx type="voice|sfx" file volume weight/>...</anim></set>: playing an animation by name plays its entry, picked
   by rand() % (sum of weights) (weight defaults to 1). A voice line cannot play while another voice is playing, if it already
   played in this level, or in a tutorial (the tips' voiceovers speak there): the pick is retried up to 10 times, then dropped. */
export type SfxEntry = { file: string; voice: boolean; weight: number }
let tables: Record<string, Record<string, SfxEntry[]>> | null = null
export function sfxTables() {
  if (tables) return tables
  tables = {}
  const root = at(parseXml(text('assets/xml/sfx.txt')), 'sfx')
  for (const set of root?.kids ?? []) {
    const t: Record<string, SfxEntry[]> = {}
    for (const a of set.kids) {
      const list = a.kids
        .filter(k => k.tag === 'sfx' && k.attrs.file)
        .map(k => ({
          file: k.attrs.file,
          voice: k.attrs.type === 'voice',
          weight: parseInt(k.attrs.weight ?? '1', 10) || 1,
        }))
      if (list.length) t[a.tag] = list
    }
    tables[set.tag] = t
  }
  return tables
}
let voiceSource: AudioBufferSourceNode | null = null
const spoken = new Set<string>()
export const voiceRules = { tutorial: false }
export function newLevelVoices(tutorial: boolean) {
  spoken.clear()
  voiceRules.tutorial = tutorial
}
function canPlay(e: SfxEntry) {
  return !e.voice || (!voiceRules.tutorial && !voiceSource && !spoken.has(e.file))
}
function playEntry(e: SfxEntry) {
  if (!has(e.file)) return
  if (e.voice) spoken.add(e.file)
  const isVoice = e.voice
  decode(e.file).then(buf => {
    if (!buf) return
    const s = ac().createBufferSource(),
      g = ac().createGain()
    // 0x470db0 -> 0x480b10/0x480b90: the channel volume is the global sfx (or voice) volume
    g.gain.value = isVoice ? volumes.voice : volumes.sfx
    s.buffer = buf
    s.connect(g).connect(out())
    s.start()
    if (isVoice) {
      voiceSource = s
      s.onended = () => {
        if (voiceSource === s) voiceSource = null
      }
    }
  })
}
/** 0x471db0 on any node: each child (whatever its tag) is one entry (file, type voice/sfx, weight) */
export function soundList(n: XNode | null | undefined): SfxEntry[] {
  return (n?.kids ?? [])
    .filter(k => k.attrs.file)
    .map(k => ({ file: k.attrs.file, voice: k.attrs.type === 'voice', weight: parseInt(k.attrs.weight ?? '1', 10) || 1 }))
}
/** 0x471290 on a sound list: a random entry (retried up to 10 times while it cannot play); stop() is 0x470f10 */
export function playList(list: SfxEntry[], rnd: () => number): { stop: () => void } {
  let src: AudioBufferSourceNode | null = null,
    stopped = false
  const h = {
    stop: () => {
      stopped = true
      try {
        src?.stop()
      } catch {
        /* not started */
      }
    },
  }
  if (!list.length) return h
  const total = list.reduce((s, e) => s + e.weight, 0)
  const pick = () => {
    let r = rnd() % total
    for (const e of list) {
      if (r < e.weight) return e
      r -= e.weight
    }
    return list[0]
  }
  let e = pick()
  for (let i = 0; !canPlay(e) && i < 10; i++) e = pick()
  if (!canPlay(e) || !has(e.file)) return h
  if (e.voice) spoken.add(e.file)
  decode(e.file).then(buf => {
    if (!buf || stopped) return
    const s = ac().createBufferSource(),
      g = ac().createGain()
    g.gain.value = e.voice ? volumes.voice : volumes.sfx
    s.buffer = buf
    s.connect(g).connect(out())
    s.start()
    src = s
    if (e.voice) {
      voiceSource = s
      s.onended = () => {
        if (voiceSource === s) voiceSource = null
      }
    }
  })
  return h
}
/** play animation `name` of sound set `set`; rnd is the game's rand() so the pick uses the same sequence as the original */
export function playTable(set: string | undefined, name: string, rnd: () => number, idx = -1) {
  const list = set ? sfxTables()[set]?.[name] : undefined
  if (!list) return
  const total = list.reduce((s, e) => s + e.weight, 0)
  const pick = () => {
    let r = rnd() % total
    for (const e of list) {
      if (r < e.weight) return e
      r -= e.weight
    }
    return list[0]
  }
  // 0x471290: a given index plays that entry (a random one is picked instead while it cannot play)
  let e = 0 <= idx && idx < list.length ? list[idx] : pick()
  for (let i = 0; !canPlay(e) && i < 10; i++) e = pick()
  if (canPlay(e)) playEntry(e)
}
/** a tutorial tip's <voiceover file>: Granny speaking the tip */
/* 0x4732f0: a tip's voiceover plays on the tips' own channel DAT_004f8060, stopping whatever plays there first; the voice
   rules (0x470e40) treat that channel as busy in a tutorial. Only the latest request starts (one still decoding is dropped). */
let voGen = 0
let voSource: AudioBufferSourceNode | null = null
/** 0x4147b0: the tips' channel stopped when the map goes */
export function stopVoiceover() {
  voGen++
  try {
    voSource?.stop()
  } catch {
    /* not started */
  }
  voSource = null
}
export function voiceover(file: string) {
  if (!has(file)) return
  const mine = ++voGen
  try {
    voSource?.stop()
  } catch {
    /* not started */
  }
  voSource = null
  decode(file).then(buf => {
    if (!buf || mine !== voGen) return
    const s = ac().createBufferSource(),
      g = ac().createGain()
    g.gain.value = volumes.voice
    s.buffer = buf
    s.connect(g).connect(out())
    s.start()
    voSource = s
    s.onended = () => {
      if (voSource === s) voSource = null
    }
  })
}

/** ui.txt <mouseover>/<activate> -> sfx.txt <menu> files: selecting and pressing a menu item */
/** an app sound by its /sfx path (app+0xd0e0.. hold '/sfx/shop/item_select' and the like) */
export function uiSound(path: string) {
  const parts = path.split('/').filter(Boolean)
  let n = at(parseXml(text('assets/xml/sfx.txt')), 'sfx')
  for (const q of parts.slice(1)) n = child(n, q)
  if (n?.attrs.file) sfx(n.attrs.file)
}
/** ui.txt's <mouseover> / <activate>: the menus' sounds */
export function menuSound(which: 'mouseover' | 'activate') {
  const f = dbNode('ui/' + which)?.attrs.file
  if (f) sfx(f)
}
/** the link (or image button) of a page that answers Escape (key 27) */
export function escapeTarget(page: string): string | null {
  return pages[page]?.find(it => it.key === 27 && (it.cls === 'UILink' || it.cls === 'UIBitmapLink'))?.target ?? null
}

/** UIVoice (ui/cutscenes pages, vtable 0x4c9f5c). Open (0x45c1d0): remember the music volume (x255, ftol), lower it to
    min(it, max_music_volume (default 75)), play <sound> on the voice volume. Close (0x45c230): restore the music volume and
    stop the narration. Returns the close step. */
export function voiceForPage(name: string): (() => void) | undefined {
  const v = pages[name]?.find(it => it.cls === 'UIVoice')
  const file = v?.file
  if (!file || !has(file)) return undefined
  const max = v!.maxMusic ?? 0x4b
  const saved = getMusic()
  setMusic(Math.min(saved, max))
  let src: AudioBufferSourceNode | null = null,
    closed = false
  decode(file).then(buf => {
    if (!buf || closed) return
    const s = ac().createBufferSource(),
      g = ac().createGain()
    g.gain.value = volumes.voice
    s.buffer = buf
    s.connect(g).connect(out())
    s.start()
    src = s
  })
  return () => {
    closed = true
    setMusic(saved)
    try {
      src?.stop()
    } catch {
      /* already ended */
    }
  }
}
/** tips.txt /tips/tips/<name>: position, strings and its template bitmap, read from the archive */
export function tipDef(name: string) {
  const root = parseXml(text('assets/xml/tips.txt'))
  const t = at(root, 'tips/tips/' + name)
  if (!t) return null
  const tpl = t.attrs._extends?.split('/').pop() ?? 'template'
  const tn = at(root, 'tips/' + tpl)
  return {
    x: +(t.attrs.x ?? 0),
    y: +(t.attrs.y ?? 0),
    strings: (child(t, 'strings')?.kids ?? []).map(k => k.text.replace(/\r/g, '').trim()),
    bitmap: child(tn, 'bitmap')?.attrs.bitmap ?? '',
    alpha: child(tn, 'alpha')?.attrs.bitmap,
  }
}

/** UISlider's <checksound> (0x45bd50): the slider's own channel is stopped and the sound restarted at the slider's value */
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
