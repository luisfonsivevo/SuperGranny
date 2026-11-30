/* The adventures and the players' progress in them.
   - An adventure (0x423ac0; 0x6c bytes each, DAT_005304ec): its folder's desc.adv. The game's own is the first
     (0x426130: name "", folder "levels", data "data/"); "More Adventures" ones come from the saved-games folder's
     adventures/ (not here: the game ships none). desc.adv's (Name n) is the adventure's name (+4: its saves' folder,
     "levels" without one); each (Level (number n) (unlockedBy m)... (file f) (unlocksWorld w)) is a level of it (its map
     +0x60, by number): unlockedBy m puts n in level m's list of levels it unlocks (+4), unlocksWorld w is kept as w - 1
     (+0x20, -1 without it), and the level is in the world the levels before it last unlocked (+0x5c: 0 at first). Its
     file's (Meta (Collectibles c) (Name s)) are its count of collectibles (+0x60) and name (+0x40).
   - A player's progress (0x44 bytes a profile slot, DAT_005304f8; 0x41a3e0 the chosen player's): their id (+0), score
     (+4: each level's best points and its bonus points), +0xc, their collectibles (+0x10: each level's best), lives
     (+0x14), their levels (+0x18, by number; 0x41dd70 makes a missing one, all zero), the worlds open (+0x24..+0x29),
     the flairs won (+0x2a, four a world: 25, 50, 75 and 100% of its collectibles), +0x42.
     A level's record: open (+0), done (+1), best points (+4), bonus points (+8, added up), most collectibles (+0xc),
     the bonus for all of them taken (+0x10), +0x14 (one more when the level brings a flair).
   - Read (0x420730) from saves/<adventure>/<slot>.sav (here the browser's storage, as text: the game's is bzip2'd),
     its id the player's; else none: score 0, 5 lives, world 1 open. Written by 0x424510: "1", the id, the lives, +0x42,
     the count of levels, then a line a level (number, open, done, points, bonus, bonus taken, +0x14, collectibles),
     the six worlds, and the flairs four a line. */
import { parse, lists, Cur, atof } from './sexp.ts'
import { has } from './archive.ts'
import { player } from './profiles.ts'

export type AdvLevel = {
  number: number
  unlocks: number[] // +4
  unlockedBy: number[] // +0x10
  unlocksWorld: number // +0x20
  file: string // +0x24
  name: string // +0x40
  world: number // +0x5c
  collectibles: number // +0x60
}
export type Adventure = {
  name: string // +4
  folder: string // +0x20
  data: string // +0x3c
  levels: Map<number, AdvLevel> // +0x60
}
export type LevelRecord = {
  open: boolean
  done: boolean
  points: number
  bonus: number
  collectibles: number
  bonusTaken: boolean
  flairs: number
}
export type Progress = {
  id: number
  score: number // +4
  c8: number // +8 (two players' score)
  c: number // +0xc
  collectibles: number // +0x10
  lives: number // +0x14
  levels: Map<number, LevelRecord> // +0x18
  worlds: boolean[] // +0x24
  flairs: boolean[] // +0x2a
  b42: number // +0x42
}

const atol = (s: string) => Math.trunc(atof(s))
const int = (c: Cur) => atol(c.str())

const emptyLevel = (number: number): AdvLevel => ({
  number,
  unlocks: [],
  unlockedBy: [],
  unlocksWorld: -1,
  file: '',
  name: '',
  world: 0,
  collectibles: 0,
})
/** 0x421270: the adventure's level `n`, made when it is missing */
export function advLevel(a: Adventure, n: number) {
  let l = a.levels.get(n)
  if (!l) a.levels.set(n, (l = emptyLevel(n)))
  return l
}

/** 0x423ac0 */
export function readAdventure(name: string, folder: string, data: string): Adventure {
  const a: Adventure = { name: folder, folder: name + folder, data, levels: new Map() }
  const desc = a.folder + '/desc.adv'
  if (!has(desc)) return a
  let world = 0
  for (const [e] of lists(parse(desc))) {
    if (e[0] === 'Name') a.name = new Cur(e).str()
    else if (e[0] !== 'Level') continue
    const l = emptyLevel(-1)
    l.world = world
    let number = 0
    for (const [f] of lists(e)) {
      const c = new Cur(f)
      if (f[0] === 'number') number = int(c)
      else if (f[0] === 'unlockedBy')
        for (let i = 1; i < f.length; i++) {
          if (typeof f[i] !== 'string') continue
          const by = atol(f[i] as string)
          l.unlockedBy.push(by)
          advLevel(a, by).unlocks.push(number)
        }
      else if (f[0] === 'file') {
        l.file = c.str()
        const lf = a.folder + '/' + l.file
        if (has(lf))
          for (const [m] of lists(parse(lf))) {
            if (m[0] !== 'Meta') continue
            for (const [k] of lists(m)) {
              if (k[0] === 'Collectibles') l.collectibles = int(new Cur(k))
              else if (k[0] === 'Name') l.name = new Cur(k).str()
            }
          }
      } else if (f[0] === 'unlocksWorld') world = l.unlocksWorld = int(c) - 1
    }
    l.number = number
    // operator[] and a copy of the whole level: a list of levels it unlocks made before it (by a level before it
    // unlocked by it) is lost
    a.levels.set(number, l)
  }
  return a
}

export const adventures: Adventure[] = [] // DAT_005304e8
export let adventure = 0 // DAT_005304d8
export let world = 0 // DAT_005304e0
export const setWorld = (w: number) => (world = w)
export const progress: Progress[] = Array.from({ length: 5 }, () => blank(0))
/** DAT_00522f80 / DAT_00522f84: the world and flair (0..3) a level just won, -1 for none */
export const flairWon = { world: -1, flair: -1 }

function blank(id: number): Progress {
  return {
    id,
    score: 0,
    c8: 0,
    c: 0,
    collectibles: 0,
    lives: 5,
    levels: new Map(),
    worlds: [true, false, false, false, false, false],
    flairs: Array(24).fill(false),
    b42: 0,
  }
}

/** 0x426130: the adventures: the game's own first (`own`), then the saved-games folder's adventures/ ones (none
    here) */
/** 0x4259e0 + 0x423ac0: the two players' adventure (levels_multi) alone */
export function readMultiAdventure() {
  adventures.length = 0
  adventures.push(readAdventure('', 'levels_multi', 'data/#multi'))
  adventure = 0
}
export function readAdventures(own = true) {
  adventures.length = 0
  if (own) adventures.push(readAdventure('', 'levels', 'data/'))
  adventure = 0
}

/** 0x41a3e0: the chosen player's progress */
export const mine = () => progress[player!.slot]
/** 0x41df30 / 0x41dd70: the chosen player's record of level `n`, made when it is missing */
export function record(n: number, p = mine()) {
  let r = p.levels.get(n)
  if (!r) {
    r = { open: false, done: false, points: 0, bonus: 0, collectibles: 0, bonusTaken: false, flairs: 0 }
    p.levels.set(n, r)
    p.levels = new Map([...p.levels].sort((x, y) => x[0] - y[0]))
  }
  return r
}

const STORE = 'sg4-saves/'
const key = (a: Adventure, slot: number) => `${STORE}saves/${a.name}/${slot}.sav`

/** 0x421250 / 0x420730 */
export function loadProgress(slot: number, a = adventures[adventure]) {
  const p = (progress[slot] = blank(0))
  let f: string | null = null
  try {
    f = localStorage.getItem(key(a, slot))
  } catch {
    /* storage unavailable */
  }
  const pl = player!
  const w = f === null ? [] : f.split(/\s+/).filter(s => s !== '')
  let i = 1 // its version, "1"
  const next = () => atol(w[i++] ?? '0')
  if (f !== null && atol(w[i]) === pl.id) {
    p.id = next()
    p.lives = next()
    p.b42 = next() & 0xff
    const n = next()
    for (let k = 0; k < n; k++) {
      const num = next()
      const r = {
        open: (next() & 0xff) !== 0,
        done: (next() & 0xff) !== 0,
        points: next(),
        bonus: next(),
        bonusTaken: (next() & 0xff) !== 0,
        flairs: next(),
        collectibles: next(),
      }
      p.levels.set(num, r)
      p.score += r.points + r.bonus
      p.collectibles += r.collectibles
    }
    p.levels = new Map([...p.levels].sort((x, y) => x[0] - y[0]))
    for (let k = 0; k < 6; k++) p.worlds[k] = (next() & 0xff) !== 0
    for (let k = 0; k < 24; k++) p.flairs[k] = (next() & 0xff) !== 0
  } else p.id = pl.id
}

/** 0x424bf0 / 0x424510 */
export function saveProgress() {
  const p = mine()
  const a = adventures[adventure]
  const b = (v: boolean) => (v ? 1 : 0)
  let s = `1\n${p.id}\n${p.lives}\n${p.b42}\n${p.levels.size}\n`
  for (const [n, r] of p.levels)
    s += `${n} ${b(r.open)} ${b(r.done)} ${r.points} ${r.bonus} ${b(r.bonusTaken)} ${r.flairs} ${r.collectibles}\n`
  s += p.worlds.map(b).join(' ') + '\n'
  for (let k = 0; k < 24; k += 4)
    s +=
      p.flairs
        .slice(k, k + 4)
        .map(b)
        .join(' ') + '\n'
  try {
    localStorage.setItem(key(a, player!.slot), s)
  } catch {
    /* storage unavailable */
  }
}

/** 0x41b4e0: a new game: the first level open and nothing else, nothing won, 5 lives, world 1 */
export function resetProgress() {
  const p = mine()
  let first = true
  for (const r of p.levels.values()) {
    r.open = first
    first = false
    r.points = 0
    r.bonus = 0
    r.bonusTaken = false
    r.flairs = 0
    r.collectibles = 0
    r.done = false
  }
  p.collectibles = 0
  p.score = 0
  p.lives = 5
  p.b42 = 0
  p.c = 0
  p.worlds = [true, false, false, false, false, false]
  p.flairs.fill(false)
}

let worldTotalFor = -1 // DAT_00522f7c
let worldTotal = 0 // DAT_005304e4
/** 0x41b1b0: the collectibles of world `w`'s levels (kept for the last world asked, whatever the adventure) */
export function worldCollectibles(w: number) {
  if (worldTotalFor === w) return worldTotal
  worldTotal = 0
  for (const l of adventures[adventure].levels.values()) if (l.world === w) worldTotal += l.collectibles
  worldTotalFor = w
  return worldTotal
}
/** 0x421640: the chosen player's best collectibles in world `w`'s levels */
export function worldCollected(w: number) {
  let n = 0
  const a = adventures[adventure]
  for (const [num, r] of mine().levels) if (advLevel(a, num).world === w) n += r.collectibles
  return n
}

/** 0x421750: level `n` done with `points`, `got` collectibles, `bonus` points, `all` (the bonus for all of them
    first taken): it is done, opens the levels it unlocks and the world it does, its bests are kept, then the score
    again and the world's flairs (at least 25, 50, 75, 100% of its collectibles; one newly won: flairWon, and the level's +0x14 one more). Its unlocksWorld - 1 back. */
export function levelDone(n: number, points: number, got: number, bonus: number, all: boolean) {
  const a = adventures[adventure]
  const p = mine()
  record(n, p).done = true
  for (const u of advLevel(a, n).unlocks) record(u, p).open = true
  const uw = advLevel(a, n).unlocksWorld
  if (uw - 1 >= 0 && uw - 1 < 5) p.worlds[uw] = true
  const r = record(n, p)
  if (r.points < points) r.points = points
  if (r.collectibles < got) r.collectibles = got
  r.bonus += bonus
  r.bonusTaken = r.bonusTaken || all
  p.score = 0
  p.collectibles = 0
  for (const x of p.levels.values()) {
    p.score += x.bonus + x.points
    p.collectibles += x.collectibles
  }
  const total = worldCollectibles(world)
  const have = worldCollected(world)
  const f = Math.fround
  const won = (k: number) => {
    if (!p.flairs[world * 4 + k]) {
      flairWon.world = world
      flairWon.flair = k
    }
    p.flairs[world * 4 + k] = true
  }
  if (f(0.25 * total) <= have) won(0)
  if (f(0.5 * total) <= have) won(1)
  if (f(total * 0.75) <= have) won(2)
  if (total <= have) won(3)
  if (flairWon.flair >= 0) r.flairs++
  return uw
}

/** 0x41b2e0: `n` collectibles of the world would bring a flair not yet won: n is the ceiling of 25, 50 or 75% of the
    world's collectibles, or all of them */
export function flairReached(n: number) {
  const total = worldCollectibles(world)
  const won = mine().flairs
  const f = Math.fround
  if (n === Math.ceil(f(total * 0.25)) && !won[world * 4]) return true
  if (n === Math.ceil(f(total * 0.5)) && !won[world * 4 + 1]) return true
  if (n === Math.ceil(f(total * 0.75)) && !won[world * 4 + 2]) return true
  return n === total && !won[world * 4 + 3]
}

/** 0x41b420: the game over: each level's points, bonus and flairs, the score and 5 lives again (the levels stay open,
    and their collectibles kept, though not their count) */
export function gameOver() {
  const p = mine()
  for (const r of p.levels.values()) {
    r.points = 0
    r.bonus = 0
    r.bonusTaken = false
    r.flairs = 0
  }
  p.c = 0
  p.collectibles = 0
  p.score = 0
  p.lives = 5
}
