/* The players' profiles (five slots, DAT_0053a290, 0x70 bytes each). A profile is the file "players/<n>.pla" in the
   game's saved-games folder (here the browser's storage, as the same text), written by 0x46af60 one value a line:
   its random id, its name, full screen (0/1), the sound and the music volume (0..1), then its sixteen control keys.
   "players/last.pla" holds the slot of the last profile chosen (0x46ab90; read by 0x46ad90, -1 without it).
   - Reading one (0x46b3a0): without its file a profile has no name; one being chosen gets a random id, the window
     mode there is, both volumes 1 and the default keys.
   - Choosing one (0x46b870): the current one again does nothing; else its file is read: there is none, and it is not
     chosen; there is, and it is the current one, its volumes set (and last.pla written).
   - Making one (0x46b8b0): chosen and read (its defaults), named, and written. Deleting one (0x46b930) removes its
     file, reads them all again, and leaves none chosen. */
import { setVolumes, rand } from './engine/sound.ts'
import { KeySlot, Vk } from './game/codes.ts'

const STORE = 'sg4-players/'

export type Profile = {
  slot: number // +0
  id: number // +4
  name: string // +8
  fullscreen: boolean // +0x24
  sfx: number // +0x28
  music: number // +0x2c
  keys: number[] // +0x30..+0x6c
}

/* the keys in memory order (+0x30, +0x34, ...): by KeySlot */
const DEFAULT_KEYS: number[] = [
  Vk.Left,
  Vk.Right,
  Vk.Up,
  Vk.Down,
  Vk.Space,
  Vk.Control,
  Vk.A,
  Vk.D,
  Vk.W,
  Vk.S,
  Vk.Space,
  Vk.Left,
  Vk.Right,
  Vk.Up,
  Vk.Down,
  Vk.Control,
]
/* the order 0x46af60 writes them in, as indices of the keys above */
const FILE_ORDER = [
  KeySlot.Down,
  KeySlot.Up,
  KeySlot.Left,
  KeySlot.Right,
  KeySlot.Use,
  KeySlot.Switch,
  KeySlot.P1Down,
  KeySlot.P1Up,
  KeySlot.P1Left,
  KeySlot.P1Right,
  KeySlot.P1Use,
  KeySlot.P2Down,
  KeySlot.P2Up,
  KeySlot.P2Left,
  KeySlot.P2Right,
  KeySlot.P2Use,
]

export const profiles: Profile[] = Array.from({ length: 5 }, (_, i) => blank(i))
let current = -1 // DAT_00525c90
let last = -1 // DAT_00525c94
export let player: Profile | null = null // DAT_0053a280

function blank(slot: number): Profile {
  return { slot, id: 0, name: '', fullscreen: false, sfx: 1, music: 1, keys: [...DEFAULT_KEYS] }
}
const get = (k: string) => {
  try {
    return localStorage.getItem(STORE + k)
  } catch {
    return null
  }
}
const set = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(STORE + k)
    else localStorage.setItem(STORE + k, v)
  } catch {
    /* storage unavailable */
  }
}

/** 0x46b3a0: read slot `slot` into `p`; `choosing` sets a missing one's defaults. True when its file is there. */
function read(p: Profile, slot: number, choosing: boolean): boolean {
  p.slot = slot
  const f = get(slot + '.pla')
  if (f === null) {
    if (choosing) {
      p.id = rand()
      p.fullscreen = !!document.fullscreenElement
      p.music = 1
      p.sfx = 1
      p.keys = [...DEFAULT_KEYS]
    }
    p.name = ''
    return false
  }
  const l = f.split('\n')
  p.id = parseInt(l[0]) || 0
  p.name = l[1] ?? ''
  p.fullscreen = (parseInt(l[2]) || 0) !== 0
  p.music = parseFloat(l[3]) || 0
  p.sfx = parseFloat(l[4]) || 0
  FILE_ORDER.forEach((k, i) => (p.keys[k] = parseInt(l[5 + i]) || 0))
  if (choosing) setVolumes(p.sfx, p.music)
  return true
}

/** the port's Reset to Defaults (not in the game): a profile's volumes and keys as a new one's (0x46b3a0: both
    volumes 1, the default keys), set and saved; its window mode stays */
export function resetToDefaults(p: Profile) {
  p.sfx = 1
  p.music = 1
  p.keys = [...DEFAULT_KEYS]
  setVolumes(p.sfx, p.music)
  save(p)
}

/** 0x46af60 */
export function save(p: Profile) {
  const l = [String(p.id), p.name, p.fullscreen ? '1' : '0', String(p.music), String(p.sfx)]
  for (const k of FILE_ORDER) l.push(String(p.keys[k]))
  set(p.slot + '.pla', l.join('\n') + '\n')
}

/** 0x46b8f0: every slot read again (the current one saved first), and last.pla */
export function loadAll() {
  if (player) save(player)
  profiles.forEach((p, i) => read(p, i, false))
  const l = get('last.pla')
  last = l === null ? -1 : parseInt(l) || 0
}
/** 0x46aaf0 */
export const lastChosen = () => last

/** 0x46b870 */
export function choose(slot: number): boolean {
  if (current === slot) return true
  player = profiles[slot]
  if (!read(player, slot, true)) return false
  current = slot
  set('last.pla', String(current))
  return true
}

/** 0x46b8b0 */
export function make(slot: number, name: string) {
  player = profiles[slot]
  read(player, slot, true)
  player.name = name
  save(player)
}

/** 0x46b930 */
export function remove(slot: number) {
  set(slot + '.pla', null)
  player = null
  loadAll()
  current = -1
}
