/* The original's WndProc (0x483b50) drops a WM_KEYDOWN whose lParam bit 30 is set: Windows sets that bit when the key was
   already down. The browser's KeyboardEvent.repeat is not the same thing: a browser can mark a fresh press as a repeat
   when it comes while another key is held, and the press is then lost. So a press counts as a repeat here only when the
   same key went down before and has not come up since, as on Windows.
   These listeners are added when this module is first imported (by App.tsx, before anything is mounted), so they run
   before every component's. */

const held = new Set<string>()
const repeats = new WeakSet<KeyboardEvent>()

window.addEventListener(
  'keydown',
  e => {
    if (held.has(e.code)) repeats.add(e)
    else held.add(e.code)
  },
  true,
)
window.addEventListener('keyup', e => held.delete(e.code), true)
// keys released while the page has no focus send no keyup here
window.addEventListener('blur', () => held.clear(), true)

/** whether a keydown is an auto-repeat of a key already held */
export function isRepeat(e: KeyboardEvent) {
  return repeats.has(e)
}
