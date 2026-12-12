/* The game's data files ("Parcon", 0x46a6d0 / its tokenizer 0x46a530): parenthesized lists of words, as
   (UIStatic (POSI (position 0 0)) (SPRT (file gfx/interface/menu_back.ani))).
   - The tokenizer reads the file a line at a time. Spaces separate words; "#" outside a word ends the line (a comment);
     ( ) [ ] are tokens of their own. A word runs to a space or a bracket ("#" inside one is part of it). A quoted word
     runs to its closing quote or the line's end, with \" for a quote; it is then read as any other word (Play game).
   - A list is a sequence of words and lists. "(" opens a list; "[" opens one too, whose first entry is an empty word
     (null: the mark of a bracket list, as sounds.txt's ["file.ogg" 3]). ")" or "]" closes the current list, either
     one. A file's own list starts with the word "__root__".
   - A word <name> or <<name>> includes the file `name` there: its words go on in the current list. A missing <name>
     is an error ("Parcon Error: Cannot find file"); <<name>> is optional. */
import { has, text } from './archive.ts'

export type SNode = string | null | SList
export type SList = SNode[]

function tokens(src: string, out: string[]) {
  for (const line of src.split('\n')) {
    let i = 0
    const n = line.length
    while (i < n) {
      const c = line[i]
      if (/\s/.test(c)) {
        i++
        continue
      }
      if (c === '#') break
      if (c === '(' || c === ')' || c === '[' || c === ']') {
        out.push(c)
        i++
        continue
      }
      if (c === '"') {
        i++
        let w = ''
        while (i < n && line[i] !== '"') {
          if (line[i] === '\\' && line[i + 1] === '"') {
            w += '"'
            i += 2
          } else w += line[i++]
        }
        i++
        out.push(w) // as the game does, a quoted word is then read as any other: "(" in quotes opens a list
        continue
      }
      let w = ''
      while (i < n && !/\s/.test(line[i]) && !'()[]'.includes(line[i])) w += line[i++]
      out.push(w)
    }
  }
}

/** the port's own additions to a data file, read after it as if they ended it (menu.ts: Reset to Defaults), each made
    when the file is read */
export const additions = new Map<string, () => string>()

/** a data file as its list ("__root__" first) */
export function parse(path: string): SList {
  const toks: string[] = []
  tokens(text(path), toks)
  const add = additions.get(path)?.()
  if (add) tokens(add, toks)
  let p = 0
  const include = (name: string) => {
    const more: string[] = []
    tokens(text(name), more)
    toks.splice(p, 0, ...more)
  }
  const list = (head: SNode[]): SList => {
    const l: SList = head
    while (p < toks.length) {
      const t = toks[p++]
      if (t === ')' || t === ']') return l
      if (t === '(') l.push(list([]))
      else if (t === '[') l.push(list([null]))
      else if (t.length >= 3 && t[0] === '<' && t[t.length - 1] === '>') {
        if (t.length >= 4 && t[1] === '<' && t[t.length - 2] === '>') {
          const name = t.slice(2, -2)
          if (has(name)) include(name)
        } else {
          const name = t.slice(1, -1)
          if (!has(name)) throw new Error('Parcon Error: Cannot find file ' + name)
          include(name)
        }
      } else l.push(t)
    }
    return l
  }
  return list(['__root__'])
}

/** a list's head word (its name) */
export const head = (l: SNode) => (Array.isArray(l) && typeof l[0] === 'string' ? l[0] : '')
/** the sub-lists of `l` after index `from`, as the game walks them (its entries that are lists) */
export function* lists(l: SList | undefined, from = 0): Generator<[SList, number]> {
  if (!l) return
  for (let i = from + 1; i < l.length; i++) {
    const x = l[i]
    if (Array.isArray(x)) yield [x, i]
  }
}
/** the first sub-list of `l` named `name` (exactly, as strcmp) */
export const get = (l: SList | undefined, name: string) => {
  for (const [x] of lists(l)) if (x[0] === name) return x
  return undefined
}

/** A read position in a list, as the game's (list, index) cursor: each read moves to the next entry
    (0x469a60 a word, 0x469b40 a number); past the end, a required read is an error ("Parcon Error: More data
    expected") and an optional one gives its default. */
export class Cur {
  l: SList
  i: number
  constructor(l: SList, i = 0) {
    this.l = l
    this.i = i
  }
  /** more entries after the current one */
  more() {
    return this.i + 1 < this.l.length
  }
  /** the next entry is a word (0x469a00) */
  nextIsWord() {
    return this.more() && !Array.isArray(this.l[this.i + 1])
  }
  private next(required: boolean) {
    if (this.i + 1 < this.l.length) return { v: this.l[++this.i] }
    if (required) throw new Error(`Parcon Error: More data expected (${String(this.l[0])})`)
    return undefined
  }
  /** the next word (0x469a60, 0x401440): `def` when it is a list */
  str(required = true, def = ''): string {
    const n = this.next(required)
    if (!n) return def
    return typeof n.v === 'string' ? n.v : def
  }
  /** the next word as a number (0x469b40, 0x469980): (float)atof(word); `def` when it is a list */
  num(required = true, def = 0): number {
    const n = this.next(required)
    if (!n) return def
    return typeof n.v === 'string' ? Math.fround(atof(n.v)) : def
  }
}

/** C's atof: the longest number at the start of `s`, 0 if none */
export function atof(s: string) {
  const m = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s)
  return m ? parseFloat(m[0]) : 0
}
