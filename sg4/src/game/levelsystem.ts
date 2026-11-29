/* LEVS (StandardLevelSystem 0x4531e0): the level's rules and its count of what is done; and PART (ParticleRenderSystem
   0x472450: its chunks' particle files, 0x46fe40). */
import { Chunk, System } from '../engine/objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { PositionChunk, KeyboardChunk, CollisionChunk } from '../engine/systems.ts'
import { LandRenderChunk } from './land.ts'
import type { GameObject } from '../engine/objects.ts'
import { player } from '../profiles.ts'

export class LevelSystem extends System {
  editing = false // +0x18: the editor's test run
  bonus = false // +0xa0: a bonus level
  bonusTime = -1 // +0xb4
  started = false // +0x184
  multi = false // +0x187: two players
  grannies: GameObject[] = [] // +0x1c
  granny: GameObject | null = null // +0x8c
  exit: GameObject | null = null // +0x88
  cats: GameObject[] = [] // +0x6c (+0x98 their count)
  collectibles = 0 // +0xa8
  hidden: GameObject[] = [] // +0x3c: hidden ladders, shown when the last cat is in
  catsLeft = 0 // +0x9c
  rescued = 0 // +0x1d4
  points = 0 // +0x1c0
  finished = false
  got = 0 // +0x1cc: collectibles taken
  bonusPoints = 0 // +0x1c8
  bonusPending = false
  lives = 5
  /** vtable +0x2c (0x44bc80 calls it when the level is cleared): the level's counts start again */
  reset() {
    this.grannies = []
    this.granny = null
    this.exit = null
    this.cats = []
    this.collectibles = 0
    this.hidden = []
    this.catsLeft = 0
    this.rescued = 0
    this.got = 0
    this.finished = false
    this.started = false
    this.bonusPending = false
  }
  /** 0x4517e0: a collectible taken; the level's last one brings menus/collectibles_bonus.txt and 500 points */
  collectibleGained(_g: GameObject) {
    this.got++
    if (this.got === this.collectibles) this.bonusPending = true
  }
  override async update() {
    if (this.bonusPending) {
      this.bonusPending = false
      const { showModal } = await import('../menu.ts')
      await showModal('menus/collectibles_bonus.txt', '', true)
      this.bonusPoints += 500
    }
  }
  constructor() {
    super('LEVS')
  }
  /** 0x453560: a granny lost: in the editor's test, back to it; with no lives left, menus/game_over.txt (its answers:
      3 the menu, 2 again, 4 the high scores: the level's results 2, 9, 10); else a life less and the level again
      (RLOD) */
  async grannyDied(_g: GameObject) {
    const L = this.man as unknown as { result: number; message(c: string): Promise<void> }
    if (this.editing) {
      L.result = 2
      return
    }
    if (this.bonus) {
      this.finish()
      return
    }
    if (this.lives === 0) {
      const { showModal } = await import('../menu.ts')
      const r = await showModal('menus/game_over.txt', '', true)
      L.result = r === 3 ? 2 : r === 2 ? 9 : r === 4 ? 10 : L.result
      return
    }
    this.lives--
    this.man
      .system<import('../engine/systems.ts').MessageSystem>('MSGS')!
      .post(this.man as unknown as import('../engine/systems.ts').Receiver, 'RLOD', 0)
  }
  /** 0x451dc0: a granny in the exit (TODO: her points) */
  grannyIn(_g: GameObject) {}
  /** 0x451ab0: the level done (TODO: menus/single_summary.txt first): the level's result 1 */
  finish() {
    if (this.finished) return
    this.finished = true
    ;(this.man as unknown as { result: number }).result = 1
  }
  /** 0x4543e0 (in part): the level's objects counted as they come */
  override objectAdded(o: GameObject) {
    if (o.cls === 'GrandmaExit') this.exit = o
    else if (o.cls === 'Cat') {
      this.cats.push(o)
      this.catsLeft++
    } else if (o.cls === 'HiddenLadder') {
      this.hidden.push(o)
      o.chunk<LandRenderChunk>('LRND')?.hide()
    } else if (o.cls === 'Collectible') this.collectibles++
    else if (o.cls === 'Grandma') {
      this.grannies.push(o)
      if (this.grannies.length === 1) this.granny = o
      grannyKeys(o, this.grannies.length === 2 && this.multi)
    }
  }
  make(): Chunk {
    throw new Error('LEVS has no chunks')
  }
}

export class ParticleChunk extends Chunk {
  pos!: PositionChunk
  file = ''
  override init(l: SList) {
    for (let i = 1; i < l.length; i++) {
      const e = l[i]
      if (Array.isArray(e) && e[0] === 'file') this.file = new Cur(e).str()
    }
  }
  override depend(c: Chunk) {
    if (c instanceof PositionChunk) this.pos = c
  }
}
export class ParticleRenderSystem extends System {
  constructor() {
    super('PART', ['POSI'])
  }
  make() {
    return new ParticleChunk()
  }
}

/** 0x4505f0: a cat in at a cat door (its `n`th): its points; the last one opens the exit and shows the hidden
    ladders (0x43cae0) */
export function catIn(levs: LevelSystem, _g: GameObject | null, n: number) {
  levs.catsLeft--
  if (levs.catsLeft === 0) {
    if (levs.exit) (levs.exit as GameObject & { open: boolean }).open = true
    for (const h of levs.hidden) {
      h.chunk<LandRenderChunk>('LRND')?.show()
      const c = h.chunk<CollisionChunk>('COLI')
      if (c) c.othersCollide = true
    }
  }
  levs.rescued++
  levs.points += n * 10
}

/** 0x4306b0: a granny's keys (her keyboard chunk's map), the profile's single-player ones or the second player's */
export function grannyKeys(o: GameObject, second: boolean) {
  const k = o.chunk<KeyboardChunk>('KEYB')
  if (!k || !player) return
  k.map.clear()
  const keys = player.keys
  const b = second ? 6 : 0
  k.map.set(String(keys[b]), 'LEFT')
  k.map.set(String(keys[b + 1]), 'RGHT')
  k.map.set(String(keys[b + 2]), '  UP')
  k.map.set(String(keys[b + 3]), 'DOWN')
  k.map.set(String(keys[b + 4]), 'ACTV')
}
