/* The game's texts' translations (0x45aa20 loads them, 0x435870 looks one up): strings.txt is lines in pairs, a text
   then what to show for it; an empty line is skipped on its own. A text not in it shows as it is. The lines are read up
   to their "\n", so a line keeps its "\r": the file's CR LF lines are keys with a "\r" at their end (no text of the
   game's has one, so each shows as it is). */
import { has, text } from '../archive.ts'

const map = new Map<string, string>()

export function loadStrings() {
  if (!has('strings.txt')) return
  const lines = text('strings.txt').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const k = lines[i]
    if (!k.length) continue
    if (i + 1 >= lines.length) break
    map.set(k, lines[++i])
  }
}

/** 0x435870 */
export const tr = (s: string) => map.get(s) ?? s
