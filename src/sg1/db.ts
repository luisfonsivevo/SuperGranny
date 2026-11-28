/* The game's XML database (DAT_004fbfc4): every assets/xml/*.txt file, by its root tag, with `_extends` resolved the way the
   loader does it (0x47f510): a node's children are resolved first, then the node it extends; that node's attributes and
   children are then appended to its own (0x479ae0: the lists only grow, and a lookup by name finds the first match, so the
   node's own attributes and children win over the inherited ones, and inherited children come after its own). */
import { text, has } from './archive.ts'
import { parseXml, child, type XNode } from './xml.ts'

const FILES = [
  'app',
  'game',
  'ui',
  'skin',
  'objects',
  'tiles',
  'animations',
  'sfx',
  'strings',
  'tips',
  'shop',
  'world_map',
  'cutscenes',
  'levelskin',
]

let roots: Map<string, XNode> | null = null
function load() {
  roots = new Map()
  for (const f of FILES) {
    const p = `assets/xml/${f}.txt`
    if (!has(p)) continue
    for (const r of parseXml(text(p)).kids) roots.set(r.tag, r)
  }
  const busy = new Set<XNode>()
  for (const r of roots.values()) resolve(r, busy)
  return roots
}

/** a path from the root, '/ui/pages/basic_map' (leading and trailing slashes do not matter) */
function find(path: string): XNode | null {
  const parts = path.split('/').filter(Boolean)
  let n: XNode | null = (roots ?? load()).get(parts[0]) ?? null
  for (const p of parts.slice(1)) n = child(n, p)
  return n
}

function resolve(n: XNode, busy: Set<XNode>) {
  if (busy.has(n)) return
  busy.add(n)
  for (const k of n.kids) resolve(k, busy)
  const ext = n.attrs._extends
  if (ext !== undefined) {
    const t = find(ext)
    if (t) {
      resolve(t, busy)
      delete n.attrs._extends
      for (const [k, v] of Object.entries(t.attrs)) if (!(k in n.attrs)) n.attrs[k] = v
      for (const k of t.kids) n.kids.push(k)
    }
  }
  busy.delete(n)
}

/** the resolved node at a path */
export const node = (path: string): XNode | null => {
  if (!roots) load()
  return find(path)
}

/** an attribute, or a child's text, by name (the game's lookups 0x401210 / 0x4011a0 see both) */
export function val(n: XNode | null | undefined, name: string): string | undefined {
  if (!n) return undefined
  if (name in n.attrs) return n.attrs[name]
  const c = child(n, name)
  return c ? c.text.trim() : undefined
}
