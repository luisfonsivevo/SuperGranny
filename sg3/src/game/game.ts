/* Game controller: level build, frame order (0x4161b0), tutorial tips (TipWindow 0x472ad0/0x4732f0), HUD.
   No game code from prog.exe runs here; this is a port. */
import { single, ftol, srand } from './float.ts'
import { AnimSet, type Img } from './anim.ts'
import { AnimatedEffect, vector, type Effect, type V3 } from './fx.ts'
import { TextLayer } from './text.ts'
import { hudFont } from '../ui.ts'
import { newLevelVoices, voiceover, stopVoiceover, sfx as playFile, playList, type SfxEntry } from '../audio.ts'
import {
  MapCoin,
  MonkeyBarsTile,
  IcyTile,
  SuperRockTile,
  FakeGrassTile,
  FakeRockTile,
  WaterTile,
  LavaTile,
} from './specialTiles.ts'
import { Agent, SuperAgent, Dog, DemonPoodle, SkeletonPoodle } from './agents.ts'
import { playTable } from '../audio.ts'
import { rand } from './float.ts'
import { GameMap, MapObject, LandTile, GrassTile, RockTile, LadderTile, HiddenLadderTile, type GameObject } from './world.ts'
import { Cat, Grandma } from './actors.ts'
import { BonusFlower, SuperFlower, CatDoor, ExitFlower, GrannySpawn, CatSpawn } from './objects.ts'
import { PowerupSpawn, Powerup, Throwable, VineBase, Vine, UsingObject, AgentTrap } from './items.ts'
import {
  SpringBlock,
  Teleport,
  TeleportTarget,
  Pirate,
  Switch,
  Cage,
  CrumblingTile,
  ConveyorBelt,
  LockedDoor,
  Gate,
  AirJet,
  AirJetBase,
  CatGate,
  LightSwitch,
} from './mechanisms.ts'
import { MovingPlatform, MovingPlatformBase } from './platforms.ts'
import { CrateSpawn } from './crate.ts'
import { NEW_AGENTS, Bat } from './enemies.ts'
import { CatSub, CharState, ExitState, FlowerState, Item, Key, SuperFlowerState, TileType } from './codes.ts'

const LAVA = { t: 0 }
/* App globals (not Game fields): the app clock DAT_004ef7f8, ProcessNextFrame's frame-time average, the tips' wait
   DAT_004ec3a4 */
const APP = { clock: 0, prevDt: 0, tipWait: 0 }

export type SetData = { anims: Record<string, string>; left: string[]; right: string[]; art: string[]; sound?: string }
export type TipData = {
  x: number
  y: number
  strings: string[]
  arrows: { x: number; y: number; img: string }[]
  voiceover?: string
  enemiesmove?: string
  candig?: string
  canmove?: string
  candirtrespawn?: string
  codenext?: string
  timer?: string
  tilenext?: { x: number; y: number; next: string }
  img: string
  rect: [number, number, number, number]
  off: [number, number] // the template's window art, text rect and offset
  dynamic: boolean
  blocking: boolean
  disabled: boolean
  sound?: string // +0x78, +0x7a, +0x79, the template's soundfx
}
export type LevelData = {
  world: string
  strings: Record<string, string>
  throwable?: { count: number; gravity: number; vx: number; vy: number }
  name: string
  cells: number[]
  cellData: Record<string, string>[]
  types: Record<
    number,
    {
      cls: string
      set?: string
      sound?: string
      extra?: Record<string, string>
      attrs?: Record<string, string>
      vals?: Record<string, string>
      fonts?: Record<string, string>
    }
  >
  tutorial: boolean
  sets: Record<string, SetData>
  /** map <bonus> (map+0xc); the level skin's <drmeow> voices (game+0x4ac, 0x415090) */
  bonus: boolean
  drmeow: SfxEntry[]
  agents: Record<string, import('./agents.ts').AgentDef>
  tips: Record<string, TipData>
  first: string[]
  flags: string[]
  bgAnims: {
    frames: string[]
    x: number
    y: number
    vx: number
    vy: number
    frameTime: number
    pause: number
    initPause: number
    loop: boolean
  }[]
  skinSets?: Record<string, string>
  /** game.txt <fx><shine>'s set */
  shine?: string
  /** game.txt <animeffect>'s set */
  animEffect?: string
  /** the map's <skin> (app+0x570 holds the one loaded) */
  skinName: string
}

/** What Game::levelComplete (0x414aa0) hands to the profile: HUD score / 10, flowers picked / in the map, coins, level time (0x4d8). */
export type LevelResult = { score: number; picked: number; total: number; coins: number; time: number }

class Tip {
  scale = 0 // +0x58
  open = true // +0x54
  timer = 0
  timed = false
  x: number
  y: number // +0x5c, +0x60
  sounded = false // +0x6c
  /** 0x472ad0: a dynamic tip is placed away from Granny (x 630 - w/2 when she is in the left half, else w/2 + 10; y h/2 + 10 when
      she is in the lower half, else 470 - h/2, w and h being the template's text rect); others at their x, y */
  constructor(
    readonly d: TipData,
    readonly key = '',
    granny: { x: number; y: number } | null = null,
  ) {
    if (d.timer) {
      this.timer = single(parseFloat(d.timer))
      this.timed = true
    }
    const w = d.rect[2],
      h = d.rect[3]
    if (!d.dynamic || !granny) {
      this.x = d.x
      this.y = d.y
    } else {
      this.x = granny.x <= 320 ? 0x276 - (w >> 1) : (w >> 1) + 10
      this.y = 240 < granny.y ? (h >> 1) + 10 : 0x1d6 - (h >> 1)
    }
  }
}

/** the DAT_004ef718 slot of each one-time tip, as its caller passes it to 0x422940 */
export const TIP_SLOTS: Record<string, number> = {
  flower: 0,
  vine: 1,
  overworld: 2,
  shop: 8,
  key: 9,
  umbrella: 10,
  watercan: 11,
  jackhammer: 12,
  pan: 13,
  bomb: 14,
  shopping_bag: 15,
  shoes: 16,
  whistle: 17,
  atom: 18,
  dog: 19,
  weiner_dog: 20,
  demon_poodle: 21,
  bulldog: 22,
  robot: 23,
  bat: 24,
  monkey: 25,
  bonus_level: 26,
  coin: 32,
  first_medal: 33,
  elevator: 34,
  counterbalance: 35,
  cage: 36,
  cat_gate: 37,
  gate: 38,
  teleport: 39,
  crate: 40,
  agent_trap: 41,
}

/** IngameHud score keeping (0x439aa0 / 0x43a440), minus the anti-tamper mirror which only guards against memory editing. */
class Hud {
  score = 0
  flowers = 0 // +0x60, +0x5c
  /** the lives drawn are the profile's DAT_004ef6c0, read at each draw (0x439fb0) */
  constructor(private livesOf: () => number) {}
  get lives() {
    return this.livesOf()
  }
  addScore(n: number) {
    this.score += n
  }
  addFlower(n: number) {
    this.score += n * 50
    this.flowers += n
  }
}

export class Game {
  /* the level's data (0x415290 loads the map, 0x415090 the skin) */
  data!: LevelData
  images!: Map<string, Img>
  map!: GameMap // game+0x538
  text!: TextLayer
  objects: GameObject[] = [] // game+0x4f8
  granny: Grandma | null = null // DAT_004ef7e0
  hud: Hud // game+0x53c
  rescued = false // game+0x578
  dirtRespawn = true // game+0x49f
  /** DAT_004f7e30: a global clock (+ dt every Map::update, never reset) for the bog's haze */
  get lavaTime() {
    return LAVA.t
  }
  set lavaTime(v: number) {
    LAVA.t = v
  }
  cantMove = false // game+0x49c
  cantDig = false // game+0x49d
  idleCats = 0 // DAT_004ef620
  pending = '' // app+0xd184 (codenext)
  tips: Tip[] = []
  done = false // game+0x4bd: the map is torn down at the end of this frame (0x4147b0)
  onComplete: ((r: LevelResult) => void) | null = null
  onFell: ((msg: string) => void) | null = null
  /** the profile's coin slots of the level being played (record +0x114.., by <number>), read and written in place (0x4545d0,
      0x4547d0: DAT_004ef6cc += 10 with the slot) */
  coinTaken: (n: number) => boolean = () => false
  takeCoin: (n: number) => void = () => {}
  time = 0 // game+0x4dc, copied to +0x4d8 on completion
  /* effect lists, in the order Game::update runs them (0x4161b0) */
  fxBack: Effect[] = [] // game+0x51c  after the dig list, before the objects (dirt crumbs)
  fxMid: Effect[] = [] // game+0x510  animated effects, after the objects
  fxFront: Effect[] = [] // game+0x504  particles and strings
  fxTop: Effect[] = [] // game+0x528  after the objects' second draw pass
  digging: LandTile[] = [] // game+0x4ec (tiles being dug / refilling)
  levelIndex = 0 // game+0x4e4
  get prevDt() {
    return APP.prevDt
  }
  set prevDt(v: number) {
    APP.prevDt = v
  }
  private maskCanvas = document.createElement('canvas')
  /** app+0x570: the skin loaded; the skin's background objects (+0x534) and Dr. Meow (+0x4ac) go with it */
  private skinName = ''
  drmeow: SfxEntry[] = []

  /** 0x4131f0, once for the app: the HUD, the shine clock (100), the spotlight off; srand(time(NULL)) */
  constructor(livesOf: () => number) {
    this.hud = new Hud(livesOf)
    this.shineT = single(100)
    this.dim = false
    srand(Math.floor(Date.now() / 1000))
  }
  /** the page's layers: the game's text over the game canvas; the tips' canvas and text over both (and over the HUD) */
  tipText!: TextLayer
  private tipG!: CanvasRenderingContext2D
  /** the layer over the level's words: the darkness, the dim, the spotlights' second pass, the top effects and the HUD */
  hudText!: TextLayer
  private hudG!: CanvasRenderingContext2D
  attachText(
    t: TextLayer,
    tipText: TextLayer,
    tipG: CanvasRenderingContext2D,
    hudText: TextLayer,
    hudG: CanvasRenderingContext2D,
  ) {
    this.text = t
    this.tipText = tipText
    this.tipG = tipG
    this.hudText = hudText
    this.hudG = hudG
  }

  /** 0x415ff0(level): a level of the world starts. (0x415d40 then picks it from the world's list and loads its skin and map.) */
  beginLevel(levelIndex: number, data: LevelData, images: Map<string, Img>) {
    this.hud.score = 0
    this.hud.flowers = 0 // 0x439a80(0), 0x439a10(0)
    this.lights = 1
    this.cantMove = false
    this.cantDig = false
    this.dirtRespawn = true
    this.enemiesFrozen = false
    this.rescued = false
    this.levelIndex = levelIndex
    // 0x415090: only a skin other than the one loaded is loaded (its background objects and Dr. Meow anew)
    if (data.skinName !== this.skinName) {
      this.skinName = data.skinName
      this.bg = null
      this.drmeow = data.drmeow
    }
    this.loadMap(data, images)
    // 0x415d40, after the map's load: Dr. Meow's moment
    this.drMeowSaid = false
    this.drMeowT = single((rand() / 32767) * 3600.0)
    this.lights = 1
  }
  /** 0x415290: the map is loaded (again, for a tutorial or bonus retry): the old one goes, the new one is built and started */
  loadMap(data: LevelData, images: Map<string, Img>) {
    this.clear()
    this.data = data
    this.images = images
    // the map object goes, with the lists its tiles were in (cages, gates, conveyors, pirates: removed by their dtors)
    this.map = new GameMap(this)
    this.cages = []
    this.gates = []
    this.conveyors = []
    this.pirates = []
    this.rescued = false
    this.time = 0
    this.build()
    this.lights = 1
  }
  /** 0x413b60: the game objects, the 0x504 and 0x51c effect lists, the 0x510 animations and the dig list go; Granny's pointer is
      cleared. The 0x528 list (the bone, the monkey-off animation) is not touched. */
  /** 0x4147b0: the map goes: the tips' voiceover stopped, the tips closed, the objects and lists cleared, Dr. Meow stopped */
  teardown() {
    stopVoiceover()
    this.tips = []
    this.pending = '' // 0x41f980(1)
    this.clear()
    this.drMeowStop()
  }
  private clear() {
    // the objects are deleted (their dtors take them out of the collision manager's moving list, map+0x24): without this a
    // soft restart (the same map kept) left the old enemies in it, invisible but still catching Granny where they stood
    if (this.map) {
      const gone = new Set<unknown>(this.objects)
      this.map.col.dyn = this.map.col.dyn.filter(o => !gone.has(o))
      // and the cages out of their groups' lists (0x4f7fa8: their dtors take them out), so a restart's new cages are the
      // only ones
      for (let n = 0; n < this.cages.length; n++) if (this.cages[n]) this.cages[n] = this.cages[n].filter(c => !gone.has(c))
    }
    this.objects = []
    this.fxFront = []
    this.fxBack = []
    this.fxMid = []
    this.digging = []
    this.granny = null
  }
  img(k: string) {
    return this.images.get(k)!
  }

  /** level load: objects in file order (row-major), then placement (slot 34) in the same order */
  build() {
    const make: Record<number, () => MapObject> = {
      [TileType.Grass]: () => new GrassTile(),
      [TileType.Rock]: () => new RockTile(),
      [TileType.Ladder]: () => new LadderTile(),
      [TileType.HiddenLadder]: () => new HiddenLadderTile(),
      [TileType.GrannySpawn]: () => new GrannySpawn(),
      [TileType.CatSpawn]: () => new CatSpawn(),
      [TileType.Exit]: () => new ExitFlower(),
      [TileType.CatDoor]: () => new CatDoor(),
      [TileType.BonusFlower]: () => new BonusFlower(),
      [TileType.SuperBonusFlower]: () => new SuperFlower(),
      [TileType.MonkeyBars]: () => new MonkeyBarsTile(),
      [TileType.FakeGrass]: () => new FakeGrassTile(),
      [TileType.Icy]: () => new IcyTile(),
      [TileType.FakeRock]: () => new FakeRockTile(),
      [TileType.SuperRock]: () => new SuperRockTile(),
      [TileType.MapCoin]: () => new MapCoin(),
      [TileType.SuperAgentSpawn]: () => new AgentSpawn('superagent'),
      [TileType.SuperAgentRespawn]: () => new AgentRespawn(TileType.SuperAgentRespawn),
      [TileType.VineBase]: () => new VineBase(),
      [TileType.Vine]: () => new Vine(),
      [TileType.WateringCanSpawn]: () => new PowerupSpawn(),
      [TileType.DogSpawn]: () => new AgentSpawn('dog'),
      [TileType.DemonPoodleSpawn]: () => new AgentSpawn('demonpoodle'),
      [TileType.SkeletonPoodleSpawn]: () => new AgentSpawn('skeletonpoodle'),
      [TileType.DemonPoodleRespawn]: () => new AgentRespawn(TileType.DemonPoodleRespawn),
      [TileType.MonkeySpawn]: () => new AgentSpawn('monkey'),
      [TileType.WeinerDogSpawn]: () => new AgentSpawn('weinerdog'),
      [TileType.RobotSpawn]: () => new AgentSpawn('robot'),
      [TileType.RobotRespawn]: () => new AgentRespawn(TileType.RobotRespawn),
      [TileType.BatSpawn]: () => new BatSpawn(),
      [TileType.KeySpawn]: () => new PowerupSpawn(),
      [TileType.SneakersSpawn]: () => new PowerupSpawn(),
      [TileType.WhistleSpawn]: () => new PowerupSpawn(),
      [TileType.AtomSpawn]: () => new PowerupSpawn(),
      [TileType.SpringBlock]: () => new SpringBlock(),
      [TileType.Pirate]: () => new Pirate(),
      [TileType.CageSwitch]: () => new Switch(),
      [TileType.GateSwitch]: () => new Switch(),
      [TileType.ConveyorSwitch]: () => new Switch(),
      [TileType.Crumbling]: () => new CrumblingTile(),
      [TileType.ConveyorLeft]: () => new ConveyorBelt(),
      [TileType.ConveyorRight]: () => new ConveyorBelt(),
      [TileType.LockedDoor]: () => new LockedDoor(),
      [TileType.Gate]: () => new Gate(),
      [TileType.CatGate]: () => new CatGate(),
      [TileType.LightSwitch]: () => new LightSwitch(),
      [TileType.Lava]: () => new LavaTile(),
      [TileType.Water]: () => new WaterTile(),
      [TileType.CrateSpawn]: () => new CrateSpawn(),
      [TileType.AirJetBase]: () => new AirJetBase(),
      [TileType.AirJet]: () => new AirJet(),
      [TileType.AgentTrap]: () => new AgentTrap(),
      [TileType.JackhammerSpawn]: () => new PowerupSpawn(),
      [TileType.PanSpawn]: () => new PowerupSpawn(),
      [TileType.UmbrellaSpawn]: () => new PowerupSpawn(),
      [TileType.BombSpawn]: () => new PowerupSpawn(),
      [TileType.BagSpawn]: () => new PowerupSpawn(),
      [TileType.Track]: () => new MovingPlatform(),
      [TileType.TrackStart]: () => new MovingPlatform(),
      [TileType.TrackEnd]: () => new MovingPlatform(),
      [TileType.Elevator]: () => new MovingPlatformBase(),
      [TileType.PlatformAcross]: () => new MovingPlatformBase(),
      [TileType.PlatformUpDown]: () => new MovingPlatformBase(),
      [TileType.CounterBalanceA]: () => new MovingPlatformBase(),
      [TileType.CounterBalanceA + 1]: () => new MovingPlatformBase(),
      [TileType.CounterBalanceA + 2]: () => new MovingPlatformBase(),
      [TileType.CounterBalanceA + 3]: () => new MovingPlatformBase(),
      [TileType.CounterBalanceB]: () => new MovingPlatformBase(),
      [TileType.CounterBalanceB + 1]: () => new MovingPlatformBase(),
      [TileType.CounterBalanceB + 2]: () => new MovingPlatformBase(),
    }
    for (let n = 0; n < 10; n++) make[TileType.Teleport + n] = () => new Teleport()
    for (let n = 0; n < 10; n++) make[TileType.TeleportTarget + n] = () => new TeleportTarget()
    this.data.cells.forEach((t, i) => {
      if (t === TileType.None) return
      const mk = make[t]
      if (!mk) throw new Error(`tile ${t} (${this.data.types[t]?.cls ?? 'unknown class'}) is not implemented`)
      const o = mk()
      o.game = this
      o.cell = this.data.cellData[i] ?? {}
      o.tile = t
      ;(o as unknown as { init?: () => void }).init?.()
      o.readCell() // slot 33: the cell's own settings
      const col = i % 20,
        row = (i / 20) | 0
      o.col = col
      o.row = row
      this.map.col.grid[row + col * 14] = o
      this.map.objects.push(o)
    })
    this.start(false)
  }

  /** 0x414890 Game start / restart. keep = the retry after a death outside tutorials and bonus levels (0x416c1e: 57a with
      lives >= 0): the same map is placed again, keeping what has been done in it (0x448bc0 with param 1). */
  start(keep: boolean) {
    this.clear() // 0x413b60
    newLevelVoices(this.data.tutorial) // 0x470f30: the voices said so far may be said again
    this.lights = 1 // game+0x4e0
    this.cantMove = false
    this.cantDig = false
    this.dirtRespawn = true
    this.enemiesFrozen = false
    this.rescued = false
    this.mapInit(keep)
    // the bonus level's clock: game+0x4cc and +0x4d0 = 1380 (DAT_004c604c)
    if (this.data.bonus) this.bonusT = single(1380)
    this.tips = []
    this.pending = '' // 0x41f980(1)
    // a tutorial map (game+0x4cd, in adventure mode) opens every tip under /tips/tutorial/<level index + 1>
    if (this.data.tutorial) for (const k of this.data.first) this.openTip(k)
    // the first object of kind 0 (Grandma) is moved to the end of the list, so she is updated and drawn after every cat and enemy
    const gi = this.objects.findIndex(o => (o as { kind?: () => number }).kind?.() === 0)
    if (gi >= 0) this.objects.push(...this.objects.splice(gi, 1))
  }

  /** 0x448bc0 Map init */
  private mapInit(keep: boolean) {
    const m = this.map,
      tut = this.data.tutorial
    this.idleCats = 0
    // the picked flowers are counted again (picked, not seed or trampled seed) before the list is rebuilt
    let picked = 0
    if (keep && !tut)
      for (const fl of m.flowers as BonusFlower[]) if (fl.st !== FlowerState.Seed && fl.st !== FlowerState.TrampledSeed) picked++
    m.picked = picked
    m.flowers = []
    m.lava = []
    m.catSpawns = []
    // the gates' and conveyors' lists of numbers 0..9 emptied (0x4f7e40, 0x4f7ee0): their tiles' place adds them again
    for (let n = 0; n < 10; n++) {
      this.gates[n] = []
      this.conveyors[n] = []
    }
    this.piratesTaken = 0 // map+0x550
    let vineOrTrap = false,
      doorLocked = false
    let exit: ExitFlower | null = null,
      exitGrown = false
    for (const o of m.objects) {
      const id = o.typeId()
      const flowerPicked =
        id === TileType.BonusFlower &&
        (o as BonusFlower).st !== FlowerState.Seed &&
        (o as BonusFlower).st !== FlowerState.TrampledSeed
      if (id === TileType.AgentTrap) vineOrTrap = true
      const vineGrown = id === TileType.VineBase && (o as VineBase).isGrown()
      if (id === TileType.VineBase && (!vineGrown || !keep)) vineOrTrap = true
      const doorOpen = id === TileType.LockedDoor && !(o as LockedDoor).isLocked()
      if (id === TileType.LockedDoor && (!doorOpen || !keep)) doorLocked = true
      if (id === TileType.Exit) {
        exit = o as ExitFlower
        exitGrown = exit.st === ExitState.Open || exit.st === ExitState.Grow
      }
      const gateOpen = id === TileType.CatGate && !(o as CatGate).isClosed()
      const superFlower = id === TileType.SuperBonusFlower ? (o as SuperFlower) : null
      const superPicked = !!superFlower && superFlower.st !== SuperFlowerState.Seed,
        superActive = !!superFlower && superFlower.active
      if (tut && id === TileType.CatSpawn) (o as CatSpawn).pending = true
      if (o.type !== TileType.WateringCanSpawn && o.type !== TileType.KeySpawn) o.place(m, o.col, o.row)
      if (keep) {
        if (flowerPicked) (o as BonusFlower).regrow() // 0x450b60: its colour again, no sound, picked
        if (vineGrown) (o as VineBase).grow() // 0x455530
        if (doorOpen) (o as LockedDoor).unlock() // 0x4507f0
        if (gateOpen) (o as CatGate).setOpen() // 0x454120
        if (superFlower && superPicked) {
          superFlower.st = SuperFlowerState.Flower
          superFlower.anim.play('idle')
        } else if (superFlower && superActive) superFlower.activate()
      }
    }
    // the key's spawn only while a door is locked, the watering can's only with an ungrown plant or a trap
    for (const o of m.objects)
      if (
        o.typeId() === TileType.PlatformBase ||
        (o.type === TileType.KeySpawn && doorLocked) ||
        (o.type === TileType.WateringCanSpawn && vineOrTrap)
      )
        o.place(m, o.col, o.row)
    if (!tut) {
      const all = m.catSpawns.length === m.rescuedCount
      if (exit && (m.catSpawns.length === 0 || (keep && all && exitGrown))) exit.open()
      if (m.catSpawns.length === 0 || all) this.rescued = true
    } else {
      m.picked = 0
      m.rescuedCount = 0
    }
  }
  addObject(o: GameObject) {
    this.objects.push(o)
  }
  /** Grandma::draw sub 8 (0x41b0xx): /tiles/57/bomb, owned by the spawn point of the bomb she carried, at (x, y) */
  placeBomb(spawner: PowerupSpawn, x: number, y: number) {
    const b = new Powerup(spawner, 'bomb')
    b.game = this
    b.init()
    b.pos = { x, y, z: 0 }
    this.addObject(b)
  }
  /** Grandma::draw sub 9 (0x41b2c0): the bag's throwable at her hand: (x + 32 facing right, else x; y - 8), its own speed
      mirrored when she faces left */
  throwBag(gr: Grandma) {
    const t = new Throwable()
    t.game = this
    t.init()
    const px = single((gr.facing ? 32 : 0) + gr.x),
      py = single(gr.y - 8.0)
    const vx = gr.facing ? t.vx : -t.vx,
      vy = t.vy
    t.x = px
    t.y = py
    t.z = gr.z
    t.vx = vx
    t.vy = vy
    t.vz = 0
    t.setMap(this.map)
    this.addObject(t)
  }
  /** the bomb's smoke (0x412400 with animations/bomb_blow_animation, 'smoke_up', into the 0x504 list) */
  bombSmoke(p: V3) {
    const s = this.data.sets.bomb_blow_animation
    if (s)
      this.fxFront.push(
        new AnimatedEffect(
          new AnimSet(
            s.anims,
            s.art.map(k => this.img(k)),
          ),
          'smoke_up',
          p,
          vector(),
          vector(),
        ),
      )
  }
  /** 0x414360: every object of kind (slot 4) 2, 3, 4, 6 or 7 (the dog, agents, the bulldog, ...) within r of p is flagged
      (+0x91) to die on its next update */
  blast(p: V3, r: number) {
    for (const o of this.objects) {
      const k = (o as unknown as { kind?: () => number }).kind?.() ?? 8
      if (k !== 2 && k !== 3 && k !== 4 && k !== 7 && k !== 6) continue
      const dx = o.x - p.x,
        dy = o.y - p.y,
        dz = o.z - p.z
      if (single(Math.sqrt(single(single(dz * dz + dx * dx) + dy * dy))) <= r) (o as unknown as { killed: boolean }).killed = true
    }
  }
  /* links between objects (the original keeps them on the map or in globals) */
  teleportTargets: (TeleportTarget | undefined)[] = [] // map+0x4a0
  pirates: Pirate[] = [] // map+0x544
  piratesTaken = 0 // map+0x550
  cages: Cage[][] = [] // 0x4f7fa8 + n*16
  gates: Gate[][] = [] // 0x4f7e40 + n*16
  conveyors: ConveyorBelt[][] = [] // 0x4f7ee0 + n*16
  /** MapObject placement 0x46fe60 for a caged object: a Cage on it, in its group, solid, among the objects */
  cageAround(o: MapObject) {
    const c = new Cage(this, o, o.caged)
    o.cage = c
    c.setMap(this.map)
    ;(this.cages[o.caged] ??= []).push(c)
    this.addObject(c)
  }
  /** a UsingObject (the key into a lock, the water onto a plant) into the particle list */
  useItemOn(anim: AnimSet, target: MapObject, spawner: PowerupSpawn | null, from: V3, to: V3, timer: number, img: Img) {
    this.addParticle(new UsingObject(this, anim, target, spawner, from, to, timer, img))
  }
  /** game+0x24..: the first agent standing in each cell this frame */
  agentGrid: (Agent | null)[] = new Array(280).fill(null)
  /** game+0x4a0: the tips' <enemiesmove>false freezes enemies */
  enemiesFrozen = false
  sfxFrom(set: string | undefined, name: string) {
    if (set !== undefined) playTable(set, name, rand)
  }
  liveCats() {
    return this.objects.filter(o => o instanceof Cat && o.alive).length
  }
  /** 0x4145f0 */
  countIdleCats() {
    return this.objects.filter(o => o instanceof Cat && (o as Cat).sub === CatSub.Waiting).length
  }
  activateSuperFlowers() {
    for (const o of this.map.objects) if (o instanceof SuperFlower) o.activate()
  }
  /** 0x422940 with the slot each caller passes */
  showTipOnce(k: string) {
    const name = k.replace('/tips/tips/', ''),
      slot = TIP_SLOTS[name]
    if (slot !== undefined) this.generalTip(name, slot)
  }
  /** the "grannydied" page (0x422630 via Grandma::update): opening it stops the game until Continue */
  /** 0x422630: opens "grannydied" (once: it does nothing while a page is open) */
  fell(msg: string) {
    this.drMeowStop()
    this.onFell?.(msg)
  } // 0x422630 (its page test is Level's), 0x413ca0
  /* Dr. Meow (Futureland's <drmeow>): one random line per level at rand() / 32767 * 3600 ticks (0x415d40), in adventure mode
     outside tutorials; while it is still to come Granny's warp-in line is the silent entry 0 (0x413cc0) */
  drMeowT = 0 // game+0x4a4
  drMeowSaid = false // game+0x4a8
  private drMeowSound: { stop: () => void } | null = null
  drMeowCanPlay() {
    return this.drmeow.length > 0 && !this.data.tutorial && !this.drMeowSaid
  }
  drMeowStop() {
    this.drMeowSound?.stop()
  }
  /** game+0x4d0: a bonus level's time left (ticks); at 0 the level is complete; drawn as seconds at the top */
  bonusT = 0
  /** strings.txt by path (FUN_0047f7c0 on DAT_004fbfc4) */
  str(path: string) {
    return this.data.strings[path] ?? ''
  }
  /** app+0xd0d0, the adventure being played ("pirates") */
  get world() {
    return this.data.world
  }
  /** 0x414aa0: record the result, open "levelsummary", and set +0x4bd so the map is destroyed after this frame (the exit flower
      that plays "idle" on the same tick is never drawn again) */
  levelComplete() {
    this.drMeowStop() // 0x414aa0 -> 0x413ca0
    this.done = true // +0x4bd
    this.onComplete?.({
      score: Math.trunc(this.hud.score / 10),
      picked: this.map.picked,
      total: this.map.flowers.length,
      coins: this.map.objects.filter(o => o.typeId() === TileType.MapCoin).length,
      time: this.time,
    })
  }

  /* ---- effects ---- */
  /** 0x413ec0(game, 0, 0, "animeffect") + 0x4113a0: an animation from game.txt <animeffect>'s set into the 0x510 list */
  animEffect(name: string, p: V3, v: V3, a: V3, life = 0, top = false) {
    const s = this.data.sets[this.data.animEffect ?? '']
    const e = new AnimatedEffect(
      new AnimSet(
        s.anims,
        s.art.map(k => this.img(k)),
      ),
      name,
      p,
      v,
      a,
    )
    if (life) {
      e.timed = true
      e.life = life
    } // 0x411450
    ;(top ? this.fxTop : this.fxMid).push(e) // 0x413ec0: the 0x528 list or the 0x510 one
  }
  /** game+0x4e0: 1 lights on; 0 (a light switch) only a window around Granny shows, under the skin's <darkness> */
  lights = 1
  /** game+0x4d4: every 100 ticks a random idle cat shines (game/fx/shine, the 0x504 list) */
  shineT = 0
  private darkAt: { x: number; y: number } | null = null
  /** the shop's powerups this level: Shield DAT_004ef6f4, Dog Bone 708, Monkey Off 70c */
  power = { shield: false, bone: false, monkey: false }
  /** game+0x4bf / +0x4c4: the powerup spotlight, a black veil up to 180/255 (in over 30 ticks, out over the last 30 of 150) */
  dim = false
  dimT = 0
  private shine(dt: number) {
    this.shineT = single(this.shineT - dt)
    const sp = this.map.catSpawns as CatSpawn[]
    if (!(this.shineT < 0) || !sp.length || !this.data.shine || !this.data.sets[this.data.shine]) return
    for (let i = 0; i < 10; i++) {
      const c = sp[rand() % sp.length]?.cat
      if (c && c.state === CharState.Action) {
        const s = this.data.sets[this.data.shine]
        this.fxFront.push(
          new AnimatedEffect(
            new AnimSet(
              s.anims,
              s.art.map(k => this.img(k)),
            ),
            'shine',
            vector(c.x, c.y, c.z),
            vector(),
            vector(),
          ),
        )
        this.shineT = single(100)
        break
      }
    }
  }
  dimOn() {
    if (!this.dim) {
      this.dimT = 0
      this.dim = true
    }
  }
  dimOff() {
    this.dimT = 0
    this.dim = false
  }
  private drawDim(g: CanvasRenderingContext2D) {
    if (!this.dim) return
    const t = this.dimT
    const a = t < 30 ? (t / 30) * 180 : t < 120 ? 180 : ((150 - t) / 30) * 180
    g.fillStyle = `rgba(0,0,0,${Math.max(0, ftol(a)) / 255})`
    g.fillRect(0, 0, 640, 480)
  }
  /** AnimatedMapBackgroundObject update 0x44aac0: hidden while its pause runs; moves by its velocity; a frame per frame_time;
      after the last frame the pause (animpause) starts, and without looping it goes back to where it started */
  private bg: { x: number; y: number; t: number; i: number; pause: number }[] | null = null
  private drawBgAnims(g: CanvasRenderingContext2D, dt: number) {
    const defs = this.data.bgAnims
    this.bg ??= defs.map(d => ({ x: d.x, y: d.y, t: d.frameTime, i: 0, pause: d.initPause }))
    defs.forEach((d, k) => {
      const o = this.bg![k]
      if (0 < o.pause) {
        o.pause = single(o.pause - dt)
        return
      }
      o.x = single(o.x + dt * d.vx)
      o.y = single(d.vy * dt + o.y)
      o.t = single(o.t - dt)
      if (o.t < 0) {
        o.i++
        o.t = d.frameTime
        if (o.i === d.frames.length) {
          o.pause = d.pause
          o.i = 0
          if (!d.loop) {
            o.x = d.x
            o.y = d.y
          }
        }
      }
      const fr = d.frames[o.i]
      if (fr) g.drawImage(this.img(fr).el, ftol(o.x), ftol(o.y))
    })
  }
  /** 0x413c80 */
  addParticle(e: Effect) {
    this.fxFront.push(e)
  }
  /** 0x413c90 */
  addBackParticle(e: Effect) {
    this.fxBack.push(e)
  }
  private runFx(list: Effect[], g: CanvasRenderingContext2D, dt: number) {
    for (const e of [...list]) if (!e.update(g, dt)) list.splice(list.indexOf(e), 1)
  }

  /* ---- tutorial tips ---- */
  /** 0x41fa30 + 0x472ad0 */
  openTip(k: string) {
    const d = this.data.tips[k]
    for (const t of this.tips) t.open = false
    this.pending = ''
    if (!d) return
    const t = new Tip(d, k, this.granny)
    if (d.disabled) return // 0x41fa30: a disabled tip is freed at once (its slot stays used)
    if (d.canmove !== undefined) {
      this.cantMove = d.canmove !== 'true'
      if (!this.cantMove && this.granny) this.granny.keys = 0
      if (this.cantMove && this.granny) this.granny.keys = 0
    }
    if (d.candig !== undefined) this.cantDig = d.candig !== 'true'
    if (d.candirtrespawn !== undefined) this.dirtRespawn = d.candirtrespawn === 'true'
    if (d.enemiesmove !== undefined) this.enemiesFrozen = d.enemiesmove !== 'true'
    if (d.codenext) this.pending = d.codenext
    if (d.sound) playFile(d.sound) // 0x472ad0: the template's soundfx as the window is made
    this.tips.push(t)
  }
  /** 0x422940: a one-time tip (/tips/tips/<name>, profile slot DAT_004ef718[slot]): only when its slot is unused and no tip is up
      (app+0xf0f8 empty, closing ones included); the slot is used even when the tip is disabled. Then 60 ticks before a key can
      dismiss it (DAT_004ec3a4). */
  tipSlot: ((slot: number) => boolean) | null = null
  get tipWait() {
    return APP.tipWait
  }
  set tipWait(v: number) {
    APP.tipWait = v
  }
  generalTip(name: string, slot: number) {
    if (this.tips.length > 0 || !this.tipSlot?.(slot)) return
    this.openTip('/tips/tips/' + name)
    this.tipWait = 60
  }
  /** a blocking tip is up (app+0xd0f4, set while the tips run): the game is not updated, the page gets dt 0 */
  get blocked() {
    return this.tips.some(t => t.d.blocking)
  }
  /** 0x4396xx: after the wait, a mouse button or a key closes every tip (0x41f980) */
  anyKey() {
    if (this.blocked && this.tipWait < 0) for (const t of this.tips) t.open = false
  }
  /** DAT_004ef7f8: the app's clock (ticks), for the blinking "press any key" */
  get clock() {
    return APP.clock
  }
  set clock(v: number) {
    APP.clock = v
  }
  /** 0x423640 (Granny took an item): a tip closed by the item timing out comes back; taking the watering can moves on from 3_2 */
  private reopen = '' // app+0xd190/+0xd194
  itemPicked(id: Item) {
    if (this.reopen) {
      const k = this.reopen
      this.reopen = ''
      this.openTip(k)
    }
    if (id === Item.WateringCan) this.trigger('/tips/tutorial/3_2')
  }
  /** 0x423700 (an item timed out, in a tutorial): "Oh, bother!" replaces the open tip, which is remembered for the next pickup */
  itemTimeout() {
    if (!this.data.tutorial) return
    const cur = this.tips.find(t => t.open)?.key ?? ''
    const k = '/tips/tutorial/item_timeout'
    if (!this.data.tips[k]) return
    this.openTip(k)
    if (cur) this.reopen = cur
  }
  /** the code triggers (0x4233d0, 0x423450, 0x423490, 0x4235a0, 0x4235e0 ...): advance when the pending codenext matches */
  trigger(k: string) {
    if (this.pending === k) this.openTip(k)
  }
  catNearGranny() {
    this.trigger('/tips/tutorial/1_3')
    if (this.pending === '/tips/tutorial/1_11' && this.idleCats === 0) this.openTip('/tips/tutorial/1_11')
  }

  /* ---- input (0x41d2b0) ---- */
  key(code: string, down: boolean) {
    const g = this.granny
    if (!g) return
    const set = (bit: number, allowed: boolean) => {
      if (down && allowed) g.keys |= bit
      else g.keys &= ~bit
    }
    switch (code) {
      case 'Enter':
      case 'Space':
        set(Key.Dig, !this.cantDig)
        break
      case 'ArrowLeft':
        set(Key.L, !this.cantMove)
        break
      case 'ArrowUp':
        set(Key.U, !this.cantMove)
        break
      case 'ArrowRight':
        set(Key.R, !this.cantMove)
        break
      case 'ArrowDown':
        set(Key.D, !this.cantMove)
        break
    }
  }

  addDigging(t: LandTile) {
    if (!this.digging.includes(t)) this.digging.push(t)
  }

  /** the dig masks punch the background through the dirt (0x44c1f0 draws background via digalpha) */
  drawThroughMask(g: CanvasRenderingContext2D, mask: string, x: number, y: number) {
    const m = this.img(mask),
      c = this.maskCanvas
    c.width = m.w
    c.height = m.h
    const k = c.getContext('2d')!
    k.clearRect(0, 0, m.w, m.h)
    k.drawImage(m.el, 0, 0)
    k.globalCompositeOperation = 'source-in'
    k.drawImage(this.img('bg').el, x, y, m.w, m.h, 0, 0, m.w, m.h)
    k.globalCompositeOperation = 'source-over'
    g.drawImage(c, x, y)
  }

  /** one frame: ProcessNextFrame's averaged step, then Game::update 0x4161b0 order */
  frame(g: CanvasRenderingContext2D, elapsedMs: number) {
    const rawDt = single((elapsedMs / 33.333 + this.prevDt) * 0.5)
    this.prevDt = rawDt
    this.clock = single(this.clock + rawDt)
    // a blocking tip stops the game (the main loop skips Game::update and draws it as it stands)
    const blocked = this.blocked
    const dt = blocked ? 0 : rawDt
    this.text.begin()
    this.hudText.begin()
    this.tipText.begin()
    this.tipG.clearRect(0, 0, 640, 480)
    this.hudG.clearRect(0, 0, 640, 480)
    this.agentGrid.fill(null)
    // lights off (0x4161b0): the screen black, everything drawn only inside the darkness window around Granny
    this.darkAt = null
    const dark = this.lights === 0 && this.granny && this.images.has('skin_darkness') ? this.img('skin_darkness') : null
    if (dark && this.granny) {
      g.fillStyle = '#000'
      g.fillRect(0, 0, 640, 480)
      this.darkAt = { x: ftol(this.granny.x) - (dark.w >> 1), y: ftol(this.granny.y) - (dark.h >> 1) - 16 }
      g.save()
      g.beginPath()
      g.rect(this.darkAt.x, this.darkAt.y, dark.w, dark.h)
      g.clip()
    }
    g.drawImage(this.img('bg').el, 0, 0)
    this.drawBgAnims(g, dt)
    this.map.update(g, dt)
    const run = (late: boolean) => {
      for (const o of [...this.objects]) {
        if (o.lateUpdate !== late) continue
        if (!o.update(g, dt)) {
          this.objects = this.objects.filter(x => x !== o)
          const dyn = this.map.col.dyn,
            i = dyn.indexOf(o as never)
          if (i >= 0) dyn.splice(i, 1)
        }
      }
    }
    for (const t of [...this.digging]) if (!t.drawDig(g, dt)) this.digging = this.digging.filter(x => x !== t)
    this.runFx(this.fxBack, g, dt)
    run(false)
    run(true)
    this.runFx(this.fxMid, g, dt)
    this.runFx(this.fxFront, g, dt)
    this.drMeowT = single(this.drMeowT - dt)
    if (0 < dt && this.drMeowCanPlay() && this.drMeowT < 0) {
      this.drMeowSound = playList(this.drmeow, rand)
      this.drMeowSaid = true
    }
    this.shine(dt)
    // the clip (lights off) cuts the level's words too: they are blits on the same surface
    const dk = this.darkAt ? this.img('skin_darkness') : null
    this.text.root.style.clipPath =
      this.darkAt && dk
        ? `inset(${this.darkAt.y}px ${640 - this.darkAt.x - dk.w}px ${480 - this.darkAt.y - dk.h}px ${this.darkAt.x}px)`
        : ''
    // from here on the game draws over the level's words: onto the layer above them
    const og = this.hudG
    if (this.darkAt) {
      g.restore()
      darkFrame(og, this.darkAt.x, this.darkAt.y, dk!.w, dk!.h)
      og.drawImage(this.img('skin_darkness').el, this.darkAt.x, this.darkAt.y)
    }
    this.dimT = single(this.dimT + dt)
    this.drawDim(og)
    // slot 3 of every object (the powerup spotlight's second draw), then the 0x528 list
    for (const o of this.objects)
      (o as unknown as { drawOverSpotlight?: (g: CanvasRenderingContext2D) => void }).drawOverSpotlight?.(og)
    this.runFx(this.fxTop, og, dt)
    this.drawHud(og) // "Hud render""
    if (this.data.bonus) {
      this.bonusT = single(this.bonusT - dt)
      if (this.bonusT < 0) this.levelComplete()
      if (this.bonusT < 0) this.bonusT = 0
      // ftol(t / 30) in the hud's factory_font, centred on the screen at y 0 (0x439ae0)
      const s = String(ftol(this.bonusT / 30.0)),
        font = hudFont()
      this.hudText.draw(s, 320 - Math.trunc(this.hudText.width(s, font) / 2), 0, 1, undefined, font)
    }
    // the app loop (0x4396xx) draws the tip windows (app+0xf0f8) after Game::update and the dialogs: over the HUD; min(dt, 1)
    this.drawTips(this.tipG, rawDt > 1 ? 1 : rawDt)
    this.time = single(this.time + dt)
    this.tipWait = single(this.tipWait - rawDt)
    // the blinking "Press Any Key to Continue", centred at (320, 240), while sin(clock * 0.2) > 0
    if (this.blocked && this.tipWait < 0 && Math.sin(this.clock * 0.2) > 0) {
      const s = this.data.strings['strings/press_any_key'] ?? ''
      this.tipText.draw(s, 0x140 - Math.trunc(this.tipText.width(s) / 2), 0xf0)
    }
    this.text.end()
    this.hudText.end()
    this.tipText.end()
    // the end of Game::update (0x416c1e): a map marked +0x4bd is torn down
    if (this.done) {
      this.done = false
      this.teardown()
    }
  }

  /** 0x4732f0 */
  drawTips(g: CanvasRenderingContext2D, dt: number) {
    for (const t of [...this.tips]) {
      if (t.open) {
        t.scale = single(dt * 20.0 + t.scale)
        if (100 < t.scale) t.scale = 100
      } else {
        t.scale = single(t.scale - dt * 20.0)
        if (t.scale < 0) {
          this.tips = this.tips.filter(x => x !== t)
          continue
        }
      }
      const gr = this.granny
      if (gr && t.open && t.d.tilenext) {
        if (ftol(gr.x * 0.03125) === t.d.tilenext.x && ftol((gr.y - 16.0) * 0.03125) === t.d.tilenext.y) {
          this.openTip(t.d.tilenext.next)
          t.open = false
        }
      }
      // 0x4732f0, while it grows: the first time its scale is above 0 the voiceover plays on the tips' channel DAT_004f8060
      // (stopping the one playing there)
      if (t.open && 0 < t.scale && !t.sounded && t.d.voiceover) {
        t.sounded = true
        voiceover(t.d.voiceover)
      }
      if (0 < t.scale) {
        const im = this.img(t.d.img),
          s = t.scale / 100
        const w = im.w * s,
          h = im.h * s
        const left = t.x - t.d.off[0],
          top = t.y - t.d.off[1]
        const grp = { ox: left + (im.w - w) / 2, oy: top + (im.h - h) / 2, s }
        g.save()
        g.translate(grp.ox, grp.oy)
        g.scale(s, s)
        g.drawImage(im.el, 0, 0)
        g.restore()
        // text centred in the template's text rect, one line per font height, scaled with the window
        const [rx, ry, rw, rh] = t.d.rect,
          fh = TextLayer.H,
          n = t.d.strings.length
        let ty = ry + (Math.trunc(rh / 2) - Math.trunc((fh * n) / 2))
        for (const line of t.d.strings) {
          this.tipText.draw(line, Math.trunc(rw / 2) - Math.trunc(this.tipText.width(line) / 2) + rx, ty, 1, grp)
          ty += fh
        }
      }
      for (const a of t.d.arrows) g.drawImage(this.img(a.img).el, a.x, a.y)
      if (t.timed) {
        t.timer = single(t.timer - dt)
        if (!(t.timer > 0) && !(t.timer === 0)) t.open = false
      }
    }
  }

  /** the IngameHud bar (layout from game.txt <hud>) */
  drawHud(g: CanvasRenderingContext2D) {
    const hud = this.img('hud'),
      oy = 480 - hud.h
    g.drawImage(hud.el, 0, oy)
    const fh = TextLayer.H
    const vmid = (y: number, h: number) => y + Math.trunc((h - fh) / 2) + oy
    const centred = (s: string, x: number, y: number, w: number, h: number) =>
      this.hudText.draw(s, Math.trunc((w - this.hudText.width(s)) / 2) + x, vmid(y, h))
    // the name string is "<level index + 1> - <map name>" (built in 0x415370)
    this.hudText.draw(`${this.levelIndex + 1} - ${this.data.name}`, 110, vmid(36, 21))
    centred(String(this.hud.lives), 556, 36, 24, 20)
    centred(String(this.hud.flowers), 610, 36, 24, 20)
    centred(String(Math.trunc(this.hud.score / 10)), 479, 35, 50, 20)
  }
}

/** which Agent subclass each skin definition creates (13 SuperAgentSpawn -> SuperAgent, ...) */
const AGENT_CLASS: Record<string, new (spawn: MapObject, def: import('./agents.ts').AgentDef) => Agent> = {
  superagent: SuperAgent,
  dog: Dog,
  demonpoodle: DemonPoodle,
  skeletonpoodle: SkeletonPoodle,
  ...NEW_AGENTS,
}

/** SuperAgentSpawn (13) 0x44fa40 and friends: places an agent from the level skin's definition */
class AgentSpawn extends MapObject {
  constructor(readonly kind: string) {
    super()
    this.type = TileType.SuperAgentSpawn
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    const def = this.game.data.agents[this.kind]
    if (!def) throw new Error(`no definition for the ${this.kind} of this level`)
    const a = new (AGENT_CLASS[this.kind] ?? Agent)(this, def)
    a.game = this.game
    a.init(map)
    this.game.addObject(a)
  }
}
/** FlyingCreatureSpawn (91) 0x44ff00: a bat from the level skin's <flying_creature> */
class BatSpawn extends MapObject {
  constructor() {
    super()
    this.type = TileType.BatSpawn
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    const def = this.game.data.agents.bat
    if (!def) throw new Error('the level skin has no <flying_creature>')
    const b = new Bat(this, def.set)
    b.game = this.game
    b.init(map)
    this.game.addObject(b)
  }
}
/** respawn points (14 SuperAgentRespawn ...) */
class AgentRespawn extends MapObject {
  constructor(t: TileType) {
    super()
    this.type = t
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
