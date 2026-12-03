/* Game (DAT_0043fa54; ctor 0x407d10, init 0x407e10, update 0x408bd0): the level being played and its lists.
     +0x18 the animation effects not in use      +0x60 the actors (Granny, cats, dogs, agents, powerups)
     +0x54 the dirt tiles being dug              +0x6c sparkles, thrown items and words (in front of everything)
     +0x78 the animation effects in front        +0x84 the effects behind the actors (dug-up pieces, behind animations)
   and its flags: +0x34 Granny cannot move, +0x35 cannot dig, +0x36 tournament, +0x37 the holes' clocks run, +0x38 the
   animals stand still, +0x40 a bonus level, +0x41 a tutorial, +0x48 the lights are on, +0xc4 the exit is open. */
import type { App } from '../app.ts'
import type { Text } from '../menu.ts'
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child, parseXml, at, textOf } from '../xml.ts'
import { node } from '../db.ts'
import { text, has } from '../archive.ts'
import { music } from '../audio.ts'
import { savePreview, hasPreview } from '../menu.ts'
import { Animator, SoundList, spoken, voice } from './anim.ts'
import { AnimEffect, type ThrowGame } from './effects.ts'
import { randUnit, ftol, single } from './float.ts'
import { GameMap, type Effect, type MapObject } from './map.ts'
import { LevelSkin, pic } from './skin.ts'
import { FakeGrass, Grass, HiddenLadder, Ladder, LavaTile, MonkeyBars, Rock } from './tiles.ts'
import * as O from './objects.ts'
import { Granny } from './granny.ts'
import { Agent } from './agent.ts'
import { Cat, cats } from './cat.ts'
import { Dog } from './dog.ts'
import { Hud } from './hud.ts'
import { Tips } from './tips.ts'
import { ActorKind, Item, TileType } from './codes.ts'

type V3 = [number, number, number]
type Actor = { update(g: CanvasRenderingContext2D, dt: number): boolean; kind(): ActorKind; dispose?(): void }

export class Game implements ThrowGame {
  private node!: XNode // +8
  fx!: { white: Img; blue: Img; yellow: Img } // +0xc, +0x10, +0x14
  private pool: AnimEffect[] = [] // +0x18
  private attract = null // +0x30 (the demo versions' attract mode; never made in the full game)
  cantMove = false // +0x34
  cantDig = false // +0x35
  tournament = false // +0x36
  timers = true // +0x37
  frozen = false // +0x38
  timer = 0 // +0x3c: the tournament's clock
  bonus = false // +0x40
  tutorial = false // +0x41
  private endT = 0 // +0x44: a bonus level's clock
  lights = 1 // +0x48
  hearts = 0 // +0x4c
  level = 0 // +0x50: the level's place in the app's list
  private digging: Grass[] = [] // +0x54
  private actors: Actor[] = [] // +0x60
  private sparkles: Effect[] = [] // +0x6c
  private front: AnimEffect[] = [] // +0x78
  private behind: Effect[] = [] // +0x84
  skin: LevelSkin | null = null // +0x90
  map!: GameMap // +0x94 (null while none is loaded: see `loaded`)
  private loaded = false
  hud!: Hud // +0x98
  mapName = '' // +0x9c
  private levelCleared!: SoundList // +0xa8
  private ranks: string[] = [] // +0xac
  private maxScore = 0 // +0xb8
  private skinPath = '' // +0xbc
  exitOpen = false // +0xc4
  private next = false // +0xc5
  restart = false // +0xc6
  granny: Granny | null = null // DAT_0043fa58
  tips: Tips
  /** the screen's words this frame: the level's, and the HUD's (drawn over the level's pictures) */
  texts: Text[] = []
  hudTexts: Text[] = []
  /** the box the level's words are cut to this frame (the lights off: the hole round Granny) */
  textClip: { x: number; y: number; w: number; h: number } | null = null
  private busy = false
  private clock = { t: 0 } // DAT_0043fa74
  constructor(private app: App) {
    this.tips = new Tips(this)
  }

  /** 0x407e10 */
  async init(n: XNode) {
    this.node = n
    this.hud = await Hud.make(child(n, 'hud')!)
    for (let i = 0; i < 10; i++) this.pool.push(await this.makeAnimEffect())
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
    await Tips.preload()
  }
  /** 0x406eb0 / 0x406f70: an animation effect, from <animeffect> */
  private async makeAnimEffect() {
    const an = child(child(this.node, 'animeffect'), 'animator')!
    return new AnimEffect(await Animator.make(child(an, 'art')!, child(an, 'animations')!, null, false))
  }
  /** the same during play (its pictures were loaded with the pool) */
  private makeAnimEffectNow() {
    const an = child(child(this.node, 'animeffect'), 'animator')!
    return new AnimEffect(Animator.makeNow(child(an, 'art')!, child(an, 'animations')!, null, false))
  }

  /** 0x4085e0: a level is up */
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
  /** 0x408760: a game from the level at `index` */
  start(index: number) {
    this.hud.setScore(0)
    this.hud.setFlowerPower(0)
    this.tournament = false
    this.lights = 1
    this.cantMove = false
    this.cantDig = false
    this.timers = true
    this.frozen = false
    this.level = index - 1
    void this.nextLevel().then(() => (this.lights = 1))
  }
  /** 0x408700: a Contest Mode game from the level at `index` (the flag is set once its first level is up) */
  startContest(index: number) {
    this.hud.setScore(0)
    this.hud.setFlowerPower(0)
    this.tournament = false
    this.lights = 1
    this.cantMove = false
    this.cantDig = false
    this.timers = true
    this.frozen = false
    this.level = index - 1
    void this.nextLevel().then(() => {
      this.lights = 1
      this.tournament = true
    })
  }
  /** 0x4087c0 */
  end() {
    if (voice.tutorial?.playing) voice.tutorial.stop()
    this.tips.closeAll()
    this.clearLists()
    this.attract = null
    this.loaded = false
    this.disposeMap()
  }
  /** 0x409180: the next level of the app's list, or the end of the game */
  async nextLevel() {
    this.app.save()
    const i = this.level
    this.level = i + 1
    const e = this.app.maps[i + 1]
    if (e) {
      if (!(await this.loadSkin(e.skin))) return
      await this.loadMap(e.file)
      return
    }
    this.end()
    this.app.menu.open(this.tournament ? 'tournament_gameover' : 'finished_game')
  }
  /** 0x409470: the skin, if it is another one */
  private async loadSkin(path: string) {
    if (path === this.skinPath) return true
    this.skinPath = path
    this.skin = null
    this.skin = await LevelSkin.load(path)
    return !!this.skin
  }
  /** 0x409d20: a map file; its music, the HUD's name, the map, then the level starts */
  async loadMap(file: string) {
    this.busy = true
    this.clearLists()
    file = file.toLowerCase()
    this.bonus = file.includes('bonus')
    if (this.bonus) {
      this.endT = 1000
      this.hearts = 0
    }
    this.tutorial = file.includes('tutorial')
    voice.inTutorial = this.tutorial
    this.mapName = file
    if (!this.bonus) {
      const tracks = child(this.node, 'music')!.kids
      const t = tracks[ftol(randUnit() * tracks.length)]
      music(textOf(t), true)
    } else music(textOf(child(this.node, 'bonustrack')), true)
    this.disposeMap()
    this.timer = 10000
    this.exitOpen = false
    if (!this.skin) throw new Error('Must load a skin before loading a map')
    const path = 'assets/maps/' + file
    if (!has(path)) throw new Error('Cannot find map file: ' + file)
    const x = parseXml(text(path))
    this.hud.mapName = this.app.levelName(this.level)
    const map = new GameMap(textOf(at(x, 'map/name')), this.skin)
    if (!(await this.loadTiles(map, textOf(at(x, 'map/tiles')), file))) {
      this.busy = false
      return
    }
    this.map = map
    spoken.clear()
    await this.reset()
    this.lights = 1
    this.loaded = true
    this.busy = false
    this.preview()
  }
  /** 0x414b20: the tiles, a row at a time; each number n is an object of /tiles/n's class */
  private async loadTiles(map: GameMap, tiles: string, file: string) {
    const t = tiles.split(' ')
    if (t.length < 280) throw new Error(`Could not load ${file}... incorrect number of tiles found: ${t.length} need: 280`)
    let granny = false,
      respawn = false,
      agents = false,
      i = 0
    for (let r = 0; r < 14; r++)
      for (let c = 0; c < 20; c++) {
        const n = parseInt(t[i++], 10) | 0
        if (n === 0) continue
        const nd = node('tiles/' + n)
        const o = nd && (await this.make(nd))
        if (!o) throw new Error(`Error in ${file}... bad map object`)
        const ty = o.typeId()
        if (ty === TileType.GrannySpawn) {
          if (granny) throw new Error(`Error in ${file}... has multiple granny spawn points`)
          granny = true
        } else if (ty === TileType.AgentRespawn) respawn = true
        else if (ty === TileType.AgentSpawn) agents = true
        map.grid[r + c * 14] = o
      }
    if (!granny) throw new Error(`Error in ${file}... has no granny spawn point!`)
    if (agents && !respawn) throw new Error(`Error in ${file}... has agents but no agent respawn point`)
    for (let r = 0; r < 14; r++)
      for (let c = 0; c < 20; c++) {
        const o = map.grid[r + c * 14]
        if (o && o.typeId() === TileType.Lava) map.lava.push(o)
      }
    map.loaded = true
    return true
  }
  /** 0x428f80: an object of a node's _class, initialised from the node */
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
      case 'LadderLandTile':
        return new Ladder()
      case 'HiddenLadderLandTile':
        return new HiddenLadder(this)
      case 'MonkeyBarsLandTile':
        return new MonkeyBars()
      case 'LavaLandTile':
        return new LavaTile(this.clock)
      case 'GrannySpawn':
        return new O.GrannySpawn(this)
      case 'CatSpawn':
        return new O.CatSpawn(this)
      case 'DogSpawn':
        return new O.DogSpawn(this)
      case 'AgentSpawn':
        return new O.AgentSpawn(this)
      case 'AgentRespawn':
        return new O.AgentRespawn()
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
  /** 0x408850: the level (re)starts: the lists emptied, every cell started, the flags as they start, this level's tips;
      Granny is moved to the end of the actors, to be drawn over them */
  private async reset() {
    this.busy = true
    this.clearLists()
    await this.map.start()
    this.lights = 1
    this.cantMove = false
    this.cantDig = false
    this.timers = true
    this.frozen = false
    this.tips.closeAll()
    this.tips.level()
    const i = this.actors.findIndex(a => a.kind() === ActorKind.Granny)
    if (0 <= i) this.actors.push(...this.actors.splice(i, 1))
    this.busy = false
  }
  /** 0x4089e0 */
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
  /** 0x408bc0 */
  requestNext() {
    this.next = true
  }
  /** 0x408b10: through the exit */
  levelDone() {
    if (!this.tournament || this.bonus) this.app.menu.open('levelsummary')
    else {
      this.hud.addScore(ftol(this.timer))
      this.app.menu.open('tournament_levelsummary')
    }
  }
  /** 0x409670: the last cat is saved */
  private openExit() {
    this.levelCleared.play()
    this.exitOpen = true
  }
  /** 0x408560: the rank the score earns */
  ranking() {
    let s = this.maxScore
    if (this.hud.points < s) s = this.hud.points
    const n = this.ranks.length
    let i = Math.trunc((n * s) / this.maxScore)
    if (n <= i) i = n - 1
    return this.ranks[i] ?? ''
  }
  /** the levelsummary page's flowers line (0x40f8f0 "flowers_found") */
  flowersText() {
    if (this.mapName.includes('bonus')) return 'Bonus hearts collected : ' + this.hearts
    if (O.flowers.total !== 0) return 'Flowers Found : ' + Math.trunc((O.flowers.grown * 100) / O.flowers.total) + '%'
    return 'No bonus flowers in level'
  }
  bonusResult(_i: number) {
    return ' ' // the bonus game's results (app+0x160): no page reaches one
  }

  /** 0x409870: the level's picture for the level selector, made the first time the level is played; and the highest
      level reached goes up to this one */
  private preview() {
    this.app.reached(this.level)
    const name = this.mapName
    if (hasPreview(name) || !this.skin) return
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
  addActor(a: Actor) {
    this.actors.push(a)
  }
  /** 0x409790 + 0x407080: an animation effect from the pool, behind the actors or in front */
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
  async makeGranny(n: XNode, spawn: MapObject) {
    const g = await Granny.make(this, n, spawn)
    this.granny = g
    this.actors.push(g)
  }
  async makeCat(n: XNode, spawn: MapObject) {
    this.actors.push(await Cat.make(this, n, spawn))
  }
  async makeDog(n: XNode, spawn: MapObject) {
    this.actors.push(await Dog.make(this, n, spawn))
  }
  async makeAgent(n: XNode, spawn: MapObject) {
    this.actors.push(await Agent.make(this, n, spawn))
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
  addDigging(t: Grass) {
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
  get rock() {
    return this.skin!.rock
  }
  /** 0x408540: digging is allowed and no menu is up */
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

  /** 0x408bd0: a frame of the level */
  update(g: CanvasRenderingContext2D, dt: number, hud: CanvasRenderingContext2D) {
    this.texts = []
    this.hudTexts = []
    this.textClip = null
    if (!this.loaded || this.busy) return
    // the lights off: only a square round Granny shows, through the darkness
    const dark = this.skin?.darkness
    let hole: [number, number] | null = null
    if (dark && this.granny && this.lights === 0) {
      g.fillStyle = '#000'
      g.fillRect(0, 0, 640, 480)
      hole = [ftol(this.granny.x) - (dark.w >> 1), ftol(this.granny.y) - (dark.h >> 1) - 16]
      g.save()
      g.beginPath()
      g.rect(hole[0], hole[1], dark.w, dark.h)
      g.clip()
    }
    this.skin?.draw(g, dt)
    this.map.update(g, dt, this.clock)
    for (let i = 0; i < this.digging.length; i++) {
      const t = this.digging[i]
      if (t.typeId() === TileType.Grass && !t.digDraw(g, dt)) this.digging.splice(i--, 1)
    }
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
    if (hole && dark) {
      g.restore()
      // the clip (0x424d60) cut the level's words too (they are blits on the same surface); the darkness picture goes over
      // them, so it is drawn on the layer above theirs (the HUD's, under the HUD)
      this.textClip = { x: hole[0], y: hole[1], w: dark.w, h: dark.h }
      darkFrame(hud, hole[0], hole[1], dark.w, dark.h)
      hud.drawImage(dark.el, hole[0], hole[1])
    }
    if (this.hud.draw(hud, this.hudTexts, !this.app.menu.busy())) this.app.menu.open('ingame')
    if (this.tournament && !this.bonus) {
      this.timer = single(this.timer - dt)
      if (this.timer < 0) this.timer = 0
      this.hud.timer(this.hudTexts, String(ftol(this.timer * 0.1)))
    }
    if (this.bonus) {
      this.endT = single(this.endT - dt)
      if (this.endT < 0) this.app.menu.open('levelsummary')
      if (this.endT < 0) this.endT = 0
      this.hud.timer(this.hudTexts, String(ftol(this.endT * 0.0333333)))
    }
    if (this.next) {
      this.next = false
      void this.nextLevel()
    }
    if (this.restart) {
      this.restart = false
      if (!this.tutorial) void this.reset()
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
  /** Granny's keys (her listener, 0x40a9c0) */
  key(code: string, down: boolean) {
    this.granny?.key(code, down)
  }
  blur() {
    if (this.granny) this.granny.keys = 0
  }
}

/** (not in the game) the black round the darkness window, on the layer the darkness picture is drawn on: the level's
    layer is black there already, but the browser scales each layer apart, and the picture's edge, blended with the
    clear layer round it, let the level show through as a thin frame */
function darkFrame(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = '#000'
  g.fillRect(0, 0, 640, Math.max(0, y))
  g.fillRect(0, y + h, 640, Math.max(0, 480 - y - h))
  g.fillRect(0, y, Math.max(0, x), h)
  g.fillRect(x + w, y, Math.max(0, 640 - x - w), h)
}
