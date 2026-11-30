/* The world map's graph, read from world_map.txt at run time (pirates for now):
   marks (level dots) with their centres, the unlock lists (first match per <uN> tag, as the game's lookup), the shop node.
   Path search (0x4673c0): breadth-first from Granny's dot over the unlock links in both directions, through unlocked dots only.
   Walking (UIGranny 0x468890): straight segments, segment time = length / 2 ticks (halved with the walking stick). */
import { text } from './archive.ts'
import { parseXml, at, child } from './xml.ts'
import type { Progress } from './types.ts'
import { pages } from './ui.ts'
import { node } from './db.ts'
import { MarkAccess, ShopItem } from './game/codes.ts'

export type MapNode = {
  n: number
  x: number
  y: number
  next: number[]
  access: MarkAccess
  gateFrom: number | null
  unlockedBy?: number
}
export type World = { name: string; index: number; nodes: Map<number, MapNode>; first: number; last: number }

/** app+0xf2c8: the worlds in their index order (the "<name>_map" targets of the dispatcher, 0x4357xx) */
export const WORLDS = ['pirates', 'rollercoaster', 'futureland', 'wildwest', 'castle']
/** a level's profile record key: world * 100 + level (the game's (world * 100 + level) * 0x5c records) */
export const recKey = (w: number, n: number) => w * 100 + n

const cache = new Map<string, World>()
/** world_map.txt /world_map/<name>: marks, unlocks, shops; ui.txt <name>_map/<path first_level last_level> */
export function getWorld(name: string): World {
  const c = cache.get(name)
  if (c) return c
  const w = at(parseXml(text('assets/xml/world_map.txt')), 'world_map/' + name)
  const nodes = new Map<number, MapNode>()
  for (const k of child(w, 'marks')?.kids ?? [])
    nodes.set(+k.tag, {
      n: +k.tag,
      x: +k.attrs.x,
      y: +k.attrs.y,
      next: [],
      access: parseInt(child(k, 'mark')?.attrs.access ?? '0', 10) || 0,
      gateFrom: null,
    })
  for (const k of child(w, 'unlocks')?.kids ?? []) {
    const mark = nodes.get(+k.tag)
    if (!mark) continue
    const seen = new Set<string>()
    for (const u of k.kids)
      if (/^u\d$/.test(u.tag) && !seen.has(u.tag)) {
        seen.add(u.tag)
        mark.next.push(parseInt(u.text, 10))
      }
  }
  // the shops: <shops><n x y unlocked_by><mark level_number="100x" prev next/></n></shops>
  for (const k of child(w, 'shops')?.kids ?? []) {
    const m = child(k, 'mark'),
      id = parseInt(m?.attrs.level_number ?? String(1000 + +k.tag), 10)
    nodes.set(id, {
      n: id,
      x: +k.attrs.x,
      y: +k.attrs.y,
      next: [+(m?.attrs.prev ?? 0), +(m?.attrs.next ?? 0)].filter(Boolean),
      access: MarkAccess.Open,
      gateFrom: null,
      unlockedBy: parseInt(k.attrs.unlocked_by ?? '0', 10) || 0,
    })
  }
  // UIGate init (0x45e380): the mark it unlocks gets its 'from' level (+0x40)
  for (const it of pages[name + '_map'] ?? [])
    if (it.cls === 'UIGate' && it.unlocks) {
      const nd = nodes.get(it.unlocks)
      if (nd) nd.gateFrom = it.unlocksFrom ?? null
    }
  const path = node(`ui/pages/${name}_map/path`)
  const world = {
    name,
    index: WORLDS.indexOf(name),
    nodes,
    first: parseInt(path?.attrs.first_level ?? '1', 10) || 1,
    last: parseInt(path?.attrs.last_level ?? '1', 10) || 1,
  }
  cache.set(name, world)
  return world
}
export const pirateWorld = () => getWorld('pirates')
/** the profile's current world (app+0xf2c8) */
export const curWorld = (p: Progress | null) => getWorld(WORLDS[p?.world ?? 0])

export function unlockedNode(p: Progress | null, n: number, w: World = curWorld(p)) {
  if (n >= 1000) return !!p?.levels[recKey(w.index, w.nodes.get(n)?.unlockedBy ?? 0)]?.unlocked
  return n === 1 && w.index === 0 ? true : !!p?.levels[recKey(w.index, n)]?.unlocked
}
/** 0x4673c0's step test: a dot behind a closed gate (its +0x40 is the dot coming from, the record's +0x100 clear) is closed from
    that side, and the gate's own dot cannot be left towards it either; a mark's access says what it needs (the Walking Stick,
    DAT_004ef6dc; the Jetpack, 6e0) */
function passable(w: World, p: Progress | null, a: number, b: number) {
  const gateOpen = (n: number) => !!p?.gates?.includes(recKey(w.index, n))
  const B = w.nodes.get(b),
    A = w.nodes.get(a)
  if (B?.gateFrom === a && !gateOpen(b)) return false
  if (A?.gateFrom === b && !gateOpen(a)) return false
  const stick = (p?.owned[ShopItem.WalkingStick] ?? 0) !== 0,
    jet = (p?.owned[ShopItem.Jetpack] ?? 0) !== 0
  if (B?.access === MarkAccess.StickOrJetpack && !stick && !jet) return false
  if (B?.access === MarkAccess.Jetpack && !jet) return false
  return true
}
/** the dots Granny walks through to reach `to`, excluding where she stands; null when it cannot be reached */
export function findPath(w: World, p: Progress | null, from: number, to: number): number[] | null {
  if (!unlockedNode(p, to, w)) return null
  const links = new Map<number, number[]>()
  const link = (a: number, b: number) => {
    ;(links.get(a) ?? links.set(a, []).get(a)!).push(b)
  }
  for (const nd of w.nodes.values())
    for (const t of nd.next)
      if (w.nodes.has(t)) {
        link(nd.n, t)
        link(t, nd.n)
      }
  const prev = new Map<number, number>([[from, from]])
  const q = [from]
  while (q.length) {
    const c = q.shift()!
    if (c === to) break
    for (const t of links.get(c) ?? []) {
      if (prev.has(t) || !unlockedNode(p, t, w) || !passable(w, p, c, t)) continue
      prev.set(t, c)
      q.push(t)
    }
  }
  if (!prev.has(to)) return null
  const out: number[] = []
  for (let c = to; c !== from; c = prev.get(c)!) out.unshift(c)
  return out
}

/* UIGranny keys (0x45da80 sets +0x54 left, +0x55 right, +0x56 up, +0x57 down, +0x58 Enter/Space; 0x467db0 acts once and clears):
   the dots linked to Granny's dot are taken in order -- the levels it unlocks (u1..u5), then the levels that unlock it, then a
   shop linked to it. Each gets a direction from its larger axis (dx vs dy; a tie counts for both for a level dot, but only as
   up/down for a shop, whose horizontal test is strict); a direction already given to an
   earlier dot pushes a later one onto its other axis. The pressed direction's dot is walked to. */
export function neighbourFor(w: World, from: number, key: 'L' | 'R' | 'U' | 'D'): number | null {
  const here = w.nodes.get(from)
  if (!here) return null
  const fwd = here.next.filter(n => w.nodes.has(n))
  const back = [...w.nodes.values()].filter(n => n.n < 1000 && n.next.includes(from)).map(n => n.n)
  const shops = [...w.nodes.values()].filter(n => n.n >= 1000 && n.next.includes(from)).map(n => n.n)
  const claimed = { L: false, R: false, U: false, D: false }
  for (const n of [...fwd, ...back, ...shops]) {
    const shop = n >= 1000
    const t = w.nodes.get(n)!
    const dx = Math.trunc(t.x - here.x),
      dy = Math.trunc(t.y - here.y)
    const hTaken = (claimed.L && dx < 0) || (claimed.R && dx > 0)
    const vTaken = (claimed.U && dy < 0) || (claimed.D && dy > 0)
    let hit = false
    if ((shop ? Math.abs(dy) < Math.abs(dx) : Math.abs(dy) <= Math.abs(dx)) || vTaken) {
      const d = dx < 0 ? 'L' : 'R'
      claimed[d] = true
      if (d === key) hit = true
    }
    if (Math.abs(dx) <= Math.abs(dy) || hTaken) {
      const d = dy < 0 ? 'U' : 'D'
      claimed[d] = true
      if (d === key) hit = true
    }
    if (hit) return n
  }
  return null
}
