/* Game (DAT_004a1164; ctor 0x4121a0, init 0x4122f0, update 0x4135d0): the level being played and its lists.
     +0x47c the animation effects not in use     +0x4dc the actors (Granny, cats, dogs, agents, powerups)
     +0x4d0 the dirt tiles being dug             +0x4e8 sparkles, thrown items and words (in front of everything)
     +0x4f4 the animation effects in front       +0x500 the effects behind the actors (dug-up pieces, behind animations)
   and its flags: +0x494 Granny cannot move, +0x495 cannot dig, +0x496 tournament, +0x497 the holes' clocks run, +0x498
   the animals stand still, +0x4b8 a bonus level, +0x4b9 a tutorial, +0x4c4 the lights are on, +0x550 the exit is
   open. */
import type { App } from '../app.ts'
import { darkBegin, darkEnd } from '../../../sg2.5/src/ww.ts'
import type { Text } from '../menu.ts'
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child, parseXml, at, textOf } from '../xml.ts'
import { node } from '../db.ts'
import { text, has } from '../archive.ts'
import { music } from '../audio.ts'
import { savePreview } from '../menu.ts'
import { Animator, SoundList, spoken, voice } from './anim.ts'
import { AnimEffect, type ThrowGame } from './effects.ts'
import { rand, randUnit, ftol, single } from './float.ts'
import { GameMap, type Effect, type MapObject } from './map.ts'
import { LevelSkin, pic } from './skin.ts'
import { UpsellScreen } from './upsell.ts'
import {
  FakeGrass,
  FakeRock,
  Grass,
  HiddenLadder,
  Icy,
  Ladder,
  LavaTile,
  MonkeyBars,
  Rock,
  SuperRock,
  Water,
  type LandTile,
} from './tiles.ts'
import * as O from './objects.ts'
import * as G from './gadgets.ts'
import { Granny } from './granny.ts'
import { Agent } from './agent.ts'
import { Cat, cats } from './cat.ts'
import { Dog } from './dog.ts'
import { Hud } from './hud.ts'
import { Tips } from './tips.ts'
import { ActorKind, CatState, Item, TileType } from './codes.ts'

type V3 = [number, number, number]
type Actor = { update(g: CanvasRenderingContext2D, dt: number): boolean; kind(): ActorKind; dispose?(): void }

export class Game implements ThrowGame {
  private node!: XNode // +8
  fx!: { white: Img; blue: Img; yellow: Img } // +0xc, +0x10, +0x14
  private pool: AnimEffect[] = [] // +0x47c
  cantMove = false // +0x494
  cantDig = false // +0x495
  tournament = false // +0x496
  timers = true // +0x497
  frozen = false // +0x498
  bonus = false // +0x4b8
  tutorial = false // +0x4b9
  lights = 1 // +0x4c4
  /** +0x4ac: the last level's bonus hearts */
  hearts = 0
  level = 0 // +0x4c8: the level's place in the app's list
  /** +0x1c: the agent first in each cell this frame (cleared before the map's draw) */
  cells: (Agent | null)[] = new Array<Agent | null>(280).fill(null)
  private digging: LandTile[] = [] // +0x4d0
  private actors: Actor[] = [] // +0x4dc
  private sparkles: Effect[] = [] // +0x4e8
  private front: AnimEffect[] = [] // +0x4f4
  private behind: Effect[] = [] // +0x500
  skin: LevelSkin | null = null // +0x50c
  map!: GameMap // +0x510 (null while none is loaded: see `loaded`)
  private loaded = false
  hud!: Hud // +0x514
  mapName = '' // the map file loaded
  private levelCleared!: SoundList // +0x534
  private ranks: string[] = [] // +0x538
  private maxScore = 0 // +0x544
  private skinPath = '' // +0x548
  exitOpen = false // +0x550
  /** +0x4b2: the skin is drawn (set by a game's start; until then the screen is white) */
  skinShown = false
  /** +0x499 (+0x49a: a level of the editor being tried): the level editor is up; never, in this port (no editor) */
  readonly editing = false
  /* the last level's results (0x413020 / 0x413480): +0x52c flowers found, +0x530 flowers, +0x4b0 it was a bonus level */
  found = 0
  total = 0
  wasBonus = false
  /** +0x4a4: the skin's <drmeow> lines; one is said once a level, after a random 0..3600 ticks (+0x49c, +0x4a0) */
  private drMeow: SoundList | null = null
  private drMeowT = 0
  private drMeowSaid = false
  /** +0x4cc: the cutscene shown last */
  cutsceneShown = 0
  /** +0x4b4: <time_bonus_multiplier> */
  private timeBonus = 0
  /** +0x4bc: a bonus level's clock */
  bonusT = 0
  /** +0x4c0: the ticks to the next shine on a cat (100) */
  private shineT = 100
  private next = false // +0x551
  restart = false // +0x552
  /** +0x4b1: the game ends at the end of this frame (the game over pages' links) */
  ending = false
  granny: Granny | null = null // DAT_004a1168
  tips: Tips
  /** the screen's words this frame: the level's, and the HUD's (drawn over the level's pictures) */
  texts: Text[] = []
  hudTexts: Text[] = []
  /** the box the level's words are cut to this frame (the lights off: the hole round Granny) */
  textClip: { x: number; y: number; w: number; h: number } | null = null
  private busy = false
  /** the app's screen (DAT_004a1160+0xcc) while a skin loads */
  private upsell: UpsellScreen | null = null
  private clock = { t: 0 } // DAT_004a96b8
  constructor(private app: App) {
    this.tips = new Tips(this)
  }

  /** 0x4122f0 */
  async init(n: XNode) {
    this.node = n
    this.hud = await Hud.make(child(n, 'hud')!)
    for (let i = 0; i < 10; i++) this.pool.push(await this.makeAnimEffect())
    this.timeBonus = parseInt(textOf(child(n, 'time_bonus_multiplier')), 10) | 0
    this.maxScore = parseInt(textOf(child(n, 'maxscore')), 10) | 0
    this.ranks = (child(n, 'rankings')?.kids ?? []).map(k => k.text)
    this.levelCleared = new SoundList(child(n, 'levelcleared')!)
    this.next = false
    this.restart = false
    const fx = child(n, 'fx')
    this.fx = {
      white: (await pic(child(fx, 'white')))!,
      yellow: (await pic(child(fx, 'yellow')))!,
      blue: (await pic(child(fx, 'blue')))!,
    }
    // loaded with the game, so they are made within the call during play, as in the original
    await Tips.preload()
    await Animator.load(at(node('game/fx/shine')!, 'animator/art')!)
    await O.Powerup.load(node('tiles/57/bomb')!)
  }
  /** 0x410e90 / 0x410f50: an animation effect, from <animeffect> */
  private async makeAnimEffect() {
    const an = child(child(this.node, 'animeffect'), 'animator')!
    return new AnimEffect(await Animator.make(child(an, 'art')!, child(an, 'animations')!, null, false))
  }
  /** the same during play (its pictures were loaded with the pool) */
  private makeAnimEffectNow() {
    const an = child(child(this.node, 'animeffect'), 'animator')!
    return new AnimEffect(Animator.makeNow(child(an, 'art')!, child(an, 'animations')!, null, false))
  }

  /** app+0x104 */
  get main() {
    return this.app.main
  }
  /** 0x412c20: a level is up */
  get active() {
    return this.loaded
  }
  get score() {
    return this.hud.points
  }
  get lives() {
    return this.hud.livesN
  }
  setLives(n: number) {
    this.hud.setLives(n)
  }

  /* ---- the flow ---- */
  /** 0x412ea0: a game from the level at `index` */
  start(index: number) {
    this.skinShown = true // +0x4b2
    this.hud.setScore(0)
    this.hud.setFlowerPower(0)
    this.tournament = false
    this.level = index - 1
    this.lights = 1
    this.cantMove = false
    this.cantDig = false
    this.timers = true
    this.frozen = false
    this.exitOpen = false
    void this.nextLevel().then(() => (this.lights = 1))
  }
  /** 0x413020 */
  end() {
    if (voice.tutorial?.playing) voice.tutorial.stop()
    this.tips.closeAll(true)
    this.clearLists()
    if (this.map) {
      // the level's results, for the summary pages (0x422470 flowers_found)
      this.found = this.map.flowersFound
      this.total = this.map.flowersTotal
      this.hearts = this.map.hearts
      this.wasBonus = this.map.bonus
    }
    this.loaded = false
    this.disposeMap()
  }
  /** 0x413d40: the next level of the adventure (Granny's Quest: after its cutscene, if one comes before it), or the end
      of the game */
  async nextLevel() {
    this.app.menu.open('none')
    this.app.savePlayer()
    if (this.app.main && this.cutscene(this.level + 2)) return
    const i = ++this.level
    this.app.writeProgress(i)
    const e = this.app.maps[i]
    if (!e) {
      this.end()
      this.app.menu.open(this.app.main ? 'finished_main_game' : 'finished_cust_game')
      return
    }
    // a map with no skin, or one /levelskin has not got, has the default skin
    if (e.skin === '' || !node('levelskin/' + e.skin)) e.skin = textOf(node('game/default_skin'))
    if (!(await this.loadSkin('levelskin/' + e.skin))) return
    await this.loadMap(e.file)
    this.drMeowSaid = false // +0x4a0
    this.drMeowT = single(randUnit() * 3600) // +0x49c
  }
  /** 0x415290: the cutscene page numbered n, once: the game ends there and the page opens (its link goes on) */
  private cutscene(n: number) {
    if (n === this.cutsceneShown) return false
    if (!node('ui_cutscenes/pages_cutscenes/' + n)) return false
    this.cutsceneShown = n
    this.end()
    this.app.menu.open(String(n))
    return true
  }
  /** 0x4142e0: the skin, if it is another one (with its Dr. Meow lines), the upsell loadscreen up while it loads */
  private async loadSkin(path: string) {
    if (path === this.skinPath) return true
    this.upsell = await UpsellScreen.make()
    this.skinPath = path
    this.skin = null
    this.skin = await LevelSkin.load(path)
    this.upsell = null
    if (!this.skin) return false
    const dm = child(node(path), 'drmeow')
    this.drMeow = dm ? new SoundList(dm) : null
    return true
  }
  /** 0x414c70: a map file; the HUD's name, the map with its flags, its music, then the level starts */
  async loadMap(file: string) {
    this.busy = true
    this.clearLists()
    file = file.toLowerCase()
    this.disposeMap()
    if (!this.skin) throw new Error('Must load a skin before loading a map')
    const path = 'assets/maps/' + file
    if (!has(path)) throw new Error('Cannot find map file: ' + file + '.')
    const x = parseXml(text(path))
    this.hud.mapName = `${this.level + 1} - ${this.app.levelName(this.level)}`
    const map = new GameMap(textOf(at(x, 'map/name')), this.skin)
    const flag = (k: string) => {
      const n = at(x, 'map/' + k)
      if (!n) return false
      const v = textOf(n)
      return (parseInt(v, 10) || 0) !== 0 && v.toLowerCase() !== 'false'
    }
    map.tutorial = flag('tutorial')
    map.bonus = flag('bonus')
    map.music = at(x, 'map/music') ? parseInt(textOf(at(x, 'map/music')), 10) || 0 : 0
    if (!(await this.loadTiles(map, textOf(at(x, 'map/tiles'))))) {
      this.busy = false
      return
    }
    this.map = map
    this.bonus = map.bonus
    if (this.bonus) this.bonusT = 1380 // +0x4bc
    this.tutorial = map.tutorial
    voice.inTutorial = this.tutorial
    this.mapName = file
    if (!this.bonus) music(textOf(child(this.node, 'music')?.kids[map.music] ?? null), true)
    else music(textOf(child(this.node, 'bonustrack')), true)
    spoken.clear()
    await this.reset(false)
    this.lights = 1
    this.loaded = true
    this.busy = false
    this.preview()
  }
  /** 0x436570: the tiles, a row at a time; each number n is an object of /tiles/n's class (false: a bad map) */
  private async loadTiles(map: GameMap, tiles: string) {
    const t = tiles.split(' ')
    if (t.length < 280) return false
    let i = 0
    for (let r = 0; r < 14; r++)
      for (let c = 0; c < 20; c++) {
        const n = parseInt(t[i++], 10) | 0
        if (n === 0) continue
        const nd = node('tiles/' + n)
        const o = nd && (await this.make(nd))
        if (!o) return false
        map.grid[r + c * 14] = o
      }
    map.loaded = true
    return true
  }
  /** 0x457f50: an object of a node's _class, initialised from the node */
  private async make(n: XNode): Promise<MapObject | null> {
    const o = this.construct(n.attrs._class ?? '')
    if (!o) return null
    o.node = n
    return (await o.init(n)) ? o : null
  }
  private construct(cls: string): MapObject | null {
    switch (cls) {
      case 'GrassLandTile':
        return new Grass(this)
      case 'FakeGrassLandTile':
        return new FakeGrass(this)
      case 'RockLandTile':
        return new Rock(this)
      case 'FakeRockLandTile':
        return new FakeRock(this)
      case 'SuperRockLandTile':
        return new SuperRock(this)
      case 'LadderLandTile':
        return new Ladder(this)
      case 'HiddenLadderLandTile':
        return new HiddenLadder(this)
      case 'MonkeyBarsLandTile':
        return new MonkeyBars(this)
      case 'LavaLandTile':
        return new LavaTile(this, this.clock)
      case 'WaterTile':
        return new Water(this)
      case 'IcyTile':
        return new Icy(this)
      case 'GrannySpawn':
        return new O.GrannySpawn(this)
      case 'CatSpawn':
        return new O.CatSpawn(this)
      case 'DogSpawn':
        return new O.DogSpawn(this)
      case 'AgentSpawn':
        return new O.AgentSpawn(this)
      case 'AgentRespawn':
        return new O.AgentRespawn(this)
      case 'SuperAgentSpawn':
        return new O.SuperAgentSpawn(this)
      case 'SuperAgentRespawn':
        return new O.SuperAgentRespawn(this)
      case 'HorizontalAgentRespawn':
        return new O.HorizontalAgentRespawn(this)
      case 'MovingPlatform':
        return new G.MovingPlatform()
      case 'MovingPlatformBase':
        return new G.MovingPlatformBase()
      case 'Teleport':
        return new G.Teleport(this as unknown as G.GadgetGame)
      case 'TeleportTarget':
        return new G.TeleportTarget(this as unknown as G.GadgetGame)
      case 'CrumblingTile':
        return new G.CrumblingTile()
      case 'AirJetBase':
        return new G.AirJetBase()
      case 'AirJet':
        return new G.AirJet()
      case 'Exit':
        return new O.Exit(this)
      case 'CatDoor':
        return new O.CatDoor(this)
      case 'LockedDoor':
        return new O.LockedDoor()
      case 'BonusFlower':
        return new O.BonusFlower(this)
      case 'VineBase':
        return new O.VineBase(this)
      case 'AgentTrap':
        return new O.AgentTrap(this)
      case 'SuperBonusFlower':
        return new O.SuperBonusFlower(this)
      case 'PowerupSpawn':
        return new O.PowerupSpawn(this)
      case 'Vine':
        return new O.Vine(this)
      case 'Pirate':
        return new O.Pirate(this)
      case 'LightSwitch':
        return new O.LightSwitch(this)
    }
    return null
  }
  /** the map's objects going (their dtors) */
  private disposeMap() {
    if (!this.map) return
    for (const o of this.map.grid) (o as { dispose?(): void } | null)?.dispose?.()
    this.map = null as unknown as GameMap
    this.loaded = false
  }
  /** 0x413150: the level (re)starts: the lists emptied, the voice lines spoken forgotten, the flags as they start, every
      cell started (`restart`: what was done before stays done, see GameMap.start), this level's tips (Granny's Quest
      only); Granny is moved to the end of the actors, to be drawn over them */
  private async reset(restart: boolean) {
    this.busy = true
    this.clearLists()
    spoken.clear()
    this.lights = 1
    this.cantMove = false
    this.cantDig = false
    this.timers = true
    this.frozen = false
    this.exitOpen = false
    await this.map.start(restart, this)
    this.tips.closeAll(true)
    if (this.app.main && !this.editing) this.tips.level(this.level + 1)
    const i = this.actors.findIndex(a => a.kind() === ActorKind.Granny)
    if (0 <= i) this.actors.push(...this.actors.splice(i, 1))
    this.busy = false
  }
  /** 0x413310 */
  private clearLists() {
    for (const a of this.actors) a.dispose?.()
    this.actors = []
    this.sparkles = []
    this.behind = []
    this.pool.push(...this.front)
    this.front = []
    this.granny = null
    this.digging = []
  }
  /** 0x4135d0: up to 10 tries at a random cat spawn whose cat is still waiting to be found (state 0, +0xd9c): a "shine"
      (/game/fx/shine) at the cat, among the sparkles; then 100 ticks to the next */
  private shine() {
    for (let i = 0; i < 10; i++) {
      const sp = this.map.cats[rand() % this.map.cats.length] as unknown as {
        cat?: { state: number; x: number; y: number; z: number } | null
      }
      const cat = sp?.cat
      if (!cat || cat.state !== CatState.Waiting) continue
      const p: V3 = [cat.x, cat.y, cat.z]
      const n = node('game/fx/shine')!
      const e = new AnimEffect(Animator.makeNow(at(n, 'animator/art')!, at(n, 'animator/animations')!, child(n, 'sfx'), false))
      e.start('shine', p, [0, 0, 0], [0, 0, 0])
      this.sparkles.push(e)
      this.shineT = 100
      return
    }
  }
  /** 0x4135c0 */
  requestNext() {
    this.next = true
  }
  /** 0x413480: through the exit (or a bonus level's time up): the level's results kept; a bonus level scores what is
      left of its clock (a third of a point a tick, times <time_bonus_multiplier>) */
  levelDone() {
    this.found = this.map.flowersGrown
    this.total = this.map.flowers.length
    this.hearts = this.map.hearts
    this.wasBonus = this.map.bonus
    if (!this.map.bonus) this.app.menu.open('levelsummary')
    else {
      this.hud.addScore(ftol(this.bonusT * single(0.333333)) * this.timeBonus)
      this.app.menu.open('bonus_levelsummary')
    }
  }
  /** 0x4146a0: the last cat is saved */
  private openExit() {
    this.levelCleared.play()
    this.exitOpen = true
  }
  /** 0x412ba0: the rank the score earns */
  /** usertext timer_points (0x422470): ((ftol(bonus clock) / 3) * <time_bonus_multiplier>) / 10 + hearts * 10 */
  timePoints() {
    return Math.trunc((Math.trunc(ftol(this.bonusT) / 3) * this.timeBonus) / 10) + this.hearts * 10
  }
  ranking() {
    let s = this.maxScore
    if (this.hud.points < s) s = this.hud.points
    const n = this.ranks.length
    let i = Math.trunc((n * s) / this.maxScore)
    if (n <= i) i = n - 1
    return this.ranks[i] ?? ''
  }
  /** the summary pages' flowers line (0x422470 "flowers_found"): the bonus hearts of a bonus level; otherwise the
      flowers grown of those there are (the map's, while one is up; else the last level's) */
  flowersText() {
    if (this.wasBonus) return 'Bonus Hearts Collected : ' + this.hearts
    const [f, t] = this.map ? [this.map.flowersGrown, this.map.flowers.length] : [this.found, this.total]
    if (t !== 0) return 'Flowers Found : ' + Math.trunc((f * 100) / t) + '%'
    return 'No bonus flowers in level'
  }
  bonusResult(_i: number) {
    return ' ' // the mini-games' results (app+0x211c, 'newcatbounce'/'newcatgrab'): no page reaches them (the unlinked <newmini>)
  }

  /** 0x414890: the level's picture for the level selector, made (again) each time the level starts; and the highest
      level reached goes up to this one */
  private preview() {
    this.app.reached(this.level)
    // <adventure>/<level + 1>, as the selector's pane reads it (0x43fac0); written each time a level starts
    const name = `${this.app.adventure}/${this.level + 1}`
    if (!this.skin) return
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 480
    const g = c.getContext('2d')!
    this.skin.draw(g, 0)
    this.map.update(g, 0, this.clock)
    const px = g.getImageData(0, 0, 640, 480).data
    const p = document.createElement('canvas')
    p.width = 0xd5
    p.height = 0x9a
    const pg = p.getContext('2d')!
    const out = pg.createImageData(0xd5, 0x9a)
    // each pixel the mean of 3 x 3 of the screen's (C division)
    for (let x = 0; x < 0xd5; x++)
      for (let y = 0; y < 0x9a; y++) {
        let r = 0,
          gg = 0,
          b = 0
        for (let i = x * 3; i < x * 3 + 3; i++)
          for (let j = y * 3; j < y * 3 + 3; j++) {
            const o = (j * 640 + i) * 4
            r += px[o]
            gg += px[o + 1]
            b += px[o + 2]
          }
        const o = (y * 0xd5 + x) * 4
        out.data[o] = Math.trunc(r / 9)
        out.data[o + 1] = Math.trunc(gg / 9)
        out.data[o + 2] = Math.trunc(b / 9)
        out.data[o + 3] = 255
      }
    pg.putImageData(out, 0, 0)
    savePreview(name, p)
  }

  /* ---- the lists ---- */
  addSparkle(e: Effect) {
    this.sparkles.push(e)
  }
  addEffect(e: Effect) {
    this.behind.push(e)
  }
  /** 0x415190: the dogs and agents within r of p are caught in a blast (+0x32) */
  blast(p: [number, number, number], r: number) {
    for (const a of this.actors) {
      const k = a.kind()
      if (k !== ActorKind.Dog && k !== ActorKind.Agent && k !== ActorKind.SuperAgent) continue
      const b = a as unknown as { x: number; y: number; z: number; blasted: boolean }
      const dz = p[2] - b.z
      if (Math.sqrt((p[0] - b.x) * (p[0] - b.x) + dz * dz + (p[1] - b.y) * (p[1] - b.y)) <= r) b.blasted = true
    }
  }
  addActor(a: Actor) {
    this.actors.push(a)
  }
  /** 0x4147a0 + 0x411060: an animation effect from the pool, behind the actors or in front */
  animEffect(back: boolean, name: string, p: V3, v: V3, a: V3) {
    const take = () => {
      const e = this.pool.shift()!
      ;(back ? this.behind : this.front).push(e as AnimEffect)
      e.start(name, p, v, a)
    }
    if (!this.pool.length) this.pool.push(this.makeAnimEffectNow())
    take()
  }
  /** Thrown: a vine base or trap still dry */
  thirsty() {
    for (let c = 0; c < 20; c++)
      for (let r = 0; r < 14; r++) {
        const o = this.map.cell(c, r)
        if (!o) continue
        const t = o.typeId()
        if (t === TileType.VineBase && !(o as O.VineBase).watered) return true
        if (t === TileType.AgentTrap && !(o as O.AgentTrap).watered) return true
      }
    return false
  }
  /** Thrown: a locked door still locked */
  stillLocked() {
    for (let c = 0; c < 20; c++)
      for (let r = 0; r < 14; r++) {
        const o = this.map.cell(c, r)
        if (o && o.typeId() === TileType.LockedDoor && (o as O.LockedDoor).locked) return true
      }
    return false
  }
  addScore(n: number) {
    this.hud.addScore(n)
  }
  addFlowerPower(n: number) {
    this.hud.addFlowerPower(n)
  }
  tip(which: 'vine' | 'superbonus') {
    if (which === 'vine') this.tips.vine()
    else this.tips.superBonus()
  }

  /* ---- the actors ---- */
  /** 0x442850 / 0x415760: her warp-in sound the first of its list when Dr. Meow is yet to speak (0x413d00) or in a
      tutorial (+0x4b9), a random one otherwise */
  async makeGranny(n: XNode, spawn: MapObject) {
    const meow = !!this.drMeow && this.app.main && !this.map.tutorial && !this.drMeowSaid
    const g = await Granny.make(this, n, spawn, meow || this.map.tutorial ? 0 : -1)
    this.granny = g
    this.actors.push(g)
  }
  async makeCat(n: XNode, spawn: MapObject) {
    const c = await Cat.make(this, n, spawn)
    this.actors.push(c)
    return c
  }
  async makeDog(n: XNode, spawn: MapObject) {
    this.actors.push(await Dog.make(this, n, spawn))
  }
  async makeAgent(n: XNode, spawn: MapObject) {
    this.actors.push(await Agent.make(this, n, spawn))
  }
  /** 0x4195xx: Granny's bomb, lit, at p (0x447830 with /tiles/57/bomb and her item's spawn), into the actors */
  makeBomb(n: XNode, spawn: unknown, p: [number, number, number]) {
    const b = O.Powerup.make(this, n, spawn as O.PowerupSpawn | null)
    b.p = p
    this.addActor(b)
  }
  /** 0x442c70 */
  async makeSuperAgent(n: XNode, spawn: MapObject) {
    this.actors.push(await Agent.make(this, n, spawn, true))
  }
  catFound() {
    this.tips.catFound(cats.lost)
  }
  catSaved(last: boolean) {
    this.tips.catSaved()
    if (last) {
      this.openExit()
      this.tips.allSaved()
    }
  }
  /* ---- what the tiles and Granny ask of it ---- */
  addDigging(t: LandTile) {
    this.digging.push(t)
  }
  trigger(w: 'fell' | 'squished' | 'dug') {
    if (w === 'fell') this.tips.fell()
    else if (w === 'squished') this.tips.squished()
    else this.tips.dug()
  }
  get skinBg() {
    return this.skin!.bg
  }
  get scratch() {
    return this.skin!.scratch
  }
  get dig() {
    return this.skin!.dig
  }
  get dirt() {
    return this.skin!.dirt
  }
  /** 0x412b70: digging is allowed and no menu is up */
  canDig() {
    return !this.cantDig && !this.app.menu.busy()
  }
  died(a: string, b: string, c: string) {
    this.app.grannyDied(a, b, c)
  }
  pickedUp(item: Item) {
    this.tips.pickedUp(item)
  }
  itemTimedOut() {
    this.tips.itemTimedOut()
  }

  /** 0x4135d0: a frame of the level */
  update(g: CanvasRenderingContext2D, dt: number, hud: CanvasRenderingContext2D) {
    this.texts = []
    this.hudTexts = []
    this.textClip = null
    // a skin loading: the app's screen instead (0x456ce0)
    if (this.upsell) {
      this.texts = this.upsell.draw(g)
      return
    }
    if (!this.loaded || this.busy) return
    const hole = darkBegin(this, g) // ww.ts: Winter Wonderland's lights off
    // the skin, once a game has started (before: white)
    if (this.skin && this.skinShown) this.skin.draw(g, dt)
    else {
      g.fillStyle = '#fff'
      g.fillRect(0, 0, 640, 480)
    }
    this.cells.fill(null)
    this.map.update(g, dt, this.clock)
    for (let i = 0; i < this.digging.length; i++) if (!this.digging[i].digDraw(g, dt)) this.digging.splice(i--, 1)
    const run = <T extends { update(g: CanvasRenderingContext2D, dt: number): boolean }>(l: T[], gone: (e: T) => void) => {
      for (let i = 0; i < l.length; i++) {
        const e = l[i]
        if (!e.update(g, dt)) {
          l.splice(i--, 1)
          gone(e)
        }
      }
    }
    run(this.behind, e => {
      if (e instanceof AnimEffect) this.pool.push(e)
    })
    run(this.actors, a => a.dispose?.())
    run(this.front, e => this.pool.push(e))
    run(this.sparkles, () => {})
    // Dr. Meow says one of his lines, once a level, in Granny's Quest (not a tutorial)
    this.drMeowT = single(this.drMeowT - dt)
    if (this.drMeow && this.app.main && !this.map.tutorial && !this.drMeowSaid && this.drMeowT < 0) {
      this.drMeow.play(-1)
      this.drMeowSaid = true
    }
    // a shine on a random cat still out every 100 ticks (up to 10 tries for one that is not shining)
    this.shineT = single(this.shineT - dt)
    if (this.shineT < 0 && 0 < this.map.cats.length) this.shine()
    darkEnd(this, g, hud, hole) // ww.ts
    if (this.hud.draw(hud, this.hudTexts, !this.app.menu.busy())) {
      if (!this.editing) this.app.menu.open('ingame')
      else this.restart = true
    }
    if (this.map.bonus) {
      this.bonusT = single(this.bonusT - dt)
      if (this.bonusT < 0) this.levelDone()
      if (this.bonusT < 0) this.bonusT = 0
      this.hud.timer(this.hudTexts, String(ftol(this.bonusT * 0.0333333)))
    }
    if (this.ending) {
      this.ending = false
      this.end()
      return
    }
    if (this.next) {
      this.next = false
      void this.nextLevel()
    }
    if (this.restart) {
      this.restart = false
      if (!this.tutorial) void this.reset(0 <= this.lives)
      else {
        this.hud.setScore(0)
        this.hud.setFlowerPower(0)
        void this.loadMap(this.mapName)
      }
    }
  }

  /** the tips, after the level (the app's frame) */
  updateTips(g: CanvasRenderingContext2D, dt: number) {
    if (this.loaded && !this.busy) this.tips.update(g, dt)
  }
  /** Granny's keys (her listener, 0x416640) */
  key(code: string, down: boolean) {
    this.granny?.key(code, down)
  }
  blur() {
    if (this.granny) this.granny.keys = 0
  }
}
