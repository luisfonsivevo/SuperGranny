/* Processes (XProcess) and the main loop (0x402300).
   A process is what runs: the menus (MenuProc), a modal screen over the one under it (ModalProc), the game. Making
   one makes it the current process (DAT_0052c310), over the one that was (told it is covered, its vtable +0x28);
   ending it makes that one current again (+0x2c). The main loop runs one until it stops (its +8): its init (+4),
   then each frame the timer's due update steps (30 a second, DAT_005304c0 of them: each step the input is polled,
   then the process updates (+0x10) by 1/30 second, then +0x14, then the sound), and when there was one, the frame:
   the back buffer cleared to black (the frame begun, scene.ts), the process's before-frame (+0x20), frame (+0x18) and after-frame (+0x24)
   drawing. It returns the process's result (+0xc). A process may run another from within its update: that one's loop
   runs until it ends, and then the first goes on from there.
   While the game's window is not the active one (WM_ACTIVATEAPP, 0x401540: here, while the page does not have the
   focus or is hidden) the loop runs nothing: every 50 ms (its Sleep) it draws the frame as it stands, with the pause
   panel over it unless the game is paused already (which draws it itself); made active again, the timer starts again
   from then (0x41a260), so the game goes on where it stopped. The sound is paused meanwhile (engine/sound.ts). */
import { beginFrame, endFrame, showPause } from './scene.ts'
import { show } from './store.ts'
import { poll } from './engine/input.ts'

/** the game paused by its P key (DAT_0053a108, GameProc 0x458820) */
export const gamePaused = { on: false }
/** the game's window active: the page has the focus and is shown */
export const active = () => !document.hidden && document.hasFocus()

export abstract class Process {
  parent: Process | null // +4
  running = true // +8
  result = 0 // +0xc
  constructor() {
    this.parent = current
    setCurrent(this)
    this.parent?.covered()
  }
  /** +4 */
  async init() {}
  /** +8: its loop has ended */
  end() {}
  /** +0x10 */
  abstract update(dt: number): Promise<void>
  /** +0x14 */
  afterUpdate() {}
  /** +0x20, +0x18, +0x24 */
  preDraw() {}
  draw() {}
  postDraw() {}
  /** +0x28 / +0x2c: a process made over it, ended */
  covered() {}
  uncovered() {}
  /** the destructor (0x458770): its parent is current again */
  destroy() {
    current = this.parent
    current?.uncovered()
  }
}
export let current: Process | null = null
function setCurrent(p: Process) {
  current = p
}

/* ---- the timer (0x530358, 0x41a040; reset by 0x41a260) ---- */
const STEP = Math.fround(1 / 30) // _DAT_004f0ed8
let start = performance.now(),
  steps = 0
/** 0x41a260: the timer starts again from now */
export function resetTimer() {
  start = performance.now()
  steps = 0
}
/** 0x41a040: the steps due since the last call */
function due() {
  const n = Math.floor(((performance.now() - start) / 1000) * 30)
  const d = n - steps
  steps = n
  return d
}

const frame = () => new Promise<void>(r => requestAnimationFrame(() => r()))
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
let inactive = false
// made inactive as it happens (WM_ACTIVATEAPP), not only when the loop next looks
const deactivated = () => {
  if (!active()) inactive = true
}
document.addEventListener('visibilitychange', deactivated)
window.addEventListener('blur', deactivated)

/** 0x402300 */
export async function run(p: Process): Promise<number> {
  await p.init()
  resetTimer()
  while (p.running) {
    if (!active()) {
      inactive = true
      await sleep(50)
      if (active()) continue
      beginFrame()
      p.preDraw()
      p.draw()
      if (!gamePaused.on) showPause()
      p.postDraw()
      show.now(endFrame())
      continue
    }
    if (inactive) {
      inactive = false
      resetTimer()
    }
    await frame()
    // a hidden page has no frames: the wait ends only once it is shown again, and it was inactive meanwhile
    if (inactive || !active()) continue
    const n = due()
    for (let i = 0; i < n; i++) {
      poll()
      await p.update(STEP)
      p.afterUpdate()
      if (!p.running) break
    }
    if (!p.running) break
    if (n > 0) {
      beginFrame()
      p.preDraw()
      p.draw()
      p.postDraw()
      show.now(endFrame())
    }
  }
  p.end()
  p.destroy()
  return p.result
}
