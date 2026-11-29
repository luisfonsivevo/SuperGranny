/* A small parser for the game's XML-like .txt and .map files. They use tag names that start with digits (<1>, <1_2>),
   which DOMParser rejects, so this is hand-written: elements, quoted attributes, text, comments, <?..?> and self-closing tags. */
export type XNode = { tag: string; attrs: Record<string, string>; kids: XNode[]; text: string; parent: XNode | null }

export function parseXml(src: string): XNode {
  const root: XNode = { tag: '#root', attrs: {}, kids: [], text: '', parent: null }
  let cur = root,
    i = 0
  const n = src.length
  while (i < n) {
    const lt = src.indexOf('<', i)
    if (lt < 0) {
      cur.text += src.slice(i)
      break
    }
    if (lt > i) cur.text += src.slice(i, lt)
    if (src.startsWith('<!--', lt)) {
      const e = src.indexOf('-->', lt)
      i = e < 0 ? n : e + 3
      continue
    }
    if (src[lt + 1] === '?' || src[lt + 1] === '!') {
      const e = src.indexOf('>', lt)
      i = e < 0 ? n : e + 1
      continue
    }
    const gt = src.indexOf('>', lt)
    if (gt < 0) break
    let body = src.slice(lt + 1, gt)
    i = gt + 1
    if (body[0] === '/') {
      if (cur.parent) cur = cur.parent
      continue
    }
    const self = body.endsWith('/')
    if (self) body = body.slice(0, -1)
    const m = /^\s*([^\s/>]+)/.exec(body)
    if (!m) continue
    const node: XNode = { tag: m[1], attrs: {}, kids: [], text: '', parent: cur }
    const re = /([^\s=]+)\s*=\s*"([^"]*)"/g
    let a: RegExpExecArray | null
    const rest = body.slice(m[0].length)
    while ((a = re.exec(rest))) node.attrs[a[1]] = a[2]
    cur.kids.push(node)
    if (!self) cur = node
  }
  return root
}

/** the first child with this tag (the game's lookup by name returns the first match) */
export const child = (n: XNode | null | undefined, tag: string) => n?.kids.find(k => k.tag === tag) ?? null
/** a '/'-separated path of child names */
export function at(n: XNode | null | undefined, path: string): XNode | null {
  let c: XNode | null = n ?? null
  for (const p of path.split('/').filter(Boolean)) c = child(c, p)
  return c
}
export const textOf = (n: XNode | null | undefined) => (n?.text ?? '').trim()
