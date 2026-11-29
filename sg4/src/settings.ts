/* The game's settings (prog.exe keeps them in its settings file, read at 0x4222xx, written at 0x421exx): sound FX volume
   (0x4ef7ec), voice volume (0x4ef7e8), music volume (0..255, 0x47d380) and the screen mode. Defaults (0x41e690): sfx 0.75,
   voice 1.0, music 128. The volumes are kept in localStorage here; the screen mode is not (it is the options page's toggle).
   Fullscreen is the browser's: the page (document element) goes fullscreen, and the Keyboard Lock API holds Escape so a short
   press reaches the game (the in-game menu) while holding it leaves fullscreen. Leaving fullscreen any way updates the toggle. */
import { volumes, setMusic, getMusic } from './audio.ts'
import { useStore } from './store.ts'

const KEY = 'sg4-settings'
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ sfx: volumes.sfx, voice: volumes.voice, music: getMusic() }))
  } catch {
    /* private mode */
  }
}
export function loadSettings() {
  let s: { sfx?: number; voice?: number; music?: number } = {}
  try {
    s = JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    /* defaults */
  }
  volumes.sfx = typeof s.sfx === 'number' ? s.sfx : 0.75
  volumes.voice = typeof s.voice === 'number' ? s.voice : 1
  setMusic(typeof s.music === 'number' ? s.music : 128)
  document.addEventListener('fullscreenchange', () => {
    const on = isFullscreen()
    if (!on) (navigator as Navigator & { keyboard?: { unlock(): void } }).keyboard?.unlock()
    useStore.setState({ fullscreen: on })
  })
  useStore.setState({ fullscreen: isFullscreen() })
  save()
}

/* ---- screen mode (0x481ff0 is it fullscreen, 0x482510 set it) ---- */
export const fsAvailable = () => !!document.fullscreenEnabled
export const isFullscreen = () => !!document.fullscreenElement
export async function setFullscreen(on: boolean) {
  try {
    if (on && !isFullscreen()) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      // Escape stays with the page: a short press is a key press, holding it leaves fullscreen
      await (navigator as Navigator & { keyboard?: { lock(keys?: string[]): Promise<void> } }).keyboard?.lock(['Escape'])
    } else if (!on && isFullscreen()) await document.exitFullscreen()
  } catch {
    /* refused (no permission in this frame): the toggle shows the real state */
  }
  useStore.setState({ fullscreen: isFullscreen() })
}

/* ---- the option targets (click dispatcher 0x433520): +-0.1 for sfx/voice clamped to 0..1, +-25 for music clamped to 0..255 ---- */
const clampUnit = (v: number) => (v < 0 ? 0 : 1 < v ? 1 : v)
/** handles a settings target; returns false when it is not one */
export function settingsTarget(t: string): boolean {
  switch (t) {
    case 'inc_sfx':
      volumes.sfx = clampUnit(Math.fround(volumes.sfx + Math.fround(0.1)))
      break
    case 'dec_sfx':
      volumes.sfx = clampUnit(Math.fround(volumes.sfx - Math.fround(0.1)))
      break
    case 'inc_voice':
      volumes.voice = clampUnit(Math.fround(volumes.voice + Math.fround(0.1)))
      break
    case 'dec_voice':
      volumes.voice = clampUnit(Math.fround(volumes.voice - Math.fround(0.1)))
      break
    case 'inc_music':
      setMusic(Math.min(255, getMusic() + 25))
      break
    case 'dec_music':
      setMusic(Math.max(0, getMusic() - 25))
      break
    // added by the port: the volume defaults of 0x41e690, leaving the screen mode alone
    case 'reset_volume':
      volumes.sfx = 0.75
      volumes.voice = 1
      setMusic(128)
      break
    case 'togglefs':
      setFullscreen(!isFullscreen())
      return true
    default:
      return false
  }
  save()
  bump()
  return true
}
/* UISlider settings get/set (0x41ffxx get, 0x41e1xx set) */
export function getSetting(name: string): number {
  if (name === 'sfxvolume') return volumes.sfx
  if (name === 'voicevolume') return volumes.voice
  if (name === 'musicvolume') return Math.fround(getMusic() / 255)
  return 0
}
export function setSetting(name: string, v: number) {
  if (name === 'sfxvolume') volumes.sfx = clampUnit(v)
  else if (name === 'voicevolume') volumes.voice = clampUnit(v)
  else if (name === 'musicvolume') setMusic(Math.trunc(Math.fround(v * 255)))
  else return
  save()
  bump()
}
/** widgets re-read the settings when this changes (0x45a290 refreshes every widget of the dialog) */
function bump() {
  useStore.setState(s => ({ settingsRev: s.settingsRev + 1 }))
}
