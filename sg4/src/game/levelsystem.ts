/* LEVS (StandardLevelSystem 0x4531e0): the level's rules and its count of what is done; and PART (ParticleRenderSystem
   0x472450: its chunks' particle files, 0x46fe40). */
import { Chunk, System } from '../engine/objects.ts'
import { Cur, type SList } from '../sexp.ts'
import { PositionChunk } from '../engine/systems.ts'

export class LevelSystem extends System {
  editing = false // +0x18: the editor's test run
  bonus = false // +0xa0: a bonus level
  bonusTime = -1 // +0xb4
  started = false // +0x184
  constructor() {
    super('LEVS')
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
