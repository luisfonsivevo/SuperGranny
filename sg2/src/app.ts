/* The application (DAT_004a1160; vtable 0x487764, with its callback objects at +0xe0 (0x48773c: the menus' commands,
   texts, toggles and settings) and +0xe4 (0x487734: keys)), as far as the menus and the frame see it: the players
   (profiles), the adventures' progress, the level list, the toggles, the texts the pages ask for, the commands their links
   send, and the frame (0x41c380) that runs the game under the menu.
   The game keeps five players, each with a name, an id (a GUID) and its own volumes, in <profiles>/profile<n>.dat
   (0x41be90 reads them all, 0x41bb50 loads one, 0x41b760 saves the current one) and the last one played in
   lastprofile.dat. An adventure's folder keeps each player's highest level in adventure.dat, by the player's id (0x4275d0,
   0x427890). Here those are kept in the browser's storage (see store()).
   Granny's Quest, the game's own adventure, is the maps 1.map.. of the data, its folder the user maps folder itself (the
   adventure named "").
   The level editor, the adventures made with it (Additional Adventures) and their sharing with Sandlot's server are left
   out, as the SG3 port leaves out SG3's: their links are there but do nothing. */
import { node } from './db.ts'
import { text, has } from './archive.ts'
import { parseXml, at, child, textOf, type XNode } from './xml.ts'
import { MenuDialog, mouse, cursor, type MenuApp, type Layers, type FrameTexts, type Backdrop } from './menu.ts'
import { buildPages, artOf, type Widget } from './ui.ts'
import { volumes, setMusic, getMusic } from './audio.ts'
import { setFullscreen, isFullscreen, fsAvailable } from './settings.ts'
import type { Game } from './game/game.ts'
import * as ww from '../../sg2.5/src/ww.ts'

/** one entry of the level list (app+0x144, 0x4277d0) */
type CursorCell = { x: number; y: number; w: number; h: number; px: number; py: number }
export type MapEntry = { file: string; skin: string; name: string }
/** a player (profile<n>.dat): version 5, the id (16 bytes, app+0x2144), the name, the sfx and voice volumes, the music
    volume (0..255) and the screen mode (not kept here) */
type Profile = { id: string; name: string; sfx: number; voice: number; music: number }

const ftol = Math.trunc
/** the level editor's and the custom adventures' commands (0x41ca10), left out */
const EDITOR = new Set([
  'leveleditor',
  'play_custom',
  'start_custom_game',
  'run_editor',
  'download_adv',
  'download_now',
  'delete_and_download',
  'create_adv',
  'delete_and_create',
  'delete_adv',
  'edit_adv',
  'share_adv',
  'share_agreed',
  'end_editor',
  'map_name_confirm',
  'editor_delete_level_confirmed',
  'inc_theme',
  'dec_theme',
  'inc_frame_music',
  'dec_frame_music',
  'change_bonus',
  'table_up',
  'table_down',
])
const PLAYERS = `${ww.GAME}-players` // the five profile<n>.dat and lastprofile.dat
const ADVENTURE = `${ww.GAME}-adventure-` // + the adventure's name: its adventure.dat
const SCORES = `${ww.GAME}-scores` // scores.dat: [name, score], highest first, at most 100

/** atoi */
const atoi = (s: string) => {
  const m = /^\s*[+-]?\d+/.exec(s)
  return m ? parseInt(m[0], 10) : 0
}
/** a score as the high scores show it: "%d", with a comma between each three digits from the right (4 digits and up) */
function grouped(n: number) {
  const s = String(n)
  if (s.length < 4) return s
  const parts: string[] = []
  for (let i = 0; i < s.length; i += 3) parts.unshift(s.slice(Math.max(s.length - (i + 3), 0), s.length - i))
  return parts.join(',')
}

function load<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key)
    return s === null ? null : (JSON.parse(s) as T)
  } catch {
    return null
  }
}
function store(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* private mode */
  }
}
/** CoCreateGuid */
const guid = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from({ length: 16 }, () => ((Math.random() * 256) | 0).toString(16).padStart(2, '0')).join('')

/* (not in the original: SG1 and SG2's pages take no Escape) Escape on a page follows its way back, the link SG3's ui.txt
   marks with key="27" on the same pages: Back, No, Cancel. The main menu (SG3's goes to a "quit?" page this game does not
   have), the pages that only go on (results, game over) and a page with a text box (as SG3) keep none; in a level,
   Escape opens and closes the in-game menu itself (the app's keys). */
const ESCAPE: Record<string, string> = {
  tournament: '/mainmenu',
  newgame_menu: '/mainmenu',
  play_game: '/mainmenu',
  play_custom_menu: '/mainmenu',
  highscores: '/mainmenu',
  delete_user0_menu: '/profile_select',
  delete_user1_menu: '/profile_select',
  delete_user2_menu: '/profile_select',
  delete_user3_menu: '/profile_select',
  delete_user4_menu: '/profile_select',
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
  maps: MapEntry[] = [] // +0x144
  selected = 0 // +0x190: the level selector's level (a float)
  highest = 0 // +0x18c: the highest level the player has reached in the adventure being played
  adventure = '' // +0x15c: the adventure's name ("" for Granny's Quest)
  main = false // +0x104: Granny's Quest is being played (not an adventure of the level editor)
  menu!: MenuDialog
  game: Game | null = null // DAT_004a1164
  msg = ['', '', ''] // +0x2104, +0x210c, +0x2114
  private bg: { key: string; w: number; h: number } | null = null // +0x2120: the menus' background when no level is up
  private bgX = 0 // +0x2124
  private active = true // +0x21dd: the window is active (0x427a90 sets it, 0x41a6d0 clears it)
  /** app.txt <mouse>: the image, and each cursor's cell and hot spot (+0x212c arrow, +0x2130 hand) */
  cursor!: { art: { key: string }; arrow: CursorCell; hand: CursorCell }
  /* the players: +0x21a4 names, +0x21d4 which exist, +0x17c the current one, +0x21de no player exists */
  private players: (Profile | null)[] = [null, null, null, null, null]
  private cur = 0
  none = true

  /* 0x424fe0(app, "assets/maps/"): the maps 1.map, 2.map, ... in order, as long as the next one is there; each entry has
     the map's <name> and <skin> */
  private readMaps() {
    this.maps = []
    for (let n = 1; has(`assets/maps/${n}.map`); n++) {
      const file = `${n}.map`
      const m = parseXml(text('assets/maps/' + file))
      this.maps.push({ file, skin: textOf(at(m, 'map/skin')), name: textOf(at(m, 'map/name')) })
    }
  }
  /** 0x41ab80 */
  init(game: Game) {
    this.readMaps()
    this.game = game
    this.readPlayers()
    this.menu = new MenuDialog(this)
    escapeKeys(node('ui/pages'))
    ww.pages(node('ui/pages')) // ww.ts: Winter Wonderland's difficulty page gets a way back
    if (!buildPages(node('ui_cutscenes/pages_cutscenes'), name => this.toggle(name))) throw new Error('the menus did not build')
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

  /* ---- the players ---- */
  /** 0x41be90: every player there is (the others are "New Player"), then the last one played, or the first there is */
  private readPlayers() {
    const s = load<{ players: (Profile | null)[]; last: number | null }>(PLAYERS)
    this.none = true
    let first = -1
    for (let i = 0; i < 5; i++) {
      const p = s?.players?.[i] ?? null
      this.players[i] = p
      if (p) {
        this.none = false
        if (first < 0) first = i
      }
    }
    const last = typeof s?.last === 'number' ? s.last : first
    if (0 <= last) {
      this.cur = last
      this.loadPlayer()
    } else this.defaults()
  }
  /** 0x41bb50: the current player's volumes; with no file, the defaults (sfx 0.75, voice 1, music 128) */
  private loadPlayer() {
    const p = this.players[this.cur]
    if (!p) return this.defaults()
    volumes.sfx = p.sfx
    volumes.voice = p.voice
    setMusic(p.music)
  }
  private defaults() {
    volumes.sfx = Math.fround(0.75)
    volumes.voice = 1
    setMusic(0x80)
  }
  /** a volume changed: the original keeps it in memory and writes the player's file when the game closes (the app's
      dtor 0x41a260), at a level's end or on a change of player; a page has no reliable moment of closing, so here the
      file is written at once */
  private volumesChanged() {
    this.savePlayer()
    this.menu.refresh()
  }
  /** 0x41b760: the current player's file (when it exists: a player not created yet has no file), and lastprofile.dat */
  savePlayer() {
    const p = this.players[this.cur]
    if (p) {
      p.sfx = volumes.sfx
      p.voice = volumes.voice
      p.music = getMusic()
    }
    store(PLAYERS, { players: this.players, last: this.cur })
  }
  /* ---- the high scores (scores.dat; the online tables 1 to 4 are never fetched here) ---- */
  /** +0x96c / +0x190c: the tables' names and scores (100 each) */
  private hs: { name: string; score: number }[][] = [0, 1, 2, 3, 4].map(() => [])
  private hsTable = 0 // +0x20dc
  private hsPage = 0 // +0x20e0
  /** 0x421920: the player's name and the score into scores.dat (only above 0, 0x421ac0): sorted by score, highest first
      (qsort, b - a), 100 kept */
  private addHighScore(score: number) {
    if (!(0 < score)) return
    const l = load<[string, number][]>(SCORES) ?? []
    l.push([this.playerName(), score])
    l.sort((a, b) => b[1] - a[1])
    store(SCORES, l.slice(0, 100))
  }
  /** 0x425870: the local table from scores.dat, the rest of its 100 places empty ('', -1) */
  private loadHighScores() {
    const l = (load<[string, number][]>(SCORES) ?? []).slice(0, 100)
    this.hs[0] = l.map(([name, score]) => ({ name, score }))
    while (this.hs[0].length < 100) this.hs[0].push({ name: '', score: -1 })
  }
  /** the entry a highscore_xxxN names: the table's, at N of the page */
  private hsEntry(name: string) {
    return this.hs[this.hsTable][atoi(name.slice(13, 14)) + this.hsPage * 10] ?? { name: '', score: 0 }
  }

  /** 0x427b90: the current player's name */
  private playerName() {
    return this.players[this.cur]?.name ?? 'New Player'
  }

  /* ---- the adventures' progress (adventure.dat) ---- */
  /** 0x4275d0: the player's highest level in the adventure; a record that is not the player's (another id) is reset to 0 */
  private progress(adventure: string, player: number): number {
    const recs = load<{ id: string; level: number }[]>(ADVENTURE + adventure) ?? []
    const me = this.players[player]?.id ?? ''
    const r = recs[player]
    if (r && r.id === me) return r.level
    recs[player] = { id: me, level: 0 }
    store(ADVENTURE + adventure, recs)
    return 0
  }
  /** 0x427890: the current player's highest level in the adventure being played */
  writeProgress(level: number) {
    const recs = load<{ id: string; level: number }[]>(ADVENTURE + this.adventure) ?? []
    recs[this.cur] = { id: this.players[this.cur]?.id ?? '', level }
    store(ADVENTURE + this.adventure, recs)
  }

  /* ---- the toggles (0x4237f0) ---- */
  toggle(name: string) {
    switch (name) {
      case 'download':
        return true
      case 'fullscreenavaliable':
        return fsAvailable()
      case 'next10':
        return this.hsPage < 9
      case 'prev10':
        return 0 < this.hsPage
    }
    const u = /^user_exists([0-4])$/.exec(name)
    if (u) return this.players[+u[1]] !== null
    if (name.startsWith('highscore_scr')) return 0 < this.hsEntry(name).score
    // online_demo, download_demo, highscores (no Contest Mode page), download_hasmoreinfo, sdk_installed (no Sandlot SDK)
    return false
  }

  /* ---- texts (0x422470) ---- */
  usertext(name: string): string {
    const g = this.game
    switch (name) {
      case 'highest_level': {
        const e = this.maps[Math.min(this.maps.length, ftol(this.selected))]
        return e ? e.file : 'err'
      }
      case 'current_selected_level':
        return (0 < this.maps.length ? `${ftol(this.selected) + 1} - ` : '') + this.levelName(ftol(this.selected))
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
        return ''
      case 'timer_points':
        return 'Total Points : ' + (g?.timePoints() ?? 0)
      case 'flowers_found':
        return g?.flowersText() ?? ''
      case 'build_number':
        return 'Build: 55'
      case 'ranking':
        return g?.ranking() ?? ''
      case 'msg1':
        return this.msg[0]
      case 'msg2':
        return this.msg[1]
      case 'msg3':
        return this.msg[2]
      case 'current_profile':
        return 'PLAYER: ' + this.playerName()
      case 'server_msg1':
      case 'server_msg2':
        // +0xec / +0xf4: the online high scores' status ("Highscores acquired"), and the custom adventures' "Select an
        // Adventure": neither here
        return ''
    }
    if (name.startsWith('highscore_num')) return String(atoi(name.slice(13, 14)) + 1 + this.hsPage * 10)
    if (name.startsWith('highscore_nam')) return this.hsEntry(name).name
    if (name.startsWith('highscore_scr')) return grouped(this.hsEntry(name).score)
    const p = /^profile([0-4])$/.exec(name)
    if (p) return this.players[+p[1]]?.name ?? 'New Player' // 0x427d10
    return 'Not Handled'
  }
  /** 0x424a40: the name of the level at `i` of the list */
  levelName(i: number) {
    const e = this.maps[i < 0 ? 0 : Math.min(i, this.maps.length)]
    return e ? e.name : 'error'
  }
  /** 0x424c40: a level reached: the highest level goes up to it (at most the last), the selector to the highest */
  reached(i: number) {
    if (this.highest < i) this.highest = i
    if (this.maps.length <= this.highest) this.highest = this.maps.length - 1
    this.selected = this.highest
    this.writeProgress(this.highest)
  }
  /** (the dev tools') level `i` of Granny's Quest done for the current player: the next one becomes reachable, as
      finishing it would make it (written to the adventure's progress) */
  completeLevel(i: number) {
    if (!this.players[this.cur]) throw new Error('no player is loaded')
    this.adventure = ''
    this.highest = this.progress('', this.cur)
    this.reached(Math.min(i + 1, this.maps.length - 1))
    this.menu.refresh()
  }
  /** 0x422310: Granny died (only while no menu is up): a life goes, and a page says how, or the game is over */
  grannyDied(m1: string, m2: string, m3: string) {
    const g = this.game
    if (!g || this.menu.busy()) return
    this.msg = [m1, m2, m3]
    g.setLives(g.lives - 1)
    this.menu.open(g.lives < 1 ? (g.tournament ? 'tournament_gameover' : 'gameover') : 'grannydied')
  }
  /** a UILevelPreviewPane's level (0x43fe60): the adventure's and the selector's (none while the list is empty) */
  preview() {
    return 0 < this.maps.length ? { adventure: this.adventure, level: ftol(this.selected) } : null
  }

  /* ---- settings (get 0x423e10, set 0x423ad0) ---- */
  getSetting(name: string): number {
    switch (name) {
      case 'sfxvolume':
        return volumes.sfx
      case 'musicvolume':
        return Math.fround(getMusic() * Math.fround(1 / 255))
      case 'voicevolume':
        return volumes.voice
      case 'selected_level':
        return this.maps.length === 0 ? 0 : Math.fround(this.selected / (this.maps.length - 1))
      case 'volume_speed':
        return Math.fround(0.1)
    }
    return 0.5
  }
  setSetting(name: string, v: number) {
    const unit = (x: number) => (1 < x ? 1 : x < 0 ? 0 : x)
    switch (name) {
      case 'sfxvolume':
        volumes.sfx = unit(v)
        return this.savePlayer()
      case 'musicvolume':
        setMusic(ftol(Math.fround(v * 255)))
        return this.savePlayer()
      case 'voicevolume':
        volumes.voice = unit(v)
        return this.savePlayer()
      case 'selected_level': {
        let s = Math.fround(this.maps.length * v)
        if (this.highest < s) s = this.highest
        if (s < 0) s = 0
        if (this.maps.length <= s) s = this.maps.length - 1
        this.selected = s
        this.menu.refresh()
        return
      }
    }
  }

  /* ---- commands (0x41ca10) ---- */
  command(t: string, _from?: Widget) {
    const g = this.game
    const open = (p: string) => this.menu.open(p)
    if (ww.command(this, t)) return // ww.ts: Winter Wonderland's commands
    switch (t) {
      case 'back':
        if (this.menu.last) open(this.menu.last) // 0x43c300: back to the page before
        return
      case 'quit':
        // the game closes; here the page goes back to the site's front page
        this.savePlayer()
        location.href = '../'
        return
      case 'play_game_cmd':
        open(this.none ? 'profile_select' : 'play_game')
        return
      case 'newgame':
        // Granny's Quest: its progress, the level list read again, the selector on the highest level reached
        this.adventure = ''
        this.highest = this.progress('', this.cur)
        this.readMaps()
        this.selected = Math.min(this.highest, this.maps.length - 1)
        open('newgame_menu')
        return
      case 'start_game':
        if (this.maps.length === 0) return
        this.startQuest(ftol(this.selected))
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
      // (not in the game: as SG3's port has it) the volumes' defaults (those of a player with no file, 0x41bb50)
      case 'reset_volume':
        volumes.sfx = Math.fround(0.75)
        volumes.voice = 1
        setMusic(0x80)
        this.volumesChanged()
        return
      case 'inc_lvl': {
        let s = Math.fround(this.selected + 1)
        const top = this.highest < 0 ? 0 : this.highest
        if (top < s) s = top
        if (this.maps.length <= s) s = Math.fround(this.maps.length - 1)
        this.selected = this.maps.length === 0 ? 0 : s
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
        // (0x422310): only Restart Level costs a life now
        if (!g.tutorial && this.menu.name !== 'grannydied') g.setLives(g.lives - 1)
        g.restart = true
        open('none')
        return
      case 'nextlevel':
        g?.requestNext()
        return
      case 'next_level_cut':
        open('none')
        g?.nextLevel()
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
      case 'moregames':
        void setFullscreen(false)
        return
      case 'endgame':
        this.msg = ['', 'Quitter!', '']
        open(this.main ? 'gameover' : 'gameover_cust')
        g?.end()
        return
      case 'gameover':
        g?.end()
        open('mainmenu')
        return
      case 'demo_finished':
        open('mainmenu')
        return
      case 'gameover_post':
        // Granny's Quest: the score into the high scores (0x421ac0), then their page; an adventure: the main menu
        if (!this.main) return open('mainmenu')
        if (ww.noHighScore(this)) return open('try_normal') // ww.ts
        this.addHighScore(g?.score ?? 0)
        this.loadHighScores()
        open('highscores')
        return
      case 'show_highscores':
        this.loadHighScores()
        open('highscores')
        return
      case 'next10':
        this.hsPage++
        this.menu.refresh()
        return
      case 'prev10':
        this.hsPage--
        this.menu.refresh()
        return
    }
    let m = /^select_profile([0-4])$/.exec(t)
    if (m) {
      // the current player saved; a player that does not exist yet is made first
      this.savePlayer()
      const n = +m[1]
      if (!this.players[n]) return open('create_user' + n)
      this.cur = n
      this.loadPlayer()
      open('mainmenu')
      return
    }
    m = /^confirm_user([0-4])$/.exec(t)
    if (m) {
      // the name typed, its spaces at both ends gone (0x427bc0); empty, or "new_player" in any case: the input is emptied
      const name = this.menu.input().replace(/^ +| +$/g, '')
      if (name === '' || name.toLowerCase() === 'new_player') return this.menu.setInput('')
      const n = +m[1]
      // the new player has a new id; the current one is saved, and the new one loaded: it has no file yet, so the
      // volumes go to their defaults
      this.players[n] = { id: guid(), name, sfx: Math.fround(0.75), voice: 1, music: 0x80 }
      open('mainmenu')
      this.savePlayer()
      this.cur = n
      this.loadPlayer()
      this.none = false
      return
    }
    // the table shown (only the local one, 0: the online ones' links need the Sandlot SDK); its page is kept
    if (t.startsWith('highscore_frm')) {
      this.hsTable = atoi(t.slice(13, 14))
      this.menu.refresh()
      return
    }
    m = /^delete_user([0-4])$/.exec(t)
    if (m) {
      this.players[+m[1]] = null
      store(PLAYERS, { players: this.players, last: this.cur })
      open('profile_select')
      return
    }
    // the level editor's and the custom adventures' commands (leveleditor, play_custom, run_editor, create_adv, ...):
    // nothing, as in the SG3 port; anything else the original does not know: the main menu
    if (!EDITOR.has(t)) open('mainmenu')
  }

  /** start_game: Granny's Quest from the level at `i` (5 lives) */
  startQuest(i: number) {
    this.adventure = ''
    this.highest = this.progress('', this.cur)
    this.main = true
    this.menu.open('none')
    this.game?.setLives(5)
    ww.startQuest(this) // ww.ts: Easy Mode's lives, the cutscenes shown again
    this.game?.start(i)
  }
  /** 0x41a6d0: the window loses the focus: a level being played pauses, and Granny's keys are let go */
  deactivate() {
    this.active = false
    const g = this.game
    if (!g || !g.active) return
    if (!this.menu.busy()) this.menu.open('paused')
    g.blur()
  }
  /** 0x427a90: the window is active again */
  activate() {
    this.active = true
  }
  /** the app's keys (0x41a780): Escape opens and closes the in-game menu, F pauses and switches the screen mode, H the
      help, P pause/resume, Q the "end the game?" page. R (reload the data files, for the developers) and F2's screenshot
      are left out. */
  key(code: string) {
    const g = this.game
    const playing = !!g && g.active
    switch (code) {
      case 'Escape': // (in fullscreen the page holds Escape: holding it leaves fullscreen)
        if (!playing) return
        if (!this.menu.busy()) this.menu.open('ingame')
        else if (this.menu.name === 'ingame') this.menu.open('none')
        return
      case 'KeyF':
        if (g && !this.menu.busy()) this.menu.open('paused')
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

  /* ---- the frame (0x41c380) ---- */
  frame(layers: Layers, dt: number): FrameTexts {
    const g = layers.world
    cursor.hand = false
    const game = this.game
    if (!this.menu.busy()) {
      game?.update(g, dt, layers.hud)
      game?.updateTips(layers.over, dt)
    } else if (game?.active) game.update(g, 0, layers.hud)
    let backdrop: Backdrop | null = null
    if (this.menu.busy() && !game?.active && this.active && this.bg) {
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
