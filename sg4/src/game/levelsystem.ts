/* LEVS (StandardLevelSystem 0x4531e0): the level's rules and its count of what is done; and PART (ParticleRenderSystem
   0x472450: its chunks' particle files, 0x46fe40). */
import { Chunk, System } from '../engine/objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { PositionChunk, KeyboardChunk, CollisionChunk } from '../engine/systems.ts'
import { LandRenderChunk } from './land.ts'
import type { GameObject } from '../engine/objects.ts'
import { player } from '../profiles.ts'
import { addScore, saveScores } from '../highscores.ts'
import { MessageSystem, SpriteRenderChunk, type Receiver } from '../engine/systems.ts'
import { NewtonChunk, AIChunk } from './physics.ts'
import { play as playSound } from '../engine/sound.ts'
import { Player, loadedSet } from '../engine/anim.ts'
import { ctx, quadAtDepth, setContext } from '../engine/gfx.ts'
import { fonts } from '../engine/font.ts'
import { showText } from '../scene.ts'
import { drawFrame } from '../engine/systems.ts'
import { Emitter, loadEmitter } from '../engine/particles.ts'
import { mine, record, saveProgress, levelDone, worldCollected, world, flairReached, gameOver } from '../progress.ts'
import { Finishing, KeySlot, LevelResult, ModalResult } from './codes.ts'

const f = Math.fround

/** DAT_00531bc4: the level's lights are on (LightSwitch); LEVS's reset, finish and characters again turn them on */
export const lights = { on: true }

/* the dark (LEVS +0xf4: a 100 x 75 texture; +0x100: gfx/fx/dark.ani): with the lights off, 0x44fff0 clears it to
   nothing and draws dark.ani's frame at each granny (an eighth of her place) blending by its alpha (D3D's alpha
   too: As * As + Ad * (1 - As)); 0x454120 then lays it over the whole screen (800 x 600) by the inverse of its alpha:
   black where no light is */
const DW = 100,
  DH = 75
let darkPlayer: Player | null = null
let darkCanvas: HTMLCanvasElement | null = null
let scratch: HTMLCanvasElement | null = null
function drawDark(grannies: GameObject[]) {
  const set = loadedSet('gfx/fx/dark.ani')
  if (!set) return
  if (!darkPlayer) {
    darkPlayer = new Player()
    darkPlayer.setFile(set)
  }
  if (!darkCanvas) {
    darkCanvas = document.createElement('canvas')
    darkCanvas.width = DW
    darkCanvas.height = DH
    scratch = document.createElement('canvas')
    scratch.width = DW
    scratch.height = DH
  }
  const sc = scratch!.getContext('2d', { willReadFrequently: true })
  const dc = darkCanvas.getContext('2d')
  if (!sc || !dc || !sc.getImageData) return
  const cr = new Float32Array(DW * DH),
    cg = new Float32Array(DW * DH),
    cb = new Float32Array(DW * DH),
    ca = new Float32Array(DW * DH)
  const was = ctx()
  for (const g of grannies) {
    const p = g.chunk<PositionChunk>('POSI')!
    sc.setTransform(1, 0, 0, 1, 0, 0)
    sc.clearRect(0, 0, DW, DH)
    setContext(sc)
    drawFrame(darkPlayer, f(0.125 * p.x), f(p.y * 0.125), 0, 1, 1, 1, 0, 0xffffff)
    setContext(was)
    const px = sc.getImageData(0, 0, DW, DH)?.data
    if (!px) return
    for (let i = 0; i < DW * DH; i++) {
      const a = px[i * 4 + 3] / 255
      if (a === 0) continue
      cr[i] = (px[i * 4] / 255) * a + cr[i] * (1 - a)
      cg[i] = (px[i * 4 + 1] / 255) * a + cg[i] * (1 - a)
      cb[i] = (px[i * 4 + 2] / 255) * a + cb[i] * (1 - a)
      ca[i] = a * a + ca[i] * (1 - a)
    }
  }
  const img = dc.createImageData(DW, DH)
  if (!img) return
  for (let i = 0; i < DW * DH; i++) {
    img.data[i * 4] = Math.round(cr[i] * 255)
    img.data[i * 4 + 1] = Math.round(cg[i] * 255)
    img.data[i * 4 + 2] = Math.round(cb[i] * 255)
    img.data[i * 4 + 3] = Math.round((1 - ca[i]) * 255)
  }
  dc.putImageData(img, 0, 0)
}

export class LevelSystem extends System {
  editing = false // +0x18: the editor's test run
  grannies: GameObject[] = [] // +0x1c
  teleporters: GameObject[] = [] // +0x2c
  hidden: GameObject[] = [] // +0x3c: hidden ladders, shown when the last cat is in
  enemies: GameObject[] = [] // +0x4c
  tutorials: GameObject[] = [] // +0x5c
  cats: GameObject[] = [] // +0x6c
  exit: GameObject | null = null // +0x88
  granny: GameObject | null = null // +0x8c
  granny2: GameObject | null = null // +0x90
  catsTotal = 0 // +0x98
  catsLeft = 0 // +0x9c
  bonus = 0 // +0xa0: the level's Bonus objects (a bonus level)
  bonusLeft = 0 // +0xa4
  collectibles = 0 // +0xa8
  collectiblesTotal = 0 // +0xac: +0xa8 at the first update
  inited = false // +0xb0
  bonusTime = -1 // +0xb4
  clockOn = false // +0xb8: a granny has moved along the ground (0x44ff50): a bonus level's time runs
  lostTime = -1 // +0xbc
  /** +0xc0..+0xf0: the tutorials the level's events show (0x453f80), 0 for none */
  showOnBmod = 0 // +0xc0 (BMOD)
  showOnBmoe = 0 // +0xc4 (BMOE)
  showOnCatFollow = 0 // +0xcc (CCAT)
  showOnAccc = 0 // +0xd0 (ACCC)
  showOnCatIn = 0 // +0xd4 (RCAT)
  showOnAllCats = 0 // +0xd8 (ACAT)
  showOnCollectible = 0 // +0xdc (CCOL)
  showOnAll = 0 // +0xe0 (ACOL)
  showOnPwat = 0 // +0xe4 (PWAT)
  showOnWvin = 0 // +0xe8 (WVIN)
  showOnSwitch = 0 // +0xec (WSWC)
  showOnBonus = 0 // +0xf0 (BALL)
  current = 0 // +0x94: the granny played, of the grannies
  f185 = true // +0x185 (URSP / BRSP)
  f186 = true // +0x186 (EBUR clears it)
  finishing = Finishing.No // +0x180
  started = false // +0x184: the level just loaded (the first frame drawn is its thumbnail, 0x416be0: not here)
  multi = false // +0x187: two players
  name1 = '' // +0x188: the first player's granny (her template)
  name2 = '' // +0x1a4: the second's
  points = 0 // +0x1c0
  points2 = 0 // +0x1c4
  bonusPoints = 0 // +0x1c8
  got = 0 // +0x1cc: collectibles taken
  got2 = 0 // +0x1d0
  rescued = 0 // +0x1d4
  rescued2 = 0 // +0x1d8
  dispatched = 0 // +0x1dc
  dispatched2 = 0 // +0x1e0
  livesUsed = 0 // +0x1e4
  livesUsed2 = 0 // +0x1e8
  constructor() {
    super('LEVS')
  }
  private level() {
    return this.man as unknown as { result: LevelResult; number: number; message(c: string): Promise<void> }
  }
  /** 0x451270 (vtable +0x2c; 0x44bc80 calls it when the level is cleared) */
  reset() {
    lights.on = true
    this.grannies = []
    this.teleporters = []
    this.tutorials = []
    this.bonusTime = -1
    this.lostTime = -1
    this.exit = null
    this.granny = null
    this.catsTotal = this.catsLeft = this.bonus = this.bonusLeft = this.collectibles = 0
    this.inited = false
    this.points = this.points2 = this.bonusPoints = this.got = this.got2 = 0
    this.rescued = this.rescued2 = this.dispatched = this.dispatched2 = this.livesUsed = this.livesUsed2 = 0
    this.clockOn = false
    this.granny2 = null
    this.showOnBmod = this.showOnBmoe = this.showOnCatFollow = this.showOnAccc = this.showOnCatIn = 0
    this.showOnAllCats = this.showOnCollectible = this.showOnAll = this.showOnPwat = this.showOnWvin = 0
    this.showOnSwitch = this.showOnBonus = 0
    this.current = 0
    this.f185 = this.f186 = true
    // (+0x3c, +0x4c and +0x6c are not cleared here: their objects' removal takes them out)
  }
  /** 0x450130: the grannies' keys again (after the keys menu): the one played the single player's, with two
      players the first the first player's and the second the second's */
  keysAgain() {
    if (!this.multi) {
      if (this.granny) grannyKeys(this.granny, false)
    } else {
      if (this.grannies[0]) grannyKeys(this.grannies[0], true)
      if (this.grannies[1]) grannyKeys2(this.grannies[1])
    }
  }
  /** 0x44bc30: the level's first Tutorial is a true tutorial */
  tutorial() {
    const t = this.tutorials[0] as (GameObject & { trueTutorial?: boolean }) | undefined
    return !!t?.trueTutorial
  }
  /** 0x450250: the tutorial `n` shown and the others hidden (-1: all hidden) */
  showTutorial(n: number) {
    this.tutorials.forEach((t, i) => {
      const tu = t as GameObject & { show(): void; hide(): void }
      if (i === n) tu.show()
      else tu.hide()
    })
  }
  /** 0x4503c0: a cat starts following: the tutorial its CCAT asked for */
  catFollows() {
    if (this.showOnCatFollow !== 0) {
      this.showTutorial(this.showOnCatFollow)
      this.showOnCatFollow = 0
    }
  }
  /** 0x4502d0: a hole dug through: BMOD's tutorial (Granny free again, and digging); BMOE's 0x450310 (an enemy
      held), PWAT's 0x4503e0 (the watercan taken) and WVIN's 0x450400 (a vine watered) are in their places */
  dugThrough() {
    if (this.showOnBmod === 0) return
    const g = this.granny as (GameObject & { frozen: boolean; noDig: boolean }) | null
    if (g) {
      g.frozen = false
      g.noDig = false
    }
    this.showTutorial(this.showOnBmod)
    this.showOnBmod = 0
  }
  /** 0x453f80: the level's events (the level passes on those it does not take): the player's switch key (keys[KeySlot.Switch])
      the next granny; the tutorials' events note the step to show when it happens; BDIG/UDIG stop and let Granny
      dig, BRSP/URSP and EBUR flags */
  message(code: string, param: unknown) {
    const n = typeof param === 'number' ? param : 0
    const g = this.granny as (GameObject & { noDig: boolean; frozen: boolean }) | null
    if (player && code === String(player.keys[KeySlot.Switch]) && param === 'PRES') {
      if (!this.multi) this.switchGranny()
      return
    }
    switch (code) {
      case 'BMOD':
        if (g) {
          g.noDig = false
          g.frozen = true
        }
        this.showOnBmod = n
        return
      case 'BMOE':
        if (g) g.frozen = true
        this.showOnBmoe = n
        return
      case 'EBUR':
        this.f186 = false
        return
      case 'CCAT':
        this.showOnCatFollow = n
        return
      case 'RCAT':
        this.showOnCatIn = n
        return
      case 'ACAT':
        this.showOnAllCats = n
        return
      case 'ACCC':
        this.showOnAccc = n
        return
      case 'CCOL':
        this.showOnCollectible = n
        return
      case 'ACOL':
        this.showOnAll = n
        return
      case 'BDIG':
        if (g) g.noDig = true
        return
      case 'UDIG':
        if (g) g.noDig = false
        return
      case 'BRSP':
        this.f185 = false
        return
      case 'URSP':
        this.f185 = true
        return
      case 'PWAT':
        this.showOnPwat = n
        return
      case 'WVIN':
        this.showOnWvin = n
        return
      case 'WSWC':
        this.showOnSwitch = n
        if (g) g.frozen = true
        return
      case 'BALL':
        this.showOnBonus = n
        return
    }
  }
  /** 0x450310: an enemy held (HOLD): BMOE's tutorial */
  holdCaught() {
    this.f185 = true
    if (this.showOnBmoe !== 0) {
      const g = this.granny as (GameObject & { frozen: boolean; noDig: boolean }) | null
      if (g) {
        g.frozen = false
        g.noDig = false
      }
      this.showTutorial(this.showOnBmoe)
      this.showOnBmoe = 0
      this.f185 = true
      this.f186 = false
    }
  }
  /** 0x450370: an enemy knocked out, by the second player's granny or the first's */
  enemyDispatched(by: GameObject | null) {
    if (this.multi && by !== this.grannies[0]) this.dispatched2++
    else this.dispatched++
  }
  /** 0x4511f0: every enemy, its attacker `by`, sent `code` */
  kickAll(code: string, by: GameObject) {
    for (const e of [...this.enemies]) {
      ;(e as GameObject & { attacker: GameObject | null }).attacker = by
      e.message(code, 0)
    }
  }
  /** 0x453f40: the next granny (of a single player's several) */
  switchGranny() {
    if (this.grannies.length) this.selectGranny((this.current + 1) % this.grannies.length)
  }
  /** 0x453be0: granny `i` the one played: her keys, her arrow, an FxPulseScale on her, the switch sounds; WSWC's
      tutorial */
  selectGranny(i: number) {
    if (this.current === i) return
    this.granny2 = this.granny
    const was = this.granny?.chunk<KeyboardChunk>('KEYB')
    if (was) was.enabled = false
    this.current = i
    const g = this.grannies[i]
    this.granny = g
    const k = g.chunk<KeyboardChunk>('KEYB')
    if (k) k.enabled = true
    grannyKeys(g, this.multi)
    const s = g.chunk<SpriteRenderChunk>('SPRT', 'GARR')
    if (s) {
      s.anim.setBack('hidden')
      s.anim.play('small_jump_game', true, false)
    }
    const fx = this.man.create('FxPulseScale') as GameObject & { target: GameObject | null }
    this.man.add(fx)
    fx.target = g
    this.man.resolve(fx)
    playSound('switch_grandma')
    playSound(g.name + '_switch_grandma')
    if (this.showOnSwitch !== 0) {
      this.showTutorial(this.showOnSwitch)
      this.showOnSwitch = 0
    }
    ;(g as GameObject & { frozen: boolean }).frozen = false
  }
  /** 0x4517e0: a collectible taken (by player 2's granny: theirs); all of them bring menus/collectibles_bonus.txt and
      500 points (once a level: its record's bonus taken), a new flair menus/flairs_bonus.txt and 1000 */
  collectibleGained(g: GameObject) {
    if (this.multi && g !== this.grannies[0] && g === this.grannies[1]) this.got2++
    else this.got++
    if (this.showOnCollectible !== 0) {
      this.showTutorial(this.showOnCollectible)
      this.showOnCollectible = 0
    }
    const got = this.got,
      got2 = this.got2
    this.man.waits.push(() => this.gainedMenus(got, got2))
  }
  private async gainedMenus(got: number, got2: number) {
    const { showModal } = await import('../menu.ts')
    if (got2 + got === this.collectiblesTotal) {
      if (this.showOnAll !== 0) {
        this.showTutorial(this.showOnAll)
        this.showOnAll = 0
      }
      if (!record(this.level().number).bonusTaken) {
        await showModal('menus/collectibles_bonus.txt', '', true)
        this.bonusPoints += 500
      }
    }
    if (!this.multi) {
      const more = Math.max(0, got - record(this.level().number).collectibles)
      if (flairReached(worldCollected(world) + more)) {
        await showModal('menus/flairs_bonus.txt', '', true)
        this.bonusPoints += 1000
      }
    }
  }
  /** 0x452b20 */
  override async update(dt: number) {
    if (!this.inited) {
      this.catsLeft = this.catsTotal
      this.inited = true
      this.bonusLeft = this.bonus
      if (this.bonus !== 0 && this.bonusTime < 0) this.bonusTime = 90
      this.collectiblesTotal = this.collectibles
    }
    if (0 < this.bonusTime && this.clockOn) {
      this.bonusTime = f(this.bonusTime - dt)
      if (this.bonusTime <= 0) await this.finish()
    }
    // one cat left lost (following no one, standing): its "lost_cat" call, every 10 seconds
    let lost = 0,
      cat: GameObject | null = null
    for (const c of this.cats) {
      const ai = c.chunk<AIChunk & { target: unknown }>('AISY')
      const n = c.chunk<NewtonChunk>('NEWT')!
      if (ai && ai.target === null && Math.abs(n.vx) < f(0.1)) {
        cat = c
        lost++
      }
    }
    if (lost === 1) {
      this.lostTime = f(this.lostTime - dt)
      if (this.lostTime < 0) {
        playSound('lost_cat')
        const s = cat!.chunk<SpriteRenderChunk>('SPRT', 'LAST')!
        s.anim.setBack('empty')
        s.anim.play('lost_cat', false, true)
        this.lostTime = 10
      }
    } else this.lostTime = -1
    if (this.finishing === Finishing.Drawn) {
      this.finishing = Finishing.No
      await this.finish()
    }
  }
  /** 0x44fff0 */
  override preDraw() {
    if (!lights.on) drawDark(this.grannies)
  }
  /** 0x454120 (in part): the dark over everything; the frame drawn with the level done asked: done at the next
      update */
  override drawsAfter() {
    return !lights.on && !!darkCanvas
  }
  override postDraw() {
    if (!lights.on && darkCanvas) {
      const g = ctx()
      g.save()
      g.setTransform(1, 0, 0, 1, 0, 0)
      // its quad at the depth 19 (0x454120 passes 19 as the quad's z): what is nearer than 19 is not darkened
      const dark = darkCanvas
      quadAtDepth(19, 0, 0, 800, 600, () => g.drawImage(dark, 0, 0, DW, DH, 0, 0, 800, 600))
      g.restore()
    }
    // a bonus level's clock: its whole seconds left at (400, 20)
    if (0 < this.bonusTime)
      showText({ font: fonts.main, s: String(Math.trunc(this.bonusTime)), x: 400, y: 20, scale: 1, rgb: 0xffffff, alpha: 1 })
    if (this.finishing === Finishing.Asked) this.finishing = Finishing.Drawn
  }
  /** 0x453560: a granny lost: in the editor's test, back to it; in a bonus level, the level done; with no lives
      left, menus/game_over.txt (its answers: 3 the menu, 2 again, 4 the high scores: the level's results 2, 9, 10;
      the game's points lost, 0x41b420); else (not in a true tutorial) a life less and the characters again (RLOD; a
      tutorial's HRLO: the whole level), and menus/granny_died.txt (3: back to the menu) */
  async grannyDied(g: GameObject) {
    const L = this.level()
    if (this.editing) {
      L.result = LevelResult.MainMenu
      return
    }
    if (this.bonus !== 0) {
      await this.finish()
      return
    }
    const { showModal } = await import('../menu.ts')
    const p = mine()
    const n = p.lives
    if (n === 0) {
      // the score to the high scores
      if (player) addScore(player.name, p.score)
      saveScores()
      const r = await showModal('menus/game_over.txt', '', true)
      if (r === ModalResult.No) L.result = LevelResult.MainMenu
      else if (r === ModalResult.Yes) L.result = LevelResult.MapAgain
      else if (r === ModalResult.HighScores) L.result = LevelResult.HighScores
      gameOver()
      saveProgress()
      return
    }
    const msgs = this.man.system<MessageSystem>('MSGS')!
    const to = this.man as unknown as Receiver
    if (!this.tutorial()) {
      p.lives = n - 1
      msgs.post(to, 'RLOD', 0)
    } else msgs.post(to, 'HRLO', 0)
    if (!this.multi) {
      if (!this.tutorial()) this.livesUsed++
    } else if (g !== this.grannies[0]) this.livesUsed2++
    else this.livesUsed++
    saveProgress()
    const r = await showModal('menus/granny_died.txt', '', true)
    if (r === ModalResult.No) L.result = LevelResult.MainMenu
  }
  /** 0x451dc0: a granny in the exit: the others warp out; the tutorials hidden */
  grannyIn(g: GameObject) {
    for (const o of this.grannies)
      if (o !== g) {
        ;(o as GameObject & { play(n: string, a: boolean, b: boolean): boolean }).play('warp_out', true, false)
        ;(o as GameObject & { exiting: boolean }).exiting = true
      }
    this.showTutorial(-1)
  }
  /** 0x452e20: a bonus level's Bonus taken: 10 points; the last (with no cat left) ends the level */
  async bonusGained() {
    this.bonusLeft--
    this.points += 10
    if (this.bonusLeft === 0 && this.catsLeft === 0) await this.finish()
    if (this.bonusLeft === this.bonus - 0x1c && this.showOnBonus !== 0) {
      this.showTutorial(this.showOnBonus)
      this.showOnBonus = 0
    }
  }
  /** 0x451ab0: the level done: the top manager cleared; the level's record (0x421750) and the save; then
      menus/single_summary.txt (a bonus level's menus/congratulations.txt); the level's result Done, or WorldOpened for the
      world it unlocked (+ its number - 1: its cutscene) */
  async finish() {
    lights.on = true
    const L = this.level()
    const { clearTop } = await import('./level.ts')
    clearTop()
    // 0x41a400: two players' points into the game's
    if (this.multi) {
      const p = mine()
      p.score += this.points
      p.c8 += this.points2
      p.c += this.bonusPoints
    }
    const all = this.got2 + this.got === this.collectiblesTotal && !record(L.number).bonusTaken
    let w = 0
    if (!this.editing) {
      if (!this.multi) {
        w = levelDone(L.number, this.points, this.got, this.bonusPoints, all)
        saveProgress()
      }
      const { showModal } = await import('../menu.ts')
      if (this.bonus === 0) await showModal(this.multi ? 'menus/multi_summary.txt' : 'menus/single_summary.txt', '', true)
      else await showModal('menus/congratulations.txt', '', true)
    }
    L.result = w < 1 ? LevelResult.Done : LevelResult.WorldOpened + (w - 1)
  }
  /** 0x4543e0 (in part): the level's objects counted as they come */
  override objectAdded(o: GameObject) {
    if (o.creator === 'GrandmaExit') this.exit = o
    else if (o.creator === 'Cat') {
      this.catsTotal++
      this.cats.push(o)
    } else if (o.creator === 'Bonus') this.bonus++
    else if (o.creator === 'TeleporterTarget') this.teleporters.push(o)
    else if (o.creator === 'HiddenLadder') {
      this.hidden.push(o)
      o.chunk<LandRenderChunk>('LRND')?.hide()
    } else if (['Enemy', 'Punk', 'RegularMouse', 'Diver', 'Mummy', 'Magician', 'Dog'].includes(o.creator)) this.enemies.push(o)
    else if (o.creator === 'Collectible') this.collectibles++
    else if (o.creator === 'Tutorial') {
      this.tutorials.push(o)
      if (this.tutorials.length === 1) this.showTutorial(0)
    } else if (o.creator === 'Grandma') {
      // the first granny is played (her arrow jumping); a single player's others wait, their keys off, their arrow
      // a light under them
      this.grannies.push(o)
      const s = o.chunk<SpriteRenderChunk>('SPRT', 'GARR')
      // with two players, each granny looks like the one her player chose (her template's sprite, and its name)
      const as = (name: string) => {
        this.man.applyOnly(o, name, 'SPRT', '')
        o.name = name
      }
      if (this.grannies.length !== 1) {
        if (this.multi) {
          if (s) {
            s.anim.play('small_jump_game', true, false)
            s.alpha = 1
          }
          as(this.name2)
        } else {
          const k = o.chunk<KeyboardChunk>('KEYB')
          if (k) k.enabled = false
          if (s) {
            s.anim.setBack('hidden')
            s.anim.play('underlight', true, false)
          }
        }
      } else {
        this.granny = o
        if (s) {
          s.anim.play('small_jump_game', true, false)
          s.alpha = 1
        }
        if (this.multi) as(this.name1)
      }
      const two = this.grannies.length === 2 && this.multi
      if (this.granny) grannyKeys(this.granny, two)
      if (two) grannyKeys2(o)
    }
  }
  /** 0x450720 (in part): and taken out as they go */
  override objectRemoved(o: GameObject) {
    const out = (l: GameObject[]) => {
      const i = l.indexOf(o)
      if (i >= 0) l.splice(i, 1)
    }
    if (o.creator === 'Grandma') {
      out(this.grannies)
      if (this.granny === o) this.granny = null
      if (this.granny2 === o) this.granny2 = null
      if (!this.granny && this.grannies.length) {
        this.granny = this.grannies[0]
        this.current = 0
        if (!this.multi) {
          const k = this.granny.chunk<KeyboardChunk>('KEYB')
          if (k) k.enabled = true
        }
      }
    } else if (o.creator === 'Cat') out(this.cats)
    else if (o.creator === 'GrandmaExit') {
      if (this.exit === o) this.exit = null
    } else if (o.creator === 'TeleporterTarget') out(this.teleporters)
    else if (o.creator === 'HiddenLadder') out(this.hidden)
    else if (['Enemy', 'Punk', 'RegularMouse', 'Diver', 'Mummy', 'Magician', 'Dog'].includes(o.creator)) out(this.enemies)
    else if (o.creator === 'Collectible') this.collectibles--
    else if (o.creator === 'Tutorial') out(this.tutorials)
  }
  /** 0x451ec0 (vtable +0x30): after RLOD, the cats as at the start: following no one, falling, shown */
  charactersAgain() {
    lights.on = true
    for (const c of this.cats) {
      ;(c as GameObject & { respawn: boolean }).respawn = true
      const ai = c.chunk<AIChunk & { target: unknown; carrier: unknown; timer: number; active: boolean }>('AISY')!
      ai.timer = -1
      ai.active = true
      ai.carrier = null
      ai.target = null
      c.chunk<NewtonChunk>('NEWT')!.useGravity = true
      c.chunk<SpriteRenderChunk>('SPRT')!.visible = true
      const s = c.chunk<SpriteRenderChunk>('SPRT', 'LAST')!
      s.anim.setBack('empty')
      s.anim.play('empty', true, true)
    }
    this.granny2 = null
    this.lostTime = -1
  }
  make(): Chunk {
    throw new Error('LEVS has no chunks')
  }
}

/** ParticleChunk (ctor 0x473450, init 0x46fe40: its (file ...); update 0x46f6e0, draw 0x46f770): an emitter at
    its place (offset by +0x6c0, +0x6c4) giving off particles while `emit` (counting down) is not below 0 */
export class ParticleChunk extends Chunk {
  pos!: PositionChunk // +0x20
  visible = true // +0x40
  emit = -1 // +0x48: the time it still gives off particles
  em = new Emitter() // +0x4c
  flip = false // +0x6bc (the emitter's)
  offX = 0 // +0x6c0
  offY = 0 // +0x6c4
  override init(l: SList) {
    for (let i = 1; i < l.length; i++) {
      const e = l[i]
      if (Array.isArray(e) && e[0] === 'file') loadEmitter(this.em, new Cur(e).str())
    }
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
  update(dt: number) {
    this.emit = f(this.emit - dt)
    this.em.active = 0 <= this.emit
    this.em.x = f(this.pos.x + this.offX)
    this.em.flag = true
    this.em.y = f(this.pos.y + this.offY)
    this.em.flip = this.flip
    this.em.update(dt)
  }
}
/** ParticleRenderSystem (0x472450): its chunks update (0x4703f0), and are drawn after everything else (0x470810) */
export class ParticleRenderSystem extends System {
  constructor() {
    super('PART', ['POSI'])
  }
  make() {
    return new ParticleChunk()
  }
  override update(dt: number) {
    for (const c of this.chunks as ParticleChunk[]) c.update(dt)
  }
  override drawsAfter() {
    return (this.chunks as ParticleChunk[]).some(c => c.visible && c.em.parts.some(p => p.alive))
  }
  override postDraw() {
    for (const c of this.chunks as ParticleChunk[]) if (c.visible) c.em.draw()
  }
}

/** 0x4505f0: a cat in at a cat door (its `n`th): its points; the last one opens the exit and shows the hidden
    ladders (0x43cae0) */
export function catIn(levs: LevelSystem, g: GameObject | null, n: number) {
  levs.catsLeft--
  if (levs.catsLeft === 0) {
    if (levs.exit) (levs.exit as GameObject & { setOpen(b: boolean): void }).setOpen(true)
    for (const h of levs.hidden) {
      h.chunk<LandRenderChunk>('LRND')?.show()
      const c = h.chunk<CollisionChunk>('COLI')
      if (c) c.othersCollide = true
    }
    if (levs.showOnAllCats !== 0) {
      levs.showTutorial(levs.showOnAllCats)
      levs.showOnAllCats = 0
    }
  }
  let second = false
  if (levs.multi && g !== levs.grannies[0]) {
    if (g === levs.grannies[1]) {
      second = true
      levs.rescued2++
    }
  } else levs.rescued++
  if (second) levs.points2 += n * 10
  else levs.points += n * 10
  if (levs.showOnCatIn !== 0) {
    levs.showTutorial(levs.showOnCatIn)
    levs.showOnCatIn = 0
  }
}

/** 0x430810: the second player's keys */
export function grannyKeys2(o: GameObject) {
  const k = o.chunk<KeyboardChunk>('KEYB')
  if (!k || !player) return
  k.map.clear()
  const keys = player.keys
  k.map.set(String(keys[KeySlot.P2Left]), 'LEFT')
  k.map.set(String(keys[KeySlot.P2Right]), 'RGHT')
  k.map.set(String(keys[KeySlot.P2Up]), '  UP')
  k.map.set(String(keys[KeySlot.P2Down]), 'DOWN')
  k.map.set(String(keys[KeySlot.P2Use]), 'ACTV')
}
/** 0x4306b0: a granny's keys (her keyboard chunk's map), the profile's single-player ones or (`second`: 1) the first
    of two players' */
export function grannyKeys(o: GameObject, second: boolean) {
  const k = o.chunk<KeyboardChunk>('KEYB')
  if (!k || !player) return
  k.map.clear()
  const keys = player.keys
  const b = second ? KeySlot.P1Left : KeySlot.Left
  k.map.set(String(keys[b]), 'LEFT')
  k.map.set(String(keys[b + 1]), 'RGHT')
  k.map.set(String(keys[b + 2]), '  UP')
  k.map.set(String(keys[b + 3]), 'DOWN')
  k.map.set(String(keys[b + 4]), 'ACTV')
}
