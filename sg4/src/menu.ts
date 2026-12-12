/* The menus: the menu manager (Menu, 0x45b880; set up by 0x45ce40), its process (MenuProc), the modal screens'
   manager (UserInterface, DAT_0053a5a8; set up by 0x489a30) and their process (ModalProc, 0x489c80).
   The menu process's init (0x45e0d0) makes the modal manager and the menu, which shows the splash screens, each a modal
   screen (menus/splash/splash<n>.txt while there is one), then the main menu, or, with no profile, the name to enter.
   Each update the cursor is set to its arrow, the menu updates (0x45b000: the tooltip claim cleared, its time added, its
   systems and objects updated) and, when its result (+0x100) is set, the process ends with it. */
import { MAP_CLASSES } from './mapui.ts'
import { uiDraw, uiPreDraw } from './scene.ts'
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
import {
  UI_CLASSES,
  UIButton,
  UILabel,
  UISlider,
  UITimeTrigger,
  cursor,
  drawCursor,
  hover,
  input,
  type UIReceiver,
} from './ui.ts'
import { tr } from './engine/strings.ts'
import { has } from './archive.ts'
import { additions, parse, Cur, get, lists, type SList } from './sexp.ts'
import { setVolumes } from './engine/sound.ts'
import * as prof from './profiles.ts'
import { KeyBinder } from './keys.ts'
import { loadScores, saveScores, addScore, scoreName, scoreOf } from './highscores.ts'

/** the two players' choice: DAT_0053a250 and DAT_00525a90 their grannies (0 Granny, 1 Mavis, 2 Kamila), DAT_0053a24a
    and DAT_0053a24b their being ready */
const multi = { p1: 0, p2: 1, ready1: false, ready2: false }
/** DAT_0053a254: the high scores table shown (0 the local one) */
const scoreSet = { n: 0 }
import { Background } from './game/objects.ts'
import {
  adventures,
  adventure,
  advLevel,
  record,
  mine,
  readAdventures,
  readMultiAdventure,
  loadProgress,
  saveProgress,
  resetProgress,
  flairWon,
  setWorld,
  worldCollected,
  worldCollectibles,
} from './progress.ts'
import { play as playSound } from './engine/sound.ts'
import { Finishing, LevelResult, ModalResult } from './game/codes.ts'

/** the worlds and flairs the overmap shows (DAT_0053a244, DAT_0053a22c): the progress's, as the last fly-ins left them */
const shown = { worlds: [true, false, false, false, false, false], flairs: Array<boolean>(24).fill(false) }
/** DAT_00525a94: the world whose cutscene just ended, its next one to fly in after the flair (-1: none) */
const cutWorld = { n: -1 }
/** DAT_005304dc: the level played */
export const levelNumber = { n: 1 }
/** a cutscene's caption (UITutorial, a UIDecoredLabel) as SKIP sees it */
type Caption = GameObject & { fadeOutStart: number; t: number; finish(): void }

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
  for (const [n, c] of Object.entries(MAP_CLASSES)) m.register(n, c)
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
  else if (o.cls === 'UISlider') (o as UISlider).receiver = m
  else if (o.cls === 'UITimeTrigger') (o as UITimeTrigger).receiver = m
}

/** 0x45afa0 (the menu's and the modal manager's): a slider's volume, as BASS takes it (whole percents) */
function setVolume(code: string, v: number) {
  const p = prof.player
  if (!p) return
  if (code === 'SVOL') p.sfx = Math.fround(v)
  else if (code === 'MVOL') p.music = Math.fround(v)
  else return
  setVolumes(Math.trunc(p.sfx * 100) / 100, Math.trunc(p.music * 100) / 100)
}

/* The port's reset (not in the game, as SG3's): on the options menus, above Back, as Back is, worded as the keys menu's
   own reset (its SDEF button's text); RSET sets the profile's volumes and keys to a new profile's (profiles.ts:
   resetToDefaults) */
function keysResetText(l: SList): string | undefined {
  for (const [x] of lists(l)) {
    const ev = get(get(x, 'Data'), 'clickEvent')
    if (ev?.[1] === 'SDEF') {
      const t = get(get(x, 'TEXT'), 'text')?.[1]
      if (typeof t === 'string') return t
    }
    const inner = keysResetText(x)
    if (inner !== undefined) return inner
  }
  return undefined
}
const RESET = () => `(Objects
  (UIMenuTextButton
    (POSI (position 183 480))
    (TEXT (text "${(keysResetText(parse('menus/keys.txt')) ?? '').replace(/"/g, '\\"')}") (scale 0.7) (color 255 200 0))
    (Data (clickEvent RSET) (regionFromText ))
  )
)`
additions.set('menus/options.txt', RESET)
additions.set('menus/ingame_options_menu.txt', RESET)

/** the level's values for the HUD (UserInterface 0x48a2e0 reads the level's): set by the level */
export const hud: { value: ((code: string) => string | undefined) | null } = { value: null }

/* ---- the modal screens ---- */
export class UserInterface extends ObjectsManager implements UIReceiver {
  result = ModalResult.None // +0x100
  texts = ['', '', ''] // +0x124, +0x140, +0x15c: MSGT, MSG2, MSG3
  /** drawn into the level's canvas (the level's background) rather than shown as the page's elements */
  canvas: boolean
  constructor(canvas = false) {
    super()
    this.canvas = canvas
    setup(this)
  }
  override preDraw() {
    if (this.canvas) super.preDraw()
    else uiPreDraw(this)
  }
  override draw() {
    if (this.canvas) super.draw()
    else uiDraw(this)
  }
  override add(o: GameObject) {
    super.add(o)
    receive(this, o, ['UIBitmapButton', 'UITextButton', 'UIButton', 'UIFlash'])
  }
  keys = new KeyBinder(f => this.load(f, false)) // +0x108
  /** 0x489e00 */
  async message(code: string, param?: unknown) {
    if (code === 'KEYS') this.texts[0] = tr('Back to Options')
    else if (code === 'BYES') return void (this.result = ModalResult.Yes)
    else if (code === 'BNO\0' || code === 'BNO') return void (this.result = ModalResult.No)
    else if (code === 'BHIS') return void (this.result = ModalResult.HighScores)
    else if (code === 'FULL') return void toggleFullscreen()
    else if (code === 'MENU') return void (await showModal('menus/ingame_options_menu.txt', '', false))
    else if (code === 'BKGM') return void (this.result = ModalResult.Done)
    else if (code === 'QUIT') {
      this.result = ModalResult.Done
      const { theLevel } = await import('./game/level.ts')
      const L = theLevel()
      if (L) L.result = LevelResult.MainMenu
      return
    } else if (code === 'RSTR') {
      const { theLevel } = await import('./game/level.ts')
      const L = theLevel()
      this.result = ModalResult.Done
      if (!L) return
      const levs = L.levs()
      // 0x468f20: the whole level again (a true tutorial: skipped, done)
      if (!levs.tutorial()) {
        if (L.file) await L.load(L.file, true)
      } else levs.finishing = Finishing.Asked
      return
    } else if (code === 'RSET') {
      if (prof.player) prof.resetToDefaults(prof.player)
      const { theLevel } = await import('./game/level.ts')
      theLevel()?.levs().keysAgain()
      return
    } else if (code === 'INOK') {
      const { theLevel } = await import('./game/level.ts')
      theLevel()?.levs().keysAgain()
      await this.load('menus/ingame_options_menu.txt', true)
      return
    }
    // (EQUI: the editor's; POST: the high scores' posting, not here)
    void param
    await this.keys.message(code)
  }
  /** 0x48a2e0 */
  value(code: string) {
    if (code === 'MSGT') return this.texts[0]
    if (code === 'MSG2') return this.texts[1]
    if (code === 'MSG3') return this.texts[2]
    if (code === 'SVOL') return fmtFloat(prof.player?.sfx ?? 0)
    if (code === 'MVOL') return fmtFloat(prof.player?.music ?? 0)
    if (code === 'FULL') return tr(fullscreen() ? 'Switch to Windowed' : 'Switch to Fullscreen')
    // (the modal manager's binder never blinks: a waiting key's text is gone)
    return hud.value?.(code) ?? this.keys.value(code, false) ?? ''
  }
  setValue(code: string, v: number) {
    setVolume(code, v)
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
    if (modal!.result !== ModalResult.None) {
      this.running = false
      this.result = modal!.result
      modal!.result = ModalResult.None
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
      this.result = ModalResult.None
    }
  }
}
/** 0x489d80 + 0x402300: a modal screen run to its end */
export const showModal = (file: string, text = '', drawUnder = true, once = false) =>
  run(new ModalProc(file, text, drawUnder, once))

/* ---- the menu ---- */
export class Menu extends ObjectsManager implements UIReceiver {
  override preDraw() {
    uiPreDraw(this)
  }
  override draw() {
    uiDraw(this)
  }
  result = ModalResult.None // +0x100
  t = 0 // +0x140
  onOk = '' // +0x10: the event a text input's OK sends (INOK)
  onCancel = '' // +0x14: and its cancel (INCA)
  newSlot = 0 // DAT_0053a24c: the profile slot a name entered goes to
  keys = new KeyBinder(f => this.load(f, false)) // +0x12c
  page = 0 // +0x108: a list's page (the high scores')
  perPage = 0 // +0x10c
  lastPage = 0 // +0x110
  constructor() {
    super()
    setup(this)
  }
  override add(o: GameObject) {
    super.add(o)
    receive(this, o, ['UITextButton', 'UIBitmapButton', 'UIFlash'])
    if (o.name === 'UITutorial') this.captions.push(o as Caption)
  }
  override remove(o: GameObject) {
    super.remove(o)
    const i = this.captions.indexOf(o as Caption)
    if (i >= 0) this.captions.splice(i, 1)
  }
  /** 0x45b000 */
  async step(dt: number) {
    hover.claimed = false
    this.t = Math.fround(this.t + dt)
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

  /** 0x45c0a0: the world map's arrow at its first level not done (else its first) */
  arrowToFirst() {
    const arrow = this.byId('ARRW') as (GameObject & { dots: Map<number, unknown>; setLevel(n: number): void }) | undefined
    if (!arrow) return
    const levels = [...arrow.dots.keys()].sort((a, b) => a - b)
    let n = levels[0]
    for (const l of levels)
      if (!record(l).done) {
        n = l
        break
      }
    if (n !== undefined) arrow.setLevel(n)
  }
  /** 0x45bf30: a flair won: its sound, the overmap, the world zooming out of its map and the flair flying in */
  async showFlair() {
    const s = ['copperflair_unlock', 'silverflair_unlock', 'goldflair_unlock', 'platinumflair_unlock'][flairWon.flair]
    if (s) playSound(s)
    await this.load('menus/overmap.txt', true)
    const fx = this.byId('FXW' + (flairWon.world + 1)) as (GameObject & { zoomOutEvent: string }) | undefined
    if (fx) {
      fx.zoomOutEvent = 'ZOF' + (flairWon.world + 1)
      this.system<MessageSystem>('MSGS')!.post(fx, 'ZOO' + (flairWon.world + 1), 0)
    }
  }
  /** STLV (0x45e190): level `n` played: the loading screen, its file into the level, the game; then by its result:
      the main menu, the map again, the high scores, the cutscene of the world it opened (2..7); else (the
      game saved) the arrow off to the first level it unlocks, or the flair it won shown */
  async playLevel(n: number) {
    playSound('level_select')
    await showModal('menus/loading.txt', '', true, true)
    levelNumber.n = n
    const a = adventures[adventure]
    const l = advLevel(a, n)
    const next = l.unlocks.length ? l.unlocks[0] : -1
    const arrow = this.byId('ARRW') as (GameObject & { setLevel(n: number): void; walkTo(n: number): void }) | undefined
    arrow?.setLevel(n)
    const { playLevel, clearTop } = await import('./game/level.ts')
    resetTimer()
    const r = await playLevel('levels/' + l.file, n)
    resetTimer()
    clearTop()
    if (r === LevelResult.MainMenu) await this.load('menus/main_menu.txt', true)
    else if (r === LevelResult.MapAgain) {
      /* the map again */
    } else if (r === LevelResult.HighScores) await this.message('HIGH')
    else if (r >= LevelResult.WorldOpened && r <= LevelResult.WorldOpened + 5)
      await this.load(`menus/cutscenes/cutscene_0${r - 1}.txt`, true)
    else {
      saveProgress()
      if (flairWon.flair < 0) {
        const ar = this.byId('ARRW') as (GameObject & { walkTo(n: number): void }) | undefined
        if (ar && next >= 0) ar.walkTo(next)
      } else await this.showFlair()
    }
  }
  /** MPLC (0x45e190): the two players' game: levels_multi's levels from the first, each followed (while there is a
      next one) by menus/ask_next_multi.txt (yes: the next one); then the main menu. 10 lives, the grannies the ones
      chosen */
  async playMulti(n: number) {
    levelNumber.n = n
    readMultiAdventure()
    loadProgress(prof.player!.slot)
    mine().lives = 10
    const names = ['Granny', 'Mavis', 'Kamila']
    this.clear()
    await showModal('menus/loading.txt', '', true, true)
    const { playLevel, clearTop } = await import('./game/level.ts')
    let i = 1
    for (;;) {
      resetTimer()
      const file = 'levels_multi/' + i + '.txt'
      await playLevel(file, i, [names[multi.p1], names[multi.p2]])
      resetTimer()
      clearTop()
      i++
      if (!has('levels_multi/' + i + '.txt')) break
      const r = await showModal('menus/ask_next_multi.txt', tr(''), true)
      if (r !== ModalResult.Yes) break
    }
    await this.load('menus/main_menu.txt', true)
  }
  /** 0x45b180 (SKIP): a cutscene's captions past and the one showing done (its voice stopped), and every object
      moved on to where that one fades out */
  async skip() {
    let fos = 0,
      t = 0
    do {
      if (!this.captions.length) return
      const c = this.captions.shift()!
      fos = c.fadeOutStart
      t = c.t
      c.finish()
    } while (fos <= t)
    for (const o of [...this.objects]) {
      const r = o.update(Math.fround(fos - t))
      if (typeof r !== 'boolean') await r
    }
  }
  captions: Caption[] = [] // +0x11c: the UITutorial labels, in the file's order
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
    const wo = /^WOR([1-6])$/.exec(code)
    if (wo) return shown.worlds[+wo[1] - 1] ? '1' : '0'
    const fl = /^FL([1-6])([1-4])$/.exec(code)
    if (fl) return shown.flairs[(+fl[1] - 1) * 4 + +fl[2] - 1] ? '1' : '0'
    const ar = /^ARR([1-6])$/.exec(code)
    if (ar) {
      // the pointer at the last world open (none while its world's zoom runs)
      const n = +ar[1] - 1
      const fx = this.byId('FXW' + ar[1]) as (GameObject & { active?: boolean }) | undefined
      if (fx && fx.active) return '0'
      if (n === 5) return shown.worlds[5] ? '1' : '0'
      return shown.worlds[n] && !shown.worlds[n + 1] ? '1' : '0'
    }
    const toc = /^TOC([1-6])$/.exec(code)
    if (toc) return worldCollected(+toc[1] - 1) + '/' + worldCollectibles(+toc[1] - 1)
    switch (code) {
      case 'CTEN':
        return record(1).done ? '1' : '0'
      case 'TOTS':
      case 'MP1T':
        return String(mine().score)
      case 'LIVE':
        return String(mine().lives)
      case 'PLLE':
      case 'RPLE': {
        const arrow = this.byId('ARRW') as (GameObject & { level: number }) | undefined
        const done = record(arrow ? arrow.level : 0).done
        return (code === 'RPLE') === done ? '1' : '0'
      }
      case 'LNAL':
        return String(levelNumber.n)
      case 'PAGE':
        return 'Page ' + (this.page + 1) + '/' + (this.lastPage + 1)
      case 'NEPE':
        return this.page < this.lastPage ? '1' : '0'
      case 'PRPE':
        return 0 < this.page ? '1' : '0'
      case 'HSLC':
        return '0'
      case 'MPLC':
        return multi.ready1 && multi.ready2 ? '1' : '0'
    }
    const mu = /^(MU|CU)([12])([1-3])$/.exec(code)
    if (mu) {
      const one = mu[2] === '1'
      const on = (one ? multi.p1 : multi.p2) === +mu[3] - 1
      if (mu[1] === 'MU') return on ? '1' : '0'
      return on && !(one ? multi.ready1 : multi.ready2) ? '1' : '0'
    }
    const ad = /^AD0(\d)$/.exec(code)
    if (ad) {
      const i = this.perPage * this.page + +ad[1]
      return i < adventures.length ? adventures[i].name : ''
    }
    const ln = /^LN0(\d)$/.exec(code)
    if (ln) {
      const i = this.perPage * this.page + +ln[1]
      if (!(i < adventures.length)) return ''
      const n = adventures[i].levels.size
      return n + ' ' + tr(n === 1 ? 'level' : 'levels')
    }
    const id = /^ID0(\d)$/.exec(code)
    if (id) return scoreName(scoreSet.n, this.perPage * this.page + +id[1])
    const hs = /^HS0(\d)$/.exec(code)
    if (hs) return String(scoreOf(scoreSet.n, this.perPage * this.page + +hs[1]))
    // the keys' texts (blinking: on the first half of each second, 0x45b000)
    return this.keys.value(code, this.t % 1 < 0.5) ?? ''
  }

  setValue(code: string, v: number) {
    setVolume(code, v)
  }

  /** 0x45e190: the menu's events */
  async message(code: string, param?: unknown): Promise<void> {
    const cut = /^CUT([1-6])$/.exec(code)
    if (cut) {
      // after a world's cutscene: the overmap, its world zooming out (then the next one flying in), or its flair
      const n = +cut[1]
      await this.load('menus/overmap.txt', true)
      if (flairWon.flair < 0) await this.message('WOO' + n)
      else {
        await this.showFlair()
        cutWorld.n = n - 1
      }
      return
    }
    const cu7 = /^CU7([1-4])$/.exec(code)
    if (cu7) {
      await this.load(`menus/cutscenes/cutscene_07_0${+cu7[1] + 1}.txt`, true)
      return
    }
    const zow = /^ZOW([1-6])$/.exec(code)
    if (zow) {
      const fx = this.byId('FXW' + zow[1])
      if (fx) this.system<MessageSystem>('MSGS')!.post(fx, code, 0)
      return
    }
    const zoo = /^ZOO([1-6])$/.exec(code)
    if (zoo) {
      await this.load('menus/overmap.txt', true)
      await this.byId('FXW' + zoo[1])?.message(code, 0)
      return
    }
    const woo = /^WOO([1-6])$/.exec(code)
    if (woo) {
      await this.load('menus/overmap.txt', true)
      const fx = this.byId('FXW' + woo[1]) as (GameObject & { zoomOutEvent: string }) | undefined
      if (fx) {
        fx.zoomOutEvent = 'ZOE' + (+woo[1] + 1)
        await fx.message('ZOO' + woo[1], 0)
      }
      return
    }
    const zew = /^ZEW([1-6])$/.exec(code)
    if (zew) {
      await this.load(`menus/world_${zew[1]}.txt`, true)
      resetTimer()
      await this.step(0)
      setWorld(+zew[1] - 1)
      this.arrowToFirst()
      return
    }
    const zoe = /^ZOE([1-6])$/.exec(code)
    if (zoe) {
      const n = +zoe[1] - 1
      if (!shown.worlds[n]) {
        const fx = this.byId('FXU' + zoe[1])
        if (fx) this.system<MessageSystem>('MSGS')!.post(fx, code, 0)
        shown.worlds[n] = true
      }
      return
    }
    const zof = /^ZOF([1-6])$/.exec(code)
    if (zof) {
      const fx = this.byId('FXU' + zof[1])
      if (fx) {
        this.system<MessageSystem>('MSGS')!.post(fx, 'ZOF' + (flairWon.flair + 1), 0)
        flairWon.flair = -1
        flairWon.world = -1
        const r = fx.update(0)
        if (typeof r !== 'boolean') await r
      }
      shown.flairs = [...mine().flairs]
      return
    }
    switch (code) {
      case 'MORE':
        // the More Adventures list: the saved-games folder's adventures (none here), five a page
        readAdventures(false)
        this.page = 0
        this.perPage = 5
        this.lastPage = Math.trunc(Math.max(adventures.length - 1, 0) / 5)
        await this.load('menus/adventures_menu.txt', false)
        return
      case 'HIGH':
        this.page = 0
        this.perPage = 10
        this.lastPage = 9
        loadScores()
        await this.load('menus/highscores.txt', false)
        return
      case 'SS01':
      case 'SS02':
      case 'SS03':
      case 'SS04':
      case 'SS05':
        scoreSet.n = +code[3] - 1
        return
      case 'NEXT':
        this.page = Math.min(this.page + 1, this.lastPage)
        return
      case 'PREV':
        this.page = Math.max(this.page - 1, 0)
        return
      case 'WINN':
        // the game won: its score in; the first time the winner's screen, after that the menu
        if (prof.player) addScore(prof.player.name, mine().score)
        saveScores()
        if (!mine().b42) {
          mine().b42 = 1
          saveProgress()
          await this.load('menus/winner.txt', true)
        } else await this.load('menus/main_menu.txt', true)
        return
      case 'KEYS':
        this.onOk = 'OPTS'
        msg.t = tr('Back to Options')
        await this.keys.message(code)
        return
      case 'PLAY':
        readAdventures()
        loadProgress(prof.player!.slot)
        await this.load('menus/play_menu.txt', false)
        resetTimer()
        return
      case 'CUSC':
        await this.message('CONT', param)
        return
      case 'STCO':
        // a new game: the old game's score to the high scores first (with the online tables: asked to post it)
        if (prof.player) addScore(prof.player.name, mine().score)
        saveScores()
        resetProgress()
        saveProgress()
        await this.load('menus/cutscenes/cutscene_start.txt', true)
        return
      case 'STRT':
        if (!record(1).done) await this.message('STCO', param)
        else {
          this.onOk = 'STCO'
          this.onCancel = 'PLAY'
          await this.load('menus/start_new_game.txt', true)
        }
        return
      case 'CONT':
        await showModal('menus/loading.txt', '', true, true)
        await this.load('menus/overmap.txt', true)
        resetTimer()
        shown.worlds = [...mine().worlds]
        shown.flairs = [...mine().flairs]
        return
      case 'STLP': {
        const arrow = this.byId('ARRW') as (GameObject & { level: number }) | undefined
        await this.message('STLV', arrow?.level)
        return
      }
      case 'STLV':
        await this.playLevel(Number(param))
        return
      case 'ENDW':
        await showModal('menus/world_unlocked.txt', '', true)
        return
      case 'ENDF':
        await showModal('menus/flair_unlocked.txt', '', true)
        if (cutWorld.n >= 0) {
          await this.message('ZOE' + (cutWorld.n + 2))
          cutWorld.n = -1
        }
        return
      case 'SKIP':
        await this.skip()
        return
      case 'BACK':
        await this.load('menus/main_menu.txt', false)
        return
      case 'QUIT':
        await this.load('menus/ask_quit.txt', true)
        return
      case 'QUIC':
        this.result = ModalResult.Done
        return
      case 'OPTS':
        await this.load('menus/options.txt', false)
        return
      case 'RSET':
        if (prof.player) prof.resetToDefaults(prof.player)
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
        multi.ready1 = multi.ready2 = false
        await this.load('menus/multi_choose_granny.txt', false)
        return
      case 'MPLC':
        await this.playMulti(Number(param ?? 0))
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
    // the two players choosing their grannies: their left/right keys (or MU1L...) the next one not the other's,
    // their use keys (MU1U, MU2U) ready (their FLI1/FLI2 flying in)
    const k = prof.player?.keys
    const press = (i: number, ev: string) => code === ev || (k !== undefined && code === String(k[i]) && param === 'PRES')
    if (press(6, 'MU1L')) {
      if (!multi.ready1)
        do {
          multi.p1--
          if (multi.p1 < 0) multi.p1 = 2
        } while (multi.p1 === multi.p2)
      return
    }
    if (press(7, 'MU1R')) {
      if (!multi.ready1)
        do multi.p1 = (multi.p1 + 1) % 3
        while (multi.p1 === multi.p2)
      return
    }
    if (press(11, 'MU2L')) {
      if (!multi.ready2)
        do {
          multi.p2--
          if (multi.p2 < 0) multi.p2 = 2
        } while (multi.p1 === multi.p2)
      return
    }
    if (press(12, 'MU2R')) {
      if (!multi.ready2)
        do multi.p2 = (multi.p2 + 1) % 3
        while (multi.p1 === multi.p2)
      return
    }
    if (press(10, 'MU1U') || press(15, 'MU2U')) {
      const one = press(10, 'MU1U')
      if (one) multi.ready1 = !multi.ready1
      else multi.ready2 = !multi.ready2
      const fx = this.byId(one ? 'FLI1' : 'FLI2')
      if (fx && (one ? multi.ready1 : multi.ready2)) fx.message('ZOE1', 0)
      return
    }
    const ap = /^AP0(\d)$/.exec(code)
    if (ap) {
      // an adventure picked (there are none here to pick: menus/select_level.txt and its PRAL, NEAL, STAL are not
      // ported)
      return
    }
    const nd = /^NDP([1-5])$/.exec(code)
    if (!nd) {
      await this.keys.message(code)
      return
    }
    {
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
        if (r === ModalResult.Yes) {
          prof.remove(i)
          for (let s = 0; s < 5; s++) if (prof.choose(s)) return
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
    if (this.menu!.result !== ModalResult.None) {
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
