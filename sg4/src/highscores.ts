/* The high scores (DAT_00531cb8): the local table (+4..: entries of a name and a score, at most 100, best first),
   read by 0x44a620 and written by 0x4498e0 as score/highscores.sav: their count, then each one's name and score a
   line. A game's score goes in (0x44a9a0, none for 0) at its game over, at a new game over an old one and when it
   is won (the table as it is: only the high scores menu reads the file, so one written before it is opened holds
   only this session's). The four online tables (1..4) are not reached here: empty. */
const KEY = 'sg4-saves/score/highscores.sav'

export type Entry = { name: string; score: number }
export const local: Entry[] = [] // +4

/** 0x44a620 */
export function loadScores() {
  local.length = 0
  let f: string | null = null
  try {
    f = localStorage.getItem(KEY)
  } catch {
    /* storage unavailable */
  }
  if (f !== null) {
    const lines = f.split('\n')
    const n = parseInt(lines[0]) || 0
    for (let i = 0; i < n; i++) local.push({ name: lines[1 + i * 2] ?? '', score: parseInt(lines[2 + i * 2]) || 0 })
  }
  local.sort((a, b) => b.score - a.score)
}
/** 0x4498e0 */
export function saveScores() {
  let s = local.length + '\n'
  for (const e of local) s += e.name + '\n' + e.score + '\n'
  try {
    localStorage.setItem(KEY, s)
  } catch {
    /* storage unavailable */
  }
}
/** 0x44a9a0: a score in (0: none), the table cut to 100 */
export function addScore(name: string, score: number) {
  if (score === 0) return
  local.push({ name, score })
  local.sort((a, b) => b.score - a.score)
  while (100 < local.length) local.pop()
}
/** 0x4482e0 / 0x447610: table `set`'s `i`th name and score */
export function scoreName(set: number, i: number) {
  if (set === 0) return i < local.length ? local[i].name : ''
  return ''
}
export function scoreOf(set: number, i: number) {
  if (set === 0) return i < local.length ? local[i].score : 0
  return 0
}
