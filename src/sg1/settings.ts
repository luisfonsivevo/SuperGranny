/* settings.dat (read 0x40dcc0, written 0x40dc00 and by the app's dtor 0x40d080), kept in localStorage here: the sound FX
   volume (DAT_0043fa64), the voice volume (DAT_0043fa60), the music volume (0..255, 0x4277b0 / 0x427750) and the highest
   level reached (app+0x120, which the selector starts on: app+0x124). A missing or short file gives the defaults: sfx 0.75,
   voice 1.0, music 128, level 0. The file also holds the screen mode; that is not kept here (the page is never put in
   fullscreen on its own).
   Fullscreen is the browser's: the page (document element) goes fullscreen, and Escape leaves it, as Escape does in the
   original (0x40d3d0). */
import { volumes, setMusic, getMusic } from './audio.ts'

const KEY = 'sg1-settings'
export const progress = { highest: 0 } // app+0x120

/** 0x40dc00 */
export function saveSettings() {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ sfx: volumes.sfx, voice: volumes.voice, music: getMusic(), highest: progress.highest }),
    )
  } catch {
    /* private mode */
  }
}
/** 0x40dcc0 */
export function loadSettings() {
  let s: { sfx?: number; voice?: number; music?: number; highest?: number } = {}
  try {
    s = JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    /* defaults */
  }
  const ok = [s.sfx, s.voice, s.music, s.highest].every(v => typeof v === 'number')
  volumes.sfx = ok ? s.sfx! : 0.75
  volumes.voice = ok ? s.voice! : 1
  setMusic(ok ? s.music! : 0x80)
  progress.highest = ok ? s.highest! : 0
  // the dtor writes the file as the game closes
  addEventListener('pagehide', saveSettings)
}

/* ---- screen mode (0x428850 is it fullscreen, 0x4287f0 set it) ---- */
export const fsAvailable = () => !!document.fullscreenEnabled
export const isFullscreen = () => !!document.fullscreenElement
export async function setFullscreen(on: boolean) {
  try {
    if (on && !isFullscreen()) await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    else if (!on && isFullscreen()) await document.exitFullscreen()
  } catch {
    /* refused (no permission in this frame) */
  }
}
