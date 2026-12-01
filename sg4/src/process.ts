/* Processes (XProcess) and the main loop (0x402300).
   A process is what runs: the menus (MenuProc), a modal screen over the one under it (ModalProc), the game. Making
   one makes it the current process (DAT_0052c310), over the one that was (told it is covered, its vtable +0x28);
   ending it makes that one current again (+0x2c). The main loop runs one until it stops (its +8): its init (+4),
   then each frame the timer's due update steps (30 a second, DAT_005304c0 of them: each step the input is polled,
   then the process updates (+0x10) by 1/30 second, then +0x14, then the sound), and when there was one, the frame:
   the back buffer cleared to black (the frame's layers begun, engine/gfx.ts), the process's before-frame (+0x20), frame (+0x18) and after-frame (+0x24)
   drawing. It returns the process's result (+0xc). A process may run another from within its update: that one's loop
   runs until it ends, and then the first goes on from there. */
import { beginFrame, endFrame } from './engine/gfx.ts'
import { show } from './store.ts'
import { poll } from './engine/input.ts'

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

/** 0x402300 */
export async function run(p: Process): Promise<number> {
  await p.init()
  resetTimer()
  while (p.running) {
    await frame()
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
