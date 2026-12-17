/* The level (Level 0x44e8e0, set up by 0x44ccc0; DAT_00531cbc) and the game process (GameProc 0x458550).
   The level's systems, in update order: KEYB (the level its first receiver), AISY, POSI, NEWT, COLI, LRND (drawn every
   frame), SPRT, PART, TEXT, LEVS, MSGS; its templates scripts/objects.txt; its six skins scripts/skin1..6.txt (0x44f7f0:
   (Tiles (code image)...), (Sprites (code file)...), (Music file) each, (BonusMusic file)).
   - A level file's (Meta (Theme n)) chooses skin n (0x44b980): the level's sprites and land and the background
     manager's sprites use it, and its BAFL file (menus/backN.txt) is loaded as the background (DAT_0053a5a0).
     (Name text) is the level's name (+0x108), (BonusTime t) the level system's.
   - Loaded (0x44bd80): the skin's music for the level's number (DAT_005304dc - 1: 0x44bcb0), or its bonus music in a
     bonus level; voice samples off while its first Tutorial is a true tutorial, on otherwise (engine/sound.ts).
   The game process holds four managers, updated and drawn in this order: the background (DAT_0053a5a0), the level,
   the HUD (DAT_0053a5a4, menus/game.txt) and the one over it (DAT_0053a5ac); P pauses (DAT_0053a108). It ends with the
   level's result (+0x100). */
import { ObjectsManager, type GameObject } from '../engine/objects.ts'
import {
  CollisionsSystem,
  KeyboardSystem,
  MessageSystem,
  PositionSystem,
  SpriteRenderSystem,
  TextRenderSystem,
  type SpriteSkin,
} from '../engine/systems.ts'
import { parse, Cur } from '../sexp.ts'
import { animSet } from '../engine/anim.ts'
import { texture } from '../engine/gfx.ts'
import { music, voices } from '../engine/sound.ts'
import { has } from '../archive.ts'
import { AISystem, NewtonSystem } from './physics.ts'
import { LandRenderSystem, loadMasks, type TileSet } from './land.ts'
import { LevelSystem, ParticleRenderSystem } from './levelsystem.ts'
import { GAME_CLASSES } from './classes.ts'
import { AICatChunk } from './character.ts'
import { AIFollowerChunk, AIMouseChunk } from './enemies.ts'
import { Process, current, run, gamePaused } from '../process.ts'
import { UserInterface, hud as hudValues } from '../menu.ts'
import { drawCursor, cursor } from '../ui.ts'
import { pressed, down } from '../engine/input.ts'
import { showPause, toCanvas } from '../scene.ts'
import { mine, record, world } from '../progress.ts'
import { tr } from '../engine/strings.ts'
import { LevelResult, Vk } from './codes.ts'
import { setCurrentLevel } from './current.ts'

export type Skin = SpriteSkin & TileSet & { tileFiles: Map<string, string>; music: string[]; bonusMusic: string; loaded: boolean }

function readSkin(file: string): Skin {
  const s: Skin = { tiles: new Map(), tileFiles: new Map(), sprites: new Map(), music: [], bonusMusic: '', loaded: false }
  for (const l of parse(file)) {
    if (!Array.isArray(l) || typeof l[0] !== 'string') continue
    if (l[0] === 'Tiles' || l[0] === 'Sprites')
      for (let i = 1; i < l.length; i++) {
        const e = l[i]
        if (!Array.isArray(e) || typeof e[0] !== 'string') continue
        const f = new Cur(e).str()
        ;(l[0] === 'Tiles' ? s.tileFiles : s.sprites).set(e[0].slice(0, 4), f)
      }
    else if (l[0] === 'Music') s.music.push(new Cur(l).str())
    else if (l[0] === 'BonusMusic') s.bonusMusic = new Cur(l).str()
  }
  return s
}

/** a skin's images, read when it is first used (the game reads them with the skin) */
async function loadSkin(s: Skin) {
  if (s.loaded) return
  await Promise.all([
    ...[...s.tileFiles].map(async ([k, f]) => s.tiles.set(k, await texture(f))),
    ...[...s.sprites].filter(([, f]) => /\.ani$/i.test(f)).map(([, f]) => animSet(f)),
    animSet('gfx/fx/dark.ani'),
    loadMasks(),
  ])
  s.loaded = true
}

export class Level extends ObjectsManager {
  result = LevelResult.None // +0x100
  name = '' // +0x108
  skins: Skin[] = [] // +0x130 + n * 0x44
  skin!: Skin // +0x128
  theme = 0 // +0x12c
  number = 1 // DAT_005304dc: the level's number
  back: UserInterface // DAT_0053a5a0
  constructor(back: UserInterface) {
    super()
    this.back = back
    for (const [n, c] of Object.entries(GAME_CLASSES)) this.register(n, c)
    this.loadDefs('scripts/objects.txt')
    const k = new KeyboardSystem()
    k.receivers.push(this)
    this.addSystem(k)
    const ai = new AISystem()
    ai.makers.set('CAT', () => new AICatChunk())
    ai.makers.set('ENEM', () => new AIFollowerChunk())
    ai.makers.set('MOUS', () => new AIMouseChunk())
    this.addSystem(ai)
    this.addSystem(new PositionSystem())
    this.addSystem(new NewtonSystem())
    this.addSystem(new CollisionsSystem())
    const land = new LandRenderSystem()
    land.everyFrame = true
    this.addSystem(land)
    this.addSystem(new SpriteRenderSystem())
    this.addSystem(new ParticleRenderSystem())
    this.addSystem(new TextRenderSystem())
    this.addSystem(new LevelSystem())
    this.addSystem(new MessageSystem())
    for (let i = 1; i <= 6; i++) this.skins.push(readSkin(`scripts/skin${i}.txt`))
  }
  levs() {
    return this.system<LevelSystem>('LEVS')!
  }
  /** 0x44b980 */
  async selectSkin(n: number) {
    this.theme = n
    this.skin = this.skins[n]
    await loadSkin(this.skin)
    this.system<SpriteRenderSystem>('SPRT')!.skin = this.skin
    const land = this.system<LandRenderSystem>('LRND')!
    land.skin = this.skin
    land.dirty = true
    this.back.system<SpriteRenderSystem>('SPRT')!.skin = this.skin
    await this.back.load(this.skin.sprites.get('BAFL') ?? '', true)
  }
  /** 0x44d730 */
  override async meta(k: string, v: string) {
    if (k === 'Theme') await this.selectSkin(Math.trunc(parseFloat(v)) || 0)
    else if (k === 'BonusTime') this.levs().bonusTime = Math.fround(parseFloat(v) || 0)
    else if (k === 'Name') this.name = v
  }
  /** 0x44bc80 */
  override clear() {
    super.clear()
    this.levs()?.reset()
  }
  /** 0x44bd80 */
  override loaded() {
    const levs = this.levs()
    const m = levs.bonus ? this.skin.bonusMusic : this.skin.music[(this.number - 1) % this.skin.music.length]
    if (m) music(m)
    // voices off in a true tutorial (its first Tutorial's +0x48)
    const t = levs.tutorials[0] as { trueTutorial?: boolean } | undefined
    voices.on = !t?.trueTutorial
    levs.started = true
  }
  /** 0x44e670: the level's events: Esc the in-game options (in the editor's test, back to it); RLOD the characters
      again (0x44dbf0); HRLO the whole level again (0x468f20). (The cheats, DAT_0052c314, are on only with the
      settings' dev_mode, off as the game ships: not here) */
  async message(code: string, param: unknown) {
    if (code === String(Vk.Escape) && param === 'PRES') {
      if (this.levs().editing) {
        this.result = LevelResult.Done
        return
      }
      const { showModal } = await import('../menu.ts')
      await showModal('menus/ingame_options_menu.txt', '', false)
      return
    }
    if (code === 'RLOD') await this.charactersAgain()
    else if (code === 'HRLO') {
      if (this.file) await this.load(this.file, true)
    } else this.levs().message(code, param)
  }
  /** 0x44dbf0: the characters, the land and the powerups out and again from the level's file; bombs, throwables and
      knock-out effects gone; the cats as at the start (0x451ec0) */
  async charactersAgain() {
    const names = new Set(RELOADED)
    for (const n of RELOADED) this.removeNamed(n)
    for (const n of ['Bomb', 'Throwable', 'KnockOutFX']) this.removeNamed(n)
    if (this.file) await this.load(this.file, false, names)
    this.levs().charactersAgain()
  }
  /** 0x465200: every object of that class removed */
  removeNamed(name: string) {
    for (const o of [...this.objects]) if (o.creator === name) this.remove(o)
  }
  levelFile = '' // the level file played
  /** 0x44ba70 */
  value(_code: string) {
    return ''
  }
}

/* 0x44dbf0's names */
const RELOADED = ['Grandma', 'Enemy', 'Diver', 'Bat', 'Magician', 'Mummy', 'RegularMouse', 'Punk', 'Dog', 'Land']
RELOADED.push('UmbrellaPowerup', 'JackhammerPowerup', 'KeyPowerup', 'BombPowerup', 'ShoppingBagPowerup', 'PanPowerup')
RELOADED.push('SneakersPowerup', 'AtomicPowerup', 'KittyCarierPowerup', 'WatercanPowerup', 'WhistlePowerup')

let level: Level | null = null // DAT_00531cbc
let back: UserInterface | null = null // DAT_0053a5a0
let hud: UserInterface | null = null // DAT_0053a5a4
let top: UserInterface | null = null // DAT_0053a5ac
export const theLevel = () => level
/** a file loaded into the top manager (a tutorial's) */
export const topLoad = async (file: string) => {
  await top?.load(file, true)
}
/** the top manager (DAT_0053a5ac) cleared (vtable +0x18) */
export const clearTop = () => top?.clear()

/** 0x48a2e0 (in part): the level's values for the HUD and the summaries */
hudValues.value = code => {
  const L = level
  if (!L) return undefined
  const s = L.levs()
  switch (code) {
    case 'LIVE':
      return String(mine().lives)
    case 'PNTS':
      return String(s.points2 + s.points)
    case 'COLS':
      return String(s.got2 + s.got)
    case 'LVNM':
      return L.name
    case 'MP1S':
      return String(s.points)
    case 'MP1E':
      return String(s.dispatched)
    case 'MP1C':
      return String(s.got)
    case 'MP1B':
      return record(L.number).bonusTaken ? '+500' : ''
    case 'MP1F': {
      const n = record(L.number).flairs
      let won = 0
      for (let k = 0; k < 4; k++) if (mine().flairs[world * 4 + k]) won++
      return n < 1 ? '' : `+${n * 1000} ${won}/4`
    }
    case 'MP1K':
      return String(s.rescued)
    case 'MP1L':
      return String(s.livesUsed)
    case 'MP1T':
      return String(mine().score)
    case 'MP2S':
      return String(s.points2)
    case 'MP2E':
      return String(s.dispatched2)
    case 'MP2C':
      return String(s.got2)
    case 'MP2K':
      return String(s.rescued2)
    case 'MP2L':
      return String(s.livesUsed2)
    case 'MP2T':
      return String(mine().c8)
    case 'MPSU': {
      const p = mine()
      return String(p.c + p.c8 + p.score)
    }
    case 'RSTR':
      return tr(s.tutorial() ? 'Skip Tutorial' : 'Restart Level')
  }
  const g = /^GRA([1-3])$/.exec(code)
  if (g) return s.granny ? (['Granny', 'Kamila', 'Mavis'][+g[1] - 1] === s.granny.name ? '1' : '0') : ''
  const c = /^COL([1-6])$/.exec(code)
  if (c) return +c[1] - 1 === L.theme ? '1' : '0'
  return undefined
}

/** GameProc (0x458550) */
export class GameProc extends Process {
  edit: boolean
  constructor(edit = false) {
    super()
    this.edit = edit
    back ??= new UserInterface(true)
    level ??= new Level(back)
    setCurrentLevel(level)
    level.result = LevelResult.None
    hud ??= new UserInterface()
    top ??= new UserInterface()
  }
  override async init() {
    await hud!.load('menus/game.txt', true)
    level!.levs().editing = this.edit
  }
  /** 0x458820 */
  async update(dt: number) {
    if (pressed(0x50) && !down(0x10)) gamePaused.on = !gamePaused.on
    if (gamePaused.on) return
    cursor.play('arrow', true, false)
    await back!.update(dt)
    await level!.update(dt)
    const done = level!.result
    await hud!.update(dt)
    await top!.update(dt)
    if (done !== 0) {
      this.result = done
      this.running = false
    }
  }
  override afterUpdate() {
    level!.sweep()
    back!.sweep()
    top!.sweep()
  }
  override preDraw() {
    toCanvas()
    back!.preDraw()
    level!.preDraw()
    hud!.preDraw()
    top!.preDraw()
  }
  /** 0x457dd0 */
  override draw() {
    toCanvas()
    back!.draw()
    level!.draw()
    hud!.draw()
    top!.draw()
    if (gamePaused.on) showPause()
    if (current === this) drawCursor()
  }
  override postDraw() {
    // the darkness and the particles over everything: a canvas over the page only when there are any (a bonus
    // level's clock, drawn here too, is a text of its own)
    if (level!.drawsAfter()) toCanvas()
    level!.postDraw()
  }
}

/** a level file played (the level select's 0x45e190 STLV, without its menus): loaded, then the game run */
export async function playLevel(file: string, n = 1, multi: [string, string] | null = null) {
  const p = new GameProc()
  level!.number = n
  const levs = level!.levs()
  levs.multi = multi !== null
  if (multi) [levs.name1, levs.name2] = multi
  if (!has(file)) throw new Error('no level ' + file)
  level!.levelFile = file
  await level!.load(file, true)
  return run(p)
}
export type { GameObject }
