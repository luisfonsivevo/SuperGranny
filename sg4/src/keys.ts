/* The keys menus' binder (0x45b320, its texts 0x45c170; the menu's at +0x12c, the modal manager's at +0x108): a key
   button (UPKE..., UPFM..., UPSM...) waits for a key; the next key pressed (not Esc or P) is that key, the one that
   had it swapping to the old one (among the single player's six, or the two players' ten), and the profile is
   saved. KEYS, KEM1, KEM2 show menus/keys.txt, keys_multi1.txt, keys_multi2.txt; SDEF, M1DF, M2DF the defaults. A
   key's text is its name (GetKeyNameTextA), hidden while it waits and its blink is off (the menu's: the first half
   of each second; the modal manager's never on). */
import * as prof from './profiles.ts'
import { KeySlot, Vk } from './game/codes.ts'

/** the profile's keys (+0x30...) by their buttons' events: [index, the two players' set] */
const BUTTONS: Record<string, [number, boolean]> = {
  LEKE: [KeySlot.Left, false],
  RIKE: [KeySlot.Right, false],
  UPKE: [KeySlot.Up, false],
  DOKE: [KeySlot.Down, false],
  USKE: [KeySlot.Use, false],
  SWKE: [KeySlot.Switch, false],
  LEFM: [KeySlot.P1Left, true],
  RIFM: [KeySlot.P1Right, true],
  UPFM: [KeySlot.P1Up, true],
  DOFM: [KeySlot.P1Down, true],
  USFM: [KeySlot.P1Use, true],
  LESM: [KeySlot.P2Left, true],
  RISM: [KeySlot.P2Right, true],
  UPSM: [KeySlot.P2Up, true],
  DOSM: [KeySlot.P2Down, true],
  USSM: [KeySlot.P2Use, true],
}

export class KeyBinder {
  key = -1 // +0x08: the key waiting (its index)
  code = '' // +0x0c: its button's event
  multi = false // +0x10
  /** a keys menu into the manager (0x468830, not over what is there) */
  load: (file: string) => Promise<unknown>
  constructor(load: (file: string) => Promise<unknown>) {
    this.load = load
  }
  /** 0x45b320: 1 when a key now waits, 2 when one is set */
  async message(code: string): Promise<number> {
    const p = prof.player
    if (code === 'KEYS' || code === 'KEM1' || code === 'KEM2') {
      this.key = -1
      this.code = ''
      await this.load(code === 'KEYS' ? 'menus/keys.txt' : code === 'KEM1' ? 'menus/keys_multi1.txt' : 'menus/keys_multi2.txt')
      return 0
    }
    const b = BUTTONS[code]
    if (b) {
      if (this.key !== -1) return 0
      this.code = code
      this.key = b[0]
      this.multi = b[1]
      return 1
    }
    if (!p) return 0
    if (code === 'SDEF') {
      if (this.key === -1)
        [
          p.keys[KeySlot.Left],
          p.keys[KeySlot.Right],
          p.keys[KeySlot.Up],
          p.keys[KeySlot.Down],
          p.keys[KeySlot.Use],
          p.keys[KeySlot.Switch],
        ] = [Vk.Left, Vk.Right, Vk.Up, Vk.Down, Vk.Space, Vk.Control]
      return 0
    }
    if (code === 'M1DF') {
      if (this.key === -1)
        [p.keys[KeySlot.P1Down], p.keys[KeySlot.P1Up], p.keys[KeySlot.P1Left], p.keys[KeySlot.P1Right], p.keys[KeySlot.P1Use]] = [
          Vk.S,
          Vk.W,
          Vk.A,
          Vk.D,
          Vk.Space,
        ]
      return 0
    }
    if (code === 'M2DF') {
      if (this.key === -1)
        [p.keys[KeySlot.P2Down], p.keys[KeySlot.P2Up], p.keys[KeySlot.P2Left], p.keys[KeySlot.P2Right], p.keys[KeySlot.P2Use]] = [
          Vk.Down,
          Vk.Up,
          Vk.Left,
          Vk.Right,
          Vk.Control,
        ]
      return 0
    }
    // a key itself (its code below 256)
    if (!/^\d+$/.test(code)) return 0
    const k = +code
    if (0xff < k || this.key === -1 || k === Vk.Escape || k === Vk.P) return 0
    const old = p.keys[this.key]
    // 0x45ac50 / 0x45acc0: the key that was this one's (in its set) gets the old one
    const order = this.multi
      ? [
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
      : [KeySlot.Down, KeySlot.Up, KeySlot.Left, KeySlot.Right, KeySlot.Switch, KeySlot.Use]
    for (const i of order) if (p.keys[i] === k) p.keys[i] = old & 0xff
    p.keys[this.key] = k
    this.key = -1
    this.code = ''
    prof.save(p)
    return 2
  }
  /** 0x45c170 */
  value(code: string, blink: boolean): string | undefined {
    const b = BUTTONS[code]
    if (!b || !prof.player) return undefined
    if (this.code === code && !blink) return ''
    return keyName(prof.player.keys[b[0]])
  }
}

/** 0x489960: a virtual key's name as GetKeyNameTextA gives it (a US keyboard; the arrows, Page Up/Down, End, Home,
    Insert and Delete as the extended keys) */
export function keyName(vk: number): string {
  if ((vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a)) return String.fromCharCode(vk)
  if (vk >= 0x70 && vk <= 0x87) return 'F' + (vk - 0x6f)
  if (vk >= 0x60 && vk <= 0x69) return 'Num ' + (vk - 0x60)
  const names: Record<number, string> = {
    0x08: 'Backspace',
    0x09: 'Tab',
    0x0c: 'Num 5',
    0x0d: 'Enter',
    0x10: 'Shift',
    0x11: 'Ctrl',
    0x12: 'Alt',
    0x14: 'Caps Lock',
    0x1b: 'Esc',
    0x20: 'Space',
    0x21: 'Page Up',
    0x22: 'Page Down',
    0x23: 'End',
    0x24: 'Home',
    0x25: 'Left',
    0x26: 'Up',
    0x27: 'Right',
    0x28: 'Down',
    0x2c: 'Sys Req',
    0x2d: 'Insert',
    0x2e: 'Delete',
    0x6a: 'Num *',
    0x6b: 'Num +',
    0x6d: 'Num -',
    0x6e: 'Num Del',
    0x6f: '/',
    0x91: 'Scroll Lock',
    0xa0: 'Shift',
    0xa1: 'Right Shift',
    0xa2: 'Ctrl',
    0xa3: 'Ctrl',
    0xa4: 'Alt',
    0xa5: 'Alt',
    0xba: ';',
    0xbb: '=',
    0xbc: ',',
    0xbd: '-',
    0xbe: '.',
    0xbf: '/',
    0xc0: '`',
    0xdb: '[',
    0xdc: '\\',
    0xdd: ']',
    0xde: "'",
  }
  return names[vk] ?? ''
}
