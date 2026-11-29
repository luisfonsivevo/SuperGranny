/* The menus: the menu manager (Menu, 0x45b880; set up by 0x45ce40), its process (MenuProc), the modal screens'
   manager (UserInterface, DAT_0053a5a8; set up by 0x489a30) and their process (ModalProc, 0x489c80).
   The menu process's init (0x45e0d0) makes the modal manager and the menu, which shows the splash screens, each a modal
   screen (menus/splash/splash<n>.txt while there is one), then the main menu, or, with no profile, the name to enter.
   Each update the cursor is set to its arrow, the menu updates (0x45b000: the tooltip claim cleared, its time added, its
   systems and objects updated) and, when its result (+0x100) is set, the process ends with it. */
import { ObjectsManager, type GameObject } from './engine/objects.ts'
import {
  CollisionsSystem,
  KeyboardSystem,
  MessageSystem,
  PositionSystem,
  SpriteRenderSystem,
  TextRenderSystem,
} from './engine/systems.ts'
import { Process, current, resetTimer, run } from './process.ts'
import { UI_CLASSES, UIButton, UILabel, UITimeTrigger, cursor, drawCursor, hover, input, type UIReceiver } from './ui.ts'
import { tr } from './engine/strings.ts'
import { has } from './archive.ts'
import { parse, Cur } from './sexp.ts'
import { setVolumes } from './engine/sound.ts'
import * as prof from './profiles.ts'
import { Background } from './game/objects.ts'

/** the messages' texts (DAT_00525aa0, DAT_00525abc, DAT_00525ad8): MSGT, MSG2, MSG3 */
export const msg = { t: '', t2: '', t3: '' }

/** an ostream's float (the default 6 significant digits) */
export const fmtFloat = (v: number) => String(Number(Math.fround(v).toPrecision(6)))

/** version.txt (read by 0x403070): (version_info pre post) and (main_number n); the build string (BULD) is pre, the
    number ("53" when it has none), post */
let build: string | null = null
function buildString() {
  if (build === null) {
    let pre = '',
      post = '',
      num = ''
    for (const l of parse('version.txt'))
      if (Array.isArray(l) && typeof l[0] === 'string') {
        const c = new Cur(l)
        if (l[0].toLowerCase() === 'version_info') {
          pre = c.str()
          post = c.str()
        } else if (l[0].toLowerCase() === 'main_number') num = c.str()
      }
    build = pre + (num || '53') + post
  }
  return build
}

/** the window's mode (DAT_00522019): the page in full screen */
const fullscreen = () => !!document.fullscreenElement

/** 0x45ce40 / 0x489a30: a manager's templates and systems; it is the first of its keyboard system's receivers */
function setup(m: ObjectsManager & UIReceiver) {
  for (const [n, c] of Object.entries(UI_CLASSES)) m.register(n, c)
  m.register('Background', Background)
  m.loadDefs('scripts/ui_objects.txt')
  const k = new KeyboardSystem()
  k.receivers.push(m)
  m.addSystem(k)
  m.addSystem(new PositionSystem())
  m.addSystem(new CollisionsSystem())
  m.addSystem(new SpriteRenderSystem())
  m.addSystem(new TextRenderSystem())
  m.addSystem(new MessageSystem())
}

/** 0x45bc00 (the menu) / 0x4895e0 (the modal manager): the objects that get the manager as their receiver */
function receive(m: UIReceiver, o: GameObject, buttons: string[]) {
  if (buttons.includes(o.cls)) (o as UIButton).receiver = m
  else if (o.cls === 'UILabel') (o as UILabel).receiver = m
  else if (o.cls === 'UITimeTrigger') (o as UITimeTrigger).receiver = m
}

/** the level's values for the HUD (UserInterface 0x48a2e0 reads the level's): set by the level */
export const hud: { value: ((code: string) => string | undefined) | null } = { value: null }

/* ---- the modal screens ---- */
export class UserInterface extends ObjectsManager implements UIReceiver {
  result = 0 // +0x100
  texts = ['', '', ''] // +0x124, +0x140, +0x15c: MSGT, MSG2, MSG3
  constructor() {
    super()
    setup(this)
  }
  override add(o: GameObject) {
    super.add(o)
    receive(this, o, ['UIBitmapButton', 'UITextButton', 'UIButton', 'UIFlash'])
  }
  /** 0x489e00 */
  async message(code: string) {
    if (code === 'BYES') this.result = 2
    if (code === 'BNO\0' || code === 'BNO') this.result = 3
    if (code === 'BHIS') this.result = 4
    if (code === 'BKGM') this.result = 1
  }
  /** 0x48a2e0 */
  value(code: string) {
    if (code === 'MSGT') return this.texts[0]
    if (code === 'MSG2') return this.texts[1]
    if (code === 'MSG3') return this.texts[2]
    return hud.value?.(code) ?? ''
  }
}
let modal: UserInterface | null = null // DAT_0053a5a8

/** ModalProc (0x489c80): a file shown by the modal manager over the current process; `under` draws that one beneath
    it, `once` ends it after its first frame. Its result is the manager's. */
export class ModalProc extends Process {
  under: Process | null // +0x14
  drawUnder: boolean // +0x18
  once: boolean // +0x19
  file: string
  constructor(file: string, text: string, drawUnder: boolean, once: boolean) {
    super()
    if (!modal) modal = new UserInterface()
    this.file = file
    modal.texts[0] = text
    this.under = this.parent
    this.drawUnder = drawUnder
    this.once = once
  }
  override async init() {
    await modal!.load(this.file, true)
  }
  /** 0x4894c0 */
  async update(dt: number) {
    await modal!.update(dt)
    if (modal!.result !== 0) {
      this.running = false
      this.result = modal!.result
      modal!.result = 0
    }
  }
  override afterUpdate() {
    modal!.sweep()
  }
  override preDraw() {
    if (this.drawUnder) this.under?.preDraw()
    modal!.preDraw()
  }
  override draw() {
    if (this.drawUnder) this.under?.draw()
    modal!.draw()
    if (current === this) drawCursor()
  }
  override postDraw() {
    if (this.drawUnder) this.under?.postDraw()
    if (this.once) {
      this.running = false
      this.result = 0
    }
  }
}
/** 0x489d80 + 0x402300: a modal screen run to its end */
export const showModal = (file: string, text = '', drawUnder = true, once = false) =>
  run(new ModalProc(file, text, drawUnder, once))

/* ---- the menu ---- */
export class Menu extends ObjectsManager implements UIReceiver {
  result = 0 // +0x100
  t = 0 // +0x140
  onOk = '' // +0x10: the event a text input's OK sends (INOK)
  onCancel = '' // +0x14: and its cancel (INCA)
  newSlot = 0 // DAT_0053a24c: the profile slot a name entered goes to
  constructor() {
    super()
    setup(this)
  }
  override add(o: GameObject) {
    super.add(o)
    receive(this, o, ['UITextButton', 'UIBitmapButton', 'UIFlash'])
  }
  /** 0x45b000 */
  async step(dt: number) {
    hover.claimed = false
    this.t += dt
    await this.update(dt)
  }

  /** 0x45ce40 */
  async start() {
    prof.loadAll()
    const last = prof.lastChosen()
    let any = false
    if (last !== -1 && prof.choose(last)) any = true
    else
      for (let i = 0; i < 5; i++)
        if (prof.choose(i)) {
          any = true
          break
        }
    resetTimer()
    for (let n = 1; has(`menus/splash/splash${n}.txt`); n++) await showModal(`menus/splash/splash${n}.txt`)
    if (any) await this.load('menus/main_menu.txt', true)
    else {
      this.onOk = 'CCPM'
      this.onCancel = 'PROF'
      msg.t = tr('Enter your name')
      msg.t2 = ''
      await this.load('menus/text_input2.txt', true)
    }
  }

  /** 0x45d4b0 */
  value(code: string): string {
    if (code === 'CPLA') return prof.player ? prof.player.name : ''
    if (code === 'MSGT') return msg.t
    if (code === 'MSG2') return msg.t2
    if (code === 'MSG3') return msg.t3
    const pl = /^PLA([1-5])$/.exec(code)
    if (pl) return prof.profiles[+pl[1] - 1].name
    const nd = /^NDP([1-5])$/.exec(code)
    if (nd) return tr(prof.profiles[+nd[1] - 1].name ? 'Delete player' : 'New player')
    if (code === 'BULD') return buildString()
    if (code === 'SVOL') return fmtFloat(prof.player?.sfx ?? 0)
    if (code === 'MVOL') return fmtFloat(prof.player?.music ?? 0)
    if (code === 'FULL') return tr(fullscreen() ? 'Switch to Windowed' : 'Switch to Fullscreen')
    return ''
  }

  /** 0x45afa0: the volumes, as BASS takes them (whole percents) */
  setValue(code: string, v: number) {
    const p = prof.player
    if (!p) return
    if (code === 'SVOL') p.sfx = Math.fround(v)
    else if (code === 'MVOL') p.music = Math.fround(v)
    else return
    setVolumes(Math.trunc(p.sfx * 100) / 100, Math.trunc(p.music * 100) / 100)
  }

  /** 0x45e190: the menu's events */
  async message(code: string, param?: unknown): Promise<void> {
    switch (code) {
      case 'BACK':
        await this.load('menus/main_menu.txt', false)
        return
      case 'QUIT':
        await this.load('menus/ask_quit.txt', true)
        return
      case 'QUIC':
        this.result = 1
        return
      case 'OPTS':
        await this.load('menus/options.txt', false)
        return
      case 'OPBA':
        if (prof.player) prof.save(prof.player)
        await this.message('BACK', param)
        return
      case 'CRED':
        await this.load('menus/credits.txt', true)
        return
      case 'FULL':
        // the profile's mode toggled; a different one than the window's switches it (DAT_0052201a)
        if (prof.player) {
          prof.player.fullscreen = !prof.player.fullscreen
          if (prof.player.fullscreen !== fullscreen()) toggleFullscreen()
        }
        return
      case 'PROF':
        prof.loadAll()
        await this.load('menus/profiles.txt', true)
        return
      case 'MPLA':
        await this.load('menus/multi_choose_granny.txt', false)
        return
      case 'HELP':
        // ShellExecute "open" on help/introduction.htm in the game's folder: the help pages, as the game shipped them
        window.open('help/introduction.htm', '_blank')
        return
      case 'INOK': {
        const next = this.onOk
        this.onOk = ''
        if (next) await this.message(next, param)
        return
      }
      case 'INCA': {
        const next = this.onCancel
        this.onCancel = ''
        if (next) await this.message(next, param)
        return
      }
      case 'CCPM': {
        const name = input.current?.value ?? ''
        if (!name) this.onOk = 'CCPM'
        else {
          prof.make(this.newSlot, name)
          await this.load('menus/main_menu.txt', true)
        }
        return
      }
      case 'CCPL': {
        const name = input.current?.value ?? ''
        if (!name) {
          this.onOk = 'CCPL'
          this.onCancel = 'PROF'
        } else {
          prof.make(this.newSlot, name)
          await this.message('PROF')
        }
        return
      }
    }
    const pl = /^PLA([1-5])$/.exec(code)
    if (pl) {
      if (prof.choose(+pl[1] - 1)) await this.message('BACK')
      return
    }
    const nd = /^NDP([1-5])$/.exec(code)
    if (nd) {
      const i = +nd[1] - 1
      if (!prof.profiles[i].name) {
        input.max = 12
        this.newSlot = i
        this.onOk = 'CCPL'
        this.onCancel = 'PROF'
        await this.load('menus/text_input.txt', true)
      } else {
        modal ??= new UserInterface()
        modal.texts[1] = tr('delete this profile?')
        const r = await showModal('menus/message4.txt', tr('Do you want to'), false)
        if (r === 2) {
          prof.remove(i)
          for (let k = 0; k < 5; k++) if (prof.choose(k)) return
          this.newSlot = 0
          this.onOk = 'CCPM'
          this.onCancel = 'PROF'
          msg.t = tr('Enter your name')
          msg.t2 = ''
          await this.load('menus/text_input2.txt', true)
        }
      }
    }
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else document.documentElement.requestFullscreen().catch(() => {})
}

/** MenuProc (0x45ad70) */
export class MenuProc extends Process {
  menu: Menu | null = null // +0x14
  /** 0x45e0d0 */
  override async init() {
    if (!modal) modal = new UserInterface()
    if (!this.menu) {
      this.menu = new Menu()
      await this.menu.start()
    }
  }
  /** 0x45baf0 */
  async update(dt: number) {
    cursor.play('arrow', true, false)
    await this.menu!.step(dt)
    if (this.menu!.result !== 0) {
      this.running = false
      this.result = this.menu!.result
    }
  }
  override afterUpdate() {
    this.menu!.sweep()
  }
  override preDraw() {
    this.menu!.preDraw()
  }
  override draw() {
    this.menu!.draw()
    if (current === this) drawCursor()
  }
  override postDraw() {
    this.menu!.postDraw()
  }
}
