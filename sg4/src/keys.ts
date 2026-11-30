/* The keys menus' binder (0x45b320, its texts 0x45c170; the menu's at +0x12c, the modal manager's at +0x108): a key
   button (UPKE..., UPFM..., UPSM...) waits for a key; the next key pressed (not Esc or P) is that key, the one that
   had it swapping to the old one (among the single player's six, or the two players' ten), and the profile is
   saved. KEYS, KEM1, KEM2 show menus/keys.txt, keys_multi1.txt, keys_multi2.txt; SDEF, M1DF, M2DF the defaults. A
   key's text is its name (GetKeyNameTextA), hidden while it waits and its blink is off (the menu's: the first half
   of each second; the modal manager's never on). */
import * as prof from './profiles.ts'

/** the profile's keys (+0x30...) by their buttons' events: [index, the two players' set] */
const BUTTONS: Record<string, [number, boolean]> = {
  LEKE: [0, false],
  RIKE: [1, false],
  UPKE: [2, false],
  DOKE: [3, false],
  USKE: [4, false],
  SWKE: [5, false],
  LEFM: [6, true],
  RIFM: [7, true],
  UPFM: [8, true],
  DOFM: [9, true],
  USFM: [10, true],
  LESM: [11, true],
  RISM: [12, true],
  UPSM: [13, true],
  DOSM: [14, true],
  USSM: [15, true],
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
        [p.keys[0], p.keys[1], p.keys[2], p.keys[3], p.keys[4], p.keys[5]] = [0x25, 0x27, 0x26, 0x28, 0x20, 0x11]
      return 0
    }
    if (code === 'M1DF') {
      if (this.key === -1) [p.keys[9], p.keys[8], p.keys[6], p.keys[7], p.keys[10]] = [0x53, 0x57, 0x41, 0x44, 0x20]
      return 0
    }
    if (code === 'M2DF') {
      if (this.key === -1) [p.keys[14], p.keys[13], p.keys[11], p.keys[12], p.keys[15]] = [0x28, 0x26, 0x25, 0x27, 0x11]
      return 0
    }
    // a key itself (its code below 256)
    if (!/^\d+$/.test(code)) return 0
    const k = +code
    if (0xff < k || this.key === -1 || k === 0x1b || k === 0x50) return 0
    const old = p.keys[this.key]
    // 0x45ac50 / 0x45acc0: the key that was this one's (in its set) gets the old one
    const order = this.multi ? [9, 8, 6, 7, 10, 14, 13, 11, 12, 15] : [3, 2, 0, 1, 5, 4]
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
