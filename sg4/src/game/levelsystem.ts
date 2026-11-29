/* LEVS (StandardLevelSystem 0x4531e0): the level's rules and its count of what is done; and PART (ParticleRenderSystem
   0x472450: its chunks' particle files, 0x46fe40). */
import { Chunk, System } from '../engine/objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { PositionChunk, KeyboardChunk } from '../engine/systems.ts'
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
  constructor() {
    super('LEVS')
  }
  /** 0x4543e0 (in part): the level's objects counted as they come */
  override objectAdded(o: GameObject) {
    if (o.cls === 'GrandmaExit') this.exit = o
    else if (o.cls === 'Cat') this.cats.push(o)
    else if (o.cls === 'Collectible') this.collectibles++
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
