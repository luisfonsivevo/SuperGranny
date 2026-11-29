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

/** a data file as its list ("__root__" first) */
export function parse(path: string): SList {
  const toks: string[] = []
  tokens(text(path), toks)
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

/** a list's head word (its name), lower case: the game compares names with _stricmp */
export const head = (l: SNode) => (Array.isArray(l) && typeof l[0] === 'string' ? l[0].toLowerCase() : '')
/** the sub-lists of `l` named `name` */
export const all = (l: SList | undefined, name: string) =>
  (l ?? []).filter((x): x is SList => Array.isArray(x) && head(x) === name.toLowerCase())
/** the first sub-list of `l` named `name` */
export const get = (l: SList | undefined, name: string) => all(l, name)[0] as SList | undefined
/** the words after a list's head */
export const args = (l: SList | undefined) => (l ?? []).slice(1)
/** the word at `i` after the head of `l`'s sub-list `name`, as text */
export const str = (l: SList | undefined, name: string, i = 0) => {
  const v = get(l, name)?.[i + 1]
  return typeof v === 'string' ? v : undefined
}
/** the same as a number (atof: a word that does not start with one reads as 0) */
export const num = (l: SList | undefined, name: string, i = 0) => {
  const v = str(l, name, i)
  return v === undefined ? undefined : atof(v)
}
/** C's atof: the longest number at the start of `s`, 0 if none */
export function atof(s: string) {
  const m = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s)
  return m ? parseFloat(m[0]) : 0
}
