/* The application (DAT_0043fa50; ctor 0x40cf00, vtable 0x4354d4, with its callback objects at +0xe0 (0x4354b8: the
   menus' commands, texts and settings), +0xe4 (0x4354b4: keys) and +0xe8 (0x4354ac)), as far as the menus and the
   frame see it: the settings, the level list, the toggles, the texts the pages ask for, the commands their links send,
   and the frame (0x40dec0) that runs the game under the menu.
   The game is the full version: WildTangent's licence state (DAT_0043fa6c+0x70) is 0, so the demo pages and the
   unlock and buy screens never show. Contest Mode is offered as if WildTangent's leaderboard (+0x191) were there, but
   without its online parts (offline()). */
import { node, val } from './db.ts'
import { text, has } from './archive.ts'
import { parseXml, at, child, textOf, type XNode } from './xml.ts'
import { MenuDialog, mouse, cursor, type MenuApp, type Layers, type FrameTexts, type Backdrop } from './menu.ts'
import { buildPages, artOf, type Widget } from './ui.ts'
import { volumes, setMusic, getMusic } from './audio.ts'
import { progress, saveSettings, setFullscreen, isFullscreen, fsAvailable } from './settings.ts'
import type { Game } from './game/game.ts'

/** one entry of the level list (app+0xf8, 0x4105b0) */
type CursorCell = { x: number; y: number; w: number; h: number; px: number; py: number }
export type MapEntry = { file: string; skin: string; name: string }

const ftol = Math.trunc

/** Contest Mode without WildTangent's online parts: its page loses "Show High Scores" and the "latest contests" line, and
    its game over page loses its link to post the score, its other link (to the game over page) worded as grannydied's
    Continue */
function offline() {
  const pages = node('ui/pages')
  const t = child(pages, 'tournament')
  if (t) t.kids = t.kids.filter(k => k.attrs.target !== 'show_highscores' && k.tag !== 'desc')
  const go = child(pages, 'tournament_gameover')
  if (go) {
    go.kids = go.kids.filter(k => k.attrs.target !== 'gameover_postscore')
    // worded as the game's other way on after a level ends: grannydied's Enter link
    const cont = child(pages, 'grannydied')?.kids.find(k => k.attrs.key === '13')?.attrs.text
    if (cont) for (const k of go.kids) if (k.attrs.target === 'gameover') k.attrs.text = cont
  }
}

/* (not in the original: SG1 and SG2's pages take no Escape) Escape on a page follows its way back, the link SG3's ui.txt
   marks with key="27" on the same pages: Back, No, Cancel. The main menu (SG3's goes to a "quit?" page this game does not
   have), the pages that only go on (results, game over) and a page with a text box (as SG3) keep none; in a level,
   Escape opens and closes the in-game menu itself (the app's keys). */
const ESCAPE: Record<string, string> = {
  tournament: '/mainmenu',
  newgame: '/mainmenu',
  newmini: '/mainmenu',
  credits: '/mainmenu',
  options: '/mainmenu',
  ingame_options: '/ingame',
  end_confirm: '/ingame',
  end_confirm_q: '/none',
  restart_confirm: '/ingame',
  tutorial_restart_confirm: '/ingame',
  nobonusskip_confirm: '/ingame',
  nomorelives_confirm: '/ingame',
}
function escapeKeys(pages: XNode | null) {
  for (const [p, t] of Object.entries(ESCAPE)) {
    const l = child(pages, p)?.kids.find(k => k.attrs.target === t)
    if (l) l.attrs.key = '27'
  }
}

export class App implements MenuApp {
  maps: MapEntry[] = [] // +0xf8
  selected = 0 // +0x124: the level selector's level (a float)
  menu!: MenuDialog
  game: Game | null = null // DAT_0043fa54
  msg = ['', '', ''] // +0x68, +0x70, +0x78
  private bg: { key: string; w: number; h: number } | null = null // +0x164: the menus' background when no game is up
  private bgX = 0 // +0x168
  /** app.txt <mouse> (+0x170 arrow, +0x174 hand): the image, and each cursor's cell and hot spot */
  cursor!: { art: { key: string }; arrow: CursorCell; hand: CursorCell }
  /* 0x4105b0: /mapset's maps in order (a map whose file is missing is left out); a level that is neither a tutorial nor a
     bonus level is named "<n>. <its name>", n counting those levels from 1 */
  private readMaps() {
    this.maps = []
    let n = 1
    for (const m of node('mapset')?.kids ?? []) {
      if (m.tag !== 'map') continue
      const file = textOf(m)
      const path = 'assets/maps/' + file
      if (!has(path)) continue
      let name = textOf(at(parseXml(text(path)), 'map/name'))
      if (!file.includes('bonus') && !file.includes('tutorial')) name = `${n++}. ${name}`
      this.maps.push({ file, skin: val(m, 'skin') ?? '', name })
    }
  }
  init(game: Game) {
    this.readMaps()
    this.selected = progress.highest
    this.game = game
    this.menu = new MenuDialog(this)
    offline()
    escapeKeys(node('ui/pages'))
    if (!buildPages(name => this.toggle(name))) throw new Error('the menus did not build')
    const m = node('application/mouse')
    const cell = (k: string) => {
      const a = child(m, k)!.attrs
      return { x: +a.x, y: +a.y, w: +a.w, h: +a.h, px: +a.px, py: +a.py }
    }
    this.cursor = { art: artOf(child(m, 'image'))!, arrow: cell('arrow'), hand: cell('hand') }
    this.bg = artOf({
      tag: 'background',
      attrs: { bitmap: 'assets/graphics/ui/background.png' },
      kids: [],
      text: '',
      parent: null,
    })
    this.menu.open('mainmenu')
  }

  /* ---- the toggles (0x40fbe0) ---- */
  toggle(name: string) {
    switch (name) {
      case 'download':
        return true // licence state 0
      case 'fullscreenavaliable':
        return fsAvailable()
      case 'highscores':
        return true // WildTangent's leaderboard is there: its Contest Mode, without the leaderboard (see offline())
      default:
        return false // online_demo, download_demo, download_hasmoreinfo (no moreInfoURL)
    }
  }

  /* ---- texts (0x40f8f0) ---- */
  usertext(name: string): string {
    const g = this.game
    switch (name) {
      case 'current_selected_level': {
        // 0x410490 -> 0x410410: the name of the level the selector is on
        const i = ftol(this.selected)
        const e = this.maps[Math.max(0, Math.min(i, this.maps.length))]
        if (!e) {
          progress.highest = 4
          return 'error'
        }
        return e.name
      }
      case 'togglefs':
        return isFullscreen() ? 'Switch to Windowed Mode' : 'Switch to Fullscreen'
      case 'results0':
      case 'results1':
      case 'results2':
      case 'results3':
        return g?.bonusResult(+name.slice(-1)) ?? ' '
      case 'points':
        return String(g?.score ?? 0)
      case 'label_points':
        return 'Total Points : ' + (g?.score ?? 0)
      case 'timer_points':
        return 'Bonus Timer : ' + Math.trunc(ftol(g?.timer ?? 0) / 10)
      case 'flowers_found':
        return g?.flowersText() ?? ''
      case 'ranking':
        return g?.ranking() ?? ''
      case 'msg1':
        return this.msg[0]
      case 'msg2':
        return this.msg[1]
      case 'msg3':
        return this.msg[2]
    }
    return 'Not Handled'
  }
  /** 0x410410: the name the HUD shows for the level at `i` of the list */
  levelName(i: number) {
    const e = this.maps[i < 0 ? 0 : Math.min(i, this.maps.length)]
    if (!e) {
      progress.highest = 4
      return 'error'
    }
    return e.name
  }
  /** 0x410570: a level reached: the highest level goes up to it, and the selector to the highest */
  reached(i: number) {
    if (progress.highest < i) progress.highest = i
    if (this.maps.length <= progress.highest) progress.highest = this.maps.length - 1
    this.selected = progress.highest
  }
  /** (the dev tools') level `i` done: the next one becomes reachable, as finishing it would make it, and it is saved */
  completeLevel(i: number) {
    this.reached(Math.min(i + 1, this.maps.length - 1))
    this.save()
    this.menu.refresh()
  }
  /** 0x40dc00 */
  save() {
    saveSettings()
  }
  /** 0x40f340: Granny died (only while no menu is up): a life goes, and a page says how, or the game is over */
  grannyDied(m1: string, m2: string, m3: string) {
    const g = this.game
    if (!g || this.menu.busy()) return
    this.msg = [m1, m2, m3]
    g.setLives(g.lives - 1)
    this.menu.open(g.lives < 1 ? (g.tournament ? 'tournament_gameover' : 'gameover') : 'grannydied')
  }
  /** a UILevelPreviewPane's callback (0x40f8f0 "highest_level"): the file of the selector's level */
  callback(name: string) {
    if (name !== 'highest_level') return ''
    const i = Math.min(ftol(this.selected), this.maps.length)
    return this.maps[i]?.file ?? 'err'
  }

  /* ---- settings (get 0x410020, set 0x40fe10) ---- */
  getSetting(name: string): number {
    switch (name) {
      case 'sfxvolume':
        return volumes.sfx
      case 'musicvolume':
        return Math.fround(getMusic() * Math.fround(1 / 255))
      case 'voicevolume':
        return volumes.voice
      case 'selected_level':
        return Math.fround(this.selected / (this.maps.length - 1))
      case 'volume_speed':
        return Math.fround(0.1)
    }
    return 0.5
  }
  private get top() {
    return Math.max(progress.highest, 3) // the selector reaches the highest level, and always the first three
  }
  /** a volume changed: the original keeps it in memory and writes settings.dat when the game closes (the app's dtor
      0x40d080); a page has no reliable moment of closing, so here the file is written at once */
  private volumesChanged() {
    saveSettings()
    this.menu.refresh()
  }
  setSetting(name: string, v: number) {
    const unit = (x: number) => (1 < x ? 1 : x < 0 ? 0 : x)
    switch (name) {
      case 'sfxvolume':
        volumes.sfx = unit(v)
        return saveSettings()
      case 'musicvolume':
        setMusic(ftol(Math.fround(v * 255)))
        return saveSettings()
      case 'voicevolume':
        volumes.voice = unit(v)
        return saveSettings()
      case 'selected_level': {
        let s = Math.fround(this.maps.length * v)
        if (this.top < s) s = this.top
        if (s < 0) s = 0
        if (this.maps.length <= s) s = this.maps.length - 1
        this.selected = s
        this.menu.refresh()
        return
      }
    }
  }

  /* ---- commands (0x40e500) ---- */
  command(t: string, _from?: Widget) {
    const g = this.game
    const open = (p: string) => this.menu.open(p)
    switch (t) {
      case 'quit':
        // the game closes; here the page goes back to the site's front page
        saveSettings()
        location.href = '../'
        return
      case 'start_game':
        open('none')
        g?.setLives(5)
        g?.start(ftol(this.selected))
        return
      case 'newtournament':
        // (the licence's count of games played, app+0x104, is left out)
        open('none')
        g?.setLives(1)
        g?.startContest(3)
        return
      case 'inc_sfx':
        volumes.sfx = Math.min(1, Math.fround(volumes.sfx + Math.fround(0.1)))
        this.volumesChanged()
        return
      case 'dec_sfx': {
        const v = Math.fround(volumes.sfx - Math.fround(0.1))
        volumes.sfx = v < 0 ? 0 : v
        this.volumesChanged()
        return
      }
      case 'inc_music':
        setMusic(Math.min(0xff, getMusic() + 0x19))
        this.volumesChanged()
        return
      case 'dec_music':
        setMusic(Math.max(0, getMusic() - 0x19))
        this.volumesChanged()
        return
      case 'inc_voice':
        volumes.voice = Math.min(1, Math.fround(volumes.voice + Math.fround(0.1)))
        this.volumesChanged()
        return
      case 'dec_voice': {
        const v = Math.fround(volumes.voice - Math.fround(0.1))
        volumes.voice = v < 0 ? 0 : v
        this.volumesChanged()
        return
      }
      // (not in the game: as SG3's port has it) the volumes' defaults (those of a missing settings.dat)
      case 'reset_volume':
        volumes.sfx = Math.fround(0.75)
        volumes.voice = 1
        setMusic(0x80)
        this.volumesChanged()
        return
      case 'inc_lvl': {
        const s = Math.fround(this.selected + 1)
        this.selected = this.top < s ? this.top : s
        this.menu.refresh()
        return
      }
      case 'dec_lvl': {
        const s = Math.fround(this.selected - 1)
        this.selected = s < 0 ? 0 : s
        this.menu.refresh()
        return
      }
      case 'togglefs':
        void setFullscreen(!isFullscreen())
        return
      case 'bonuscontinue':
        open('none')
        g?.nextLevel()
        return
      case 'retry':
        if (!g || g.lives < 1) return
        // (fixed) the original takes a life here even from the grannydied page's Continue, after its death has taken one
        // (0x40f340): only Restart Level costs a life now
        if (!g.tutorial && this.menu.name !== 'grannydied') g.setLives(g.lives - 1)
        g.restart = true
        open('none')
        return
      case 'nextlevel':
        g?.requestNext()
        open('none')
        return
      case 'reset_confirm':
        if (g && 0 < g.lives) open(g.bonus ? 'nobonusskip_confirm' : g.tutorial ? 'tutorial_restart_confirm' : 'restart_confirm')
        else open('nomorelives_confirm')
        return
      case 'show_help':
        // the game leaves fullscreen and opens its help page
        void setFullscreen(false)
        window.open('help/introduction.htm', '_blank')
        return
      case 'endgame':
        this.msg = ['', 'Quitter!', '']
        open(g?.tournament ? 'tournament_gameover' : 'gameover')
        g?.end()
        return
      case 'gameover':
        g?.end()
        open('mainmenu')
        return
    }
  }

  /** 0x40d340: the window loses the focus: a level being played pauses, and Granny's keys are let go */
  deactivate() {
    const g = this.game
    if (!g || !g.active) return
    if (!this.menu.busy()) this.menu.open('paused')
    g.blur()
  }
  /** the app's keys (0x40d3d0): O the in-game menu (open/close), Escape the window back from fullscreen (here, as in SG3,
      the in-game menu as O), F pauses and switches the screen mode, H the help, P pause/resume, Q the "end the game?" page;
      F2's screenshot is left out */
  key(code: string) {
    const g = this.game
    const playing = !!g && g.active
    switch (code) {
      case 'Escape': // as O, like SG3's Escape (in fullscreen the page holds Escape: holding it leaves fullscreen)
      case 'KeyO':
        if (!playing) return
        if (!this.menu.busy()) this.menu.open('ingame')
        else if (this.menu.name === 'ingame') this.menu.open('none')
        return
      case 'KeyF':
        if (playing && !this.menu.busy()) this.menu.open('paused')
        void setFullscreen(!isFullscreen())
        return
      case 'KeyH':
        this.command('show_help')
        return
      case 'KeyP':
      case 'MediaStop': // VK 0xb2
        if (!playing) return
        if (!this.menu.busy()) this.menu.open('paused')
        else if (this.menu.name === 'paused') this.menu.open('none')
        return
      case 'KeyQ':
      case 'BrowserBack': // VK 0xa6
        if (playing && !this.menu.busy()) this.menu.open('end_confirm_q')
        return
    }
  }

  /* ---- the frame (0x40dec0) ---- */
  frame(layers: Layers, dt: number): FrameTexts {
    const g = layers.world
    cursor.hand = false
    const game = this.game
    if (!this.menu.busy()) {
      game?.update(g, dt, layers.hud)
      game?.updateTips(layers.over, dt)
    } else if (game?.active) game.update(g, 0, layers.hud)
    let backdrop: Backdrop | null = null
    if (this.menu.busy() && !game?.active && this.bg) {
      // the background tile, moving one pixel a tick down and right (its tiles from (o - w, o - h), as far right as
      // o + w * ftol(640 / w), down past the bottom: the page's element)
      const w = this.bg.w
      this.bgX = Math.fround(this.bgX + dt)
      if (w < this.bgX) this.bgX = Math.fround(this.bgX - w)
      backdrop = { key: this.bg.key, w, h: this.bg.h, o: ftol(this.bgX) }
    }
    const menu = this.menu.draw(layers.menu, dt)
    // the level's words only when the level was drawn this frame (not the last ones left from before it ended)
    const drawn = !!game && (!this.menu.busy() || game.active)
    return {
      layers: [drawn ? game.texts : [], drawn ? game.hudTexts : [], menu],
      clip: drawn ? game.textClip : null,
      level: drawn,
      pics: layers.menu.pics,
      backdrop,
    }
  }
}

export { mouse, cursor }
