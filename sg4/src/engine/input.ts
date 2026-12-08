/* Input, as the game polls it once per update step (0x402300 calls 0x4103a0 and 0x4102d0 before each step).
   - Keys (0x4102d0, the array at 0x52cea8): for each virtual key 0..255, GetAsyncKeyState; held, its state goes 1 (the
     step it went down) then 2; let go, it is 3 for the step it came up (from 1 or 2), then 0 (KeyState). Pressed
     (0x410320) is state 1; down (0x410350) is 1 or 2; both are false for the mouse buttons' codes 1-4.
   - The mouse (0x4103a0, the struct at 0x522814): the left and right buttons' down (+0x14/+0x15), just pressed
     (+0x18/+0x19) and just released (+0x16/+0x17) flags. Its position (0x522818) is the client-area position of the last
     WM_MOUSEMOVE (0x4104a0).
   The browser's keyCode is Windows' virtual-key code for the keys the game reads (letters, digits, Enter, Escape,
   Backspace, Shift, Space, the arrows, F-keys, ",", "-", "."). */
import { H, W } from './gfx.ts'
import { KeyState, Vk } from '../game/codes.ts'

const held = new Set<number>()
let lHeld = false,
  rHeld = false

export const keys = new Uint8Array(256)
export const mouse = {
  x: 0,
  y: 0,
  /** the pointer has moved over the stage and not left it (a page has no mouse position until the mouse moves) */
  over: false,
  lDown: false, // +0x14
  rDown: false, // +0x15
  lUp: false, // +0x16
  rUp: false, // +0x17
  lPressed: false, // +0x18
  rPressed: false, // +0x19
}
let lWas = false,
  rWas = false
/** the pointer's place on the page (client coordinates) */
let cx = 0,
  cy = 0
/** the page's elements under the pointer as the step polled (all of them, one over another: the game tests each box
    for the mouse, not only the top one) */
let under = new Set<Element>()
/** an element under the pointer this step */
export const pointerOver = (el: Element) => under.has(el)

/** 0x410320 */
export const pressed = (k: number) => (k < Vk.LButton || k > Vk.MButton ? keys[k] === KeyState.Pressed : false)
/** 0x410350 */
export const down = (k: number) =>
  k < Vk.LButton || k > Vk.MButton ? keys[k] === KeyState.Pressed || keys[k] === KeyState.Held : false

/** one update step's poll (0x4103a0, 0x4102d0) */
export function poll() {
  under = new Set(mouse.over ? document.elementsFromPoint(cx, cy) : [])
  mouse.lPressed = lHeld && !lWas
  mouse.rPressed = rHeld && !rWas
  mouse.lUp = mouse.lDown && !lHeld
  mouse.rUp = mouse.rDown && !rHeld
  mouse.lDown = lHeld
  mouse.rDown = rHeld
  lWas = lHeld
  rWas = rHeld
  for (let k = 0; k < 256; k++) {
    const isDown = k === Vk.LButton ? lHeld : k === Vk.RButton ? rHeld : held.has(k)
    if (isDown) keys[k] = Math.min(KeyState.Held, keys[k] + 1)
    else keys[k] = keys[k] === KeyState.Pressed || keys[k] === KeyState.Held ? KeyState.Released : KeyState.Up
  }
}

/** the input listeners; the stage (the app's 800x600 window) maps the page's coordinates to the client area */
export function listen(canvas: HTMLElement, onGesture: () => void) {
  const pos = (e: MouseEvent) => {
    cx = e.clientX
    cy = e.clientY
    const r = canvas.getBoundingClientRect()
    // a WM_MOUSEMOVE's coordinates are whole pixels
    mouse.x = Math.floor(((e.clientX - r.left) / r.width) * W)
    mouse.y = Math.floor(((e.clientY - r.top) / r.height) * H)
  }
  window.addEventListener('mousemove', pos)
  canvas.addEventListener('mousemove', () => (mouse.over = true))
  canvas.addEventListener('mouseleave', () => (mouse.over = false))
  canvas.addEventListener('mousedown', e => {
    pos(e)
    mouse.over = true
    onGesture()
    if (e.button === 0) lHeld = true
    if (e.button === 2) rHeld = true
    // (a slider's range input takes the press itself: it is how it is dragged)
    if (!(e.target instanceof HTMLInputElement && e.target.type === 'range')) e.preventDefault()
  })
  window.addEventListener('mouseup', e => {
    if (e.button === 0) lHeld = false
    if (e.button === 2) rHeld = false
  })
  canvas.addEventListener('contextmenu', e => e.preventDefault())
  window.addEventListener('keydown', e => {
    onGesture()
    if (e.keyCode < 256) held.add(e.keyCode)
    // the page's own uses of the keys (scrolling, the quick find) are not the game's; reload, full screen and the
    // developer tools (F5, F11, F12) and the browser's shortcuts stay the browser's
    if (!e.ctrlKey && !e.metaKey && ![116, 122, 123].includes(e.keyCode)) e.preventDefault()
  })
  window.addEventListener('keyup', e => held.delete(e.keyCode))
  window.addEventListener('blur', () => {
    held.clear()
    lHeld = rHeld = false
  })
}
