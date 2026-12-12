/* Builds a level's data at run time from the archive (what gen/level1.py used to bake into level1.json):
   the .map cells, the animation sets the objects use, the level skin, the tutorial tips, and every image, loaded. */
import { soundList } from '../audio.ts'
import { image, text, type Img, type Recipe } from '../archive.ts'
import { parseXml, at, child, textOf, type XNode } from '../xml.ts'
import type { LevelData, SetData, TipData } from './game.ts'
import { node as dbNode } from '../db.ts'
import { fontOf } from '../ui.ts'

const A = 'assets/'
const base = (p: string) => p.split('/').pop()!
let xmlCache: Record<string, XNode> = {}
const xml = (name: string) => (xmlCache[name] ??= parseXml(text(A + 'xml/' + name)))

/** an <art>-like node: its children's bitmap/alphamap pairs, keyed by file name (as level1.py did) */
function arts(n: XNode | null, want: Map<string, Recipe>): string[] {
  const out: string[] = []
  for (const k of n?.kids ?? []) {
    const b = k.attrs.bitmap,
      a = k.attrs.alphamap
    if (!b) continue
    const key = base(b)
    if (!want.has(key)) want.set(key, a ? { b, a } : { b })
    out.push(key)
  }
  return out
}
function animList(n: XNode | null): Record<string, string> {
  const o: Record<string, string> = {}
  for (const k of child(n, 'animations')?.kids ?? []) o[k.tag] = textOf(k)
  return o
}

/** an <animator _extends="/animations/x"> (or "animations/x") node's set name: x */
const setOf = (n: XNode | null | undefined) => n?.attrs._extends?.split('/').pop()
/** an image node's recipe: its bitmap, with its alphamap */
const imageOf = (n: XNode | null | undefined): Recipe | null =>
  n?.attrs.bitmap ? (n.attrs.alphamap ? { b: n.attrs.bitmap, a: n.attrs.alphamap } : { b: n.attrs.bitmap }) : null

export type Loaded = { data: LevelData; imgs: Map<string, Img>; music: number; bonus: boolean }
/* app+0x570: the skin loaded last. A level of another skin (the first one of the session included) loads behind
   game.txt upsell/loadscreen (0x415150 / 0x415260); one of the same skin loads in the same frame in the original, so here it
   is loaded before the page changes and nothing in between is seen. */
let currentSkin = ''
export function levelSkin(world: string, n: number) {
  const m = child(parseXml(text(`${A}maps/${world}/${n}.map`)), 'map')
  return skinOf(textOf(child(m, 'skin')))
}
/** 0x415d40: an empty <skin>, or one /levelskin/ lacks, becomes game.txt <default_skin> */
function skinOf(name: string) {
  if (name && child(at(xml('levelskin.txt'), 'levelskin'), name)) return name
  return textOf(dbNode('game/default_skin'))
}
/** true when loading this level changes the skin (and remembers the new one) */
export function changeSkin(world: string, n: number) {
  const s = levelSkin(world, n)
  if (s === currentSkin) return false
  currentSkin = s
  return true
}
/** a level loaded ahead of its page (same skin), picked up by the Level page */
let prepared: { key: string; p: Promise<Loaded> } | null = null
export function prepareLevel(world: string, n: number) {
  const p = loadLevel(world, n)
  prepared = { key: world + n, p }
  return p
}
export function takePrepared(world: string, n: number) {
  const r = prepared?.key === world + n ? prepared.p : null
  prepared = null
  return r
}
/** upsell/loadscreen: image, background, the text lines and autocontinue (ticks) */
export function upsellScreen() {
  const ls = at(xml('game.txt'), 'game/upsell/loadscreen')
  return {
    image: child(ls, 'image')?.attrs ?? {},
    background: child(ls, 'background')?.attrs ?? {},
    // each line in its own <font> (the resolved node's)
    texts: (dbNode('game/upsell/loadscreen')?.kids ?? [])
      .filter(k => k.tag === 'text')
      .map(k => ({ x: +k.attrs.x, y: +k.attrs.y, text: k.attrs.text ?? '', font: fontOf(child(k, 'font'))! })),
    autocontinue: parseFloat(textOf(child(ls, 'autocontinue')) || '-666'),
  }
}

export async function loadLevel(world: string, n: number): Promise<Loaded> {
  const want = new Map<string, Recipe>()
  const anims = at(xml('animations.txt'), 'animations')!
  const sets: Record<string, SetData> = {}
  const addSet = (s: string, sound?: string) => {
    if (sets[s]) return
    const b = child(anims, s)
    if (!b) return
    sets[s] = {
      anims: animList(b),
      left: arts(child(b, 'art_left'), want),
      right: arts(child(b, 'art_right'), want),
      art: arts(child(b, 'art'), want),
      sound,
    }
  }
  // (the level objects' own sets come with their tile types below)
  // the effects' set: game.txt <animeffect><animator> (0x413ec0, "animeffect")
  const animEffect = setOf(at(xml('game.txt'), 'game/animeffect/animator'))
  if (animEffect) addSet(animEffect)
  // the idle cats' shine: game.txt <fx><shine><animator> ("game/fx/shine")
  const shine = setOf(at(xml('game.txt'), 'game/fx/shine/animator'))
  if (shine) addSet(shine, setOf(at(xml('game.txt'), 'game/fx/shine/sfx')))
  // particle images (the Game constructor: +0xc fx/white, +0x10 fx/blue, +0x14 fx/yellow)
  for (const k of ['white', 'blue', 'yellow']) {
    const r = imageOf(at(xml('game.txt'), 'game/fx/' + k))
    if (r) want.set('fx_' + k, r)
  }

  const map = parseXml(text(`${A}maps/${world}/${n}.map`))
  const m = child(map, 'map')!
  const skinName = skinOf(textOf(child(m, 'skin')))
  const skin = child(at(xml('levelskin.txt'), 'levelskin'), skinName)
  for (const k of [
    'dirt',
    'rock',
    'ladder',
    'escapeladder',
    'monkeybars',
    'superrock',
    'ice',
    'discoveredfakegrass',
    'discoveredfakerock',
    'lava',
    'water',
    'lavabubbles',
    'moving_platform',
    'darkness',
  ]) {
    const s = child(skin, k)
    if (s?.attrs.bitmap)
      want.set('skin_' + k, s.attrs.alphamap ? { b: s.attrs.bitmap, a: s.attrs.alphamap } : { b: s.attrs.bitmap })
  }
  // skin parts with their own animation (<crumbling><animator _extends=.../>): their sets, by part name
  const skinSets: Record<string, string> = {}
  for (const k of skin?.kids ?? []) {
    const an = child(k, 'animator')?.attrs._extends
    if (!an?.startsWith('/animations/')) continue
    const nm = an.split('/').pop()!
    addSet(nm, child(k, 'sfx')?.attrs._extends?.split('/').pop())
    skinSets[k.tag] = nm
  }
  // the skin's dig masks (<dig0>..<dig2>) are luminance: white = the background shows through
  for (let i = 0; i < 3; i++) {
    const b = child(skin, 'dig' + i)?.attrs.bitmap
    if (b) want.set('dig' + i, { b, lum: true })
  }
  // the skin's <background>: a SimpleMapBackgroundObject (0x44a3b0: its bitmap, also what dug holes show) and the
  // AnimatedMapBackgroundObjects (0x44a830: frames, position, velocity, frame_time (2), animpause, initpause, dont_loop)
  const flags: string[] = []
  const bgAnims: LevelData['bgAnims'] = []
  for (const o of child(skin, 'background')?.kids ?? []) {
    const num = (p: string, d: number) => {
      const v = at(o, p)
      return v ? parseFloat(v.attrs.x ?? textOf(v)) : d
    }
    if (o.attrs._class === 'SimpleMapBackgroundObject') {
      const b = child(o, 'bitmap')?.attrs.bitmap
      if (b && !want.has('bg')) want.set('bg', { b })
    } else if (o.attrs._class === 'AnimatedMapBackgroundObject') {
      const frames: string[] = []
      for (const fr of child(o, 'frames')?.kids ?? []) {
        if (!fr.attrs.bitmap) continue
        const k = 'bgf_' + fr.attrs.bitmap
        want.set(k, fr.attrs.alphamap ? { b: fr.attrs.bitmap, a: fr.attrs.alphamap } : { b: fr.attrs.bitmap })
        frames.push(k)
      }
      const pos = child(o, 'position'),
        vel = child(o, 'velocity')
      bgAnims.push({
        frames,
        x: +(pos?.attrs.x ?? 0),
        y: +(pos?.attrs.y ?? 0),
        vx: +(vel?.attrs.x ?? 0),
        vy: +(vel?.attrs.y ?? 0),
        frameTime: child(o, 'frame_time') ? num('frame_time', 2) : 2,
        pause: num('animpause', 0),
        initPause: child(o, 'initpause') ? num('initpause', 0) : 0,
        loop: child(o, 'dont_loop') ? !(parseInt(textOf(child(o, 'dont_loop')), 10) || 0) : true,
      })
    }
  }
  // game.txt <hud><bitmap> and <button>; Grandma's init (0x41ca60): <shield_bitmap>, <arrow>, <rotated_arrow> (the
  // cats' crying arrow is hers too)
  const img = (k: string, nd: XNode | null | undefined) => {
    const r = imageOf(nd)
    if (r) want.set(k, r)
  }
  img('hud', at(xml('game.txt'), 'game/hud/bitmap'))
  img('hud_button', at(xml('game.txt'), 'game/hud/button'))
  img('shield', dbNode('tiles/8/granny/shield_bitmap'))
  img('granny_arrow', dbNode('tiles/8/granny/arrow'))
  img('granny_rotated_arrow', dbNode('tiles/8/granny/rotated_arrow'))

  const cellNodes = child(m, 'tiles')?.kids ?? []
  const cells = cellNodes.map(k => parseInt(k.tag, 10) || 0)
  // per-cell settings (<107><number>3</number></107>, teleport targets, ...): child tag -> text
  const cellData = cellNodes.map(k => Object.fromEntries(k.kids.map(c => [c.tag, textOf(c)])) as Record<string, string>)
  // each tile type's class, animation set and sound set, from tiles.txt (<107 _class="MapCoin"><animator _extends="/animations/coin"/>)
  const tileRoot = at(xml('tiles.txt'), 'tiles')
  const types: LevelData['types'] = {}
  for (const t of new Set(cells)) {
    const node = child(tileRoot, String(t))
    if (!node) continue
    const set = child(node, 'animator')?.attrs._extends?.split('/').pop()
    const sound = child(node, 'sfx')?.attrs._extends?.split('/').pop()
    if (set) addSet(set, sound)
    // nested animators (<19><wateranim>, <22><spawn><animator>): their sets too, with the sound set next to them
    const extra: Record<string, string> = {}
    const walkN = (parent: XNode, path: string) => {
      for (const c of parent.kids) {
        const e = c.attrs._extends
        if (e?.startsWith('/animations/') && path + c.tag !== 'animator') {
          const nm = e.split('/').pop()!
          addSet(nm, child(parent, 'sfx')?.attrs._extends?.split('/').pop())
          extra[path + c.tag] = nm
        } else if (!e) walkN(c, path + c.tag + '/')
      }
    }
    walkN(node, '')
    const attrs: Record<string, string> = { ...node.attrs }
    // the attributes of its child nodes too (<spawn id time walk_speed ...>, <bomb id time>, <crate slow_down>) as 'child/attr'
    for (const c of node.kids) for (const [k, v] of Object.entries(c.attrs)) if (k !== '_extends') attrs[c.tag + '/' + k] = v
    // other images of the tile type (the exit's <arrow>, ...) as 'tile<type>_<tag>'
    for (const c of node.kids) if (c.attrs.bitmap) want.set(`tile${t}_${c.tag}`, { b: c.attrs.bitmap, a: c.attrs.alphamap })
    const vals: Record<string, string> = {}
    for (const c of node.kids) if (!c.kids.length && !c.attrs._extends && textOf(c)) vals[c.tag] = textOf(c)
    // its <font> nodes (the cat gate's count, Grandma's item time, the bomb's seconds), by their path ('granny/font')
    const fonts: Record<string, string> = {}
    const findFonts = (nd: XNode | null, path: string) => {
      for (const c of nd?.kids ?? []) {
        if (c.tag === 'font') {
          const f = fontOf(c)
          if (f) fonts[path + 'font'] = f
        } else findFonts(c, path + c.tag + '/')
      }
    }
    findFonts(dbNode('tiles/' + t), '')
    types[t] = { cls: node.attrs._class ?? '', set, sound, extra, attrs, vals, fonts }
  }

  // the bomb's explosion (0x470120): animations/bomb_blow_animation, and the dirt and rock chunks cut by fx/blow_alpha
  if (cells.includes(57)) {
    addSet('bomb_blow_animation')
    for (const k of ['dirt', 'rock']) {
      const sn = child(skin, k)
      if (sn?.attrs.bitmap)
        want.set('debris_' + k, { b: sn.attrs.bitmap, a: at(xml('game.txt'), 'game/fx/blow_alpha')?.attrs.bitmap })
    }
  }
  // the shopping bag's throwable (/objects/throwable, 0x46c540)
  let throwable: LevelData['throwable']
  if (cells.includes(69)) {
    const th = at(xml('objects.txt'), 'objects/throwable')
    want.set('throwable', { b: textOf(child(th, 'bitmap')), a: textOf(child(th, 'alphamap')) })
    throwable = {
      count: parseInt(textOf(child(th, 'count')), 10) || 1,
      gravity: parseFloat(textOf(child(th, 'gravity'))) || 0,
      vx: parseFloat(textOf(child(th, 'velocityX'))) || 0,
      vy: parseFloat(textOf(child(th, 'velocityY'))) || 0,
    }
  }
  // caged objects (<caged> n) get a Cage (animations/cage)
  if (cellData.some(c => c.caged !== undefined)) addSet('cage', 'cage')
  // tips (0x472ad0 reads the resolved node): every <N_M> under /tips/tutorial, and the one-time tips of /tips/tips (0x422940)
  const tips: Record<string, TipData> = {}
  const walk = (nd: XNode, path: string) => {
    for (const k of nd.kids) {
      if (/^\d+_\w+$/.test(k.tag) || k.tag === 'item_timeout') tips[path + k.tag] = tipOf(k, want)
      else walk(k, path)
    }
  }
  const tut = dbNode('tips/tutorial')
  if (tut) walk(tut, '/tips/tutorial/')
  for (const k of dbNode('tips/tips')?.kids ?? []) tips['/tips/tips/' + k.tag] = tipOf(k, want)
  // the level's opening tip: the first tip inside <tutorial><n> (tutorial 2 starts at 2_0)
  // only a map marked <tutorial> (map+0xd, game+0x4cd) has them: /tips/tutorial/<level index + 1> (0x414890)
  const isTut = (parseInt(textOf(child(m, 'tutorial')), 10) || 0) !== 0
  const firstNode = isTut ? child(tut, String(n))?.kids.find(k => /^\d+_\w+$/.test(k.tag)) : undefined
  const first = firstNode && tips['/tips/tutorial/' + firstNode.tag] ? ['/tips/tutorial/' + firstNode.tag] : []

  // (before the images are decoded, so their art is in the list) enemies placed by spawn tiles, defined in the level skin (/levelskin/<skin>/superagent ...): stats, art, sounds, message
  const agents: LevelData['agents'] = {}
  for (const [t, kind] of [[13, 'superagent']] as [number, string][]) {
    if (!cells.includes(t)) continue
    const a = child(skin, kind)
    if (!a) continue
    const set = child(a, 'animator')?.attrs._extends?.split('/').pop() ?? ''
    const sound = child(a, 'sfx')?.attrs._extends?.split('/').pop()
    addSet(set, sound)
    agents[kind] = {
      set,
      sound,
      walk: parseFloat(a.attrs.walk_speed ?? '1'),
      climbDown: parseFloat(a.attrs.climb_down_speed ?? '1'),
      climbUp: parseFloat(a.attrs.climb_up_speed ?? '1'),
      msg: textOf(child(a, 'granny_dead_msg')),
      name: a.attrs.name ?? '',
    }
  }
  // the bat: /levelskin/<skin>/flying_creature (0x44ff00)
  if (cells.includes(91)) {
    const a = child(skin, 'flying_creature')
    if (a) {
      const set = child(a, 'animator')?.attrs._extends?.split('/').pop() ?? ''
      addSet(set, child(a, 'sfx')?.attrs._extends?.split('/').pop())
      agents.bat = { set, sound: sets[set]?.sound, walk: 0, climbDown: 0, climbUp: 0, msg: '', name: a.attrs.name ?? '' }
    }
  }
  // the poodle's eyes with the lights off (<104><spawn><demon_eyes>)
  {
    const e = dbNode('tiles/104/spawn/demon_eyes')
    if (cells.includes(104) && e?.attrs.bitmap)
      want.set('demon_eyes', e.attrs.alphamap ? { b: e.attrs.bitmap, a: e.attrs.alphamap } : { b: e.attrs.bitmap })
  }
  // the robot's lightning (animator/animations_lightning, art_left_lightning, art_right_lightning)
  const lightning = (set: string) => {
    const b = child(anims, set)
    if (!b || sets[set + '_lightning']) return
    const an: Record<string, string> = {}
    for (const k of child(b, 'animations_lightning')?.kids ?? []) an[k.tag] = textOf(k)
    sets[set + '_lightning'] = {
      anims: an,
      left: arts(child(b, 'art_left_lightning'), want),
      right: arts(child(b, 'art_right_lightning'), want),
      art: [],
    }
  }
  // enemies defined in tiles.txt itself (<10><spawn _class="Dog" walk_speed run_speed>, <104><spawn _class="DemonPoodle" ...>,
  // <102><monkey ...>, <103><spawn _class="WeinerDog">, <105><spawn _class="RobotSpawn" ...>)
  for (const [t, kind, sub] of [
    [102, 'monkey', 'monkey'],
    [103, 'weinerdog', 'spawn'],
    [105, 'robot', 'spawn'],
  ] as [number, string, string][]) {
    if (!cells.includes(t)) continue
    const ty = types[t],
      a = ty?.attrs ?? {}
    const node = child(child(at(xml('tiles.txt'), 'tiles'), String(t)), sub)
    agents[kind] = {
      set: ty?.extra?.[sub + '/animator'] ?? '',
      walk: parseFloat(a[sub + '/walk_speed'] ?? '1'),
      climbDown: parseFloat(a[sub + '/climb_down_speed'] ?? '1'),
      climbUp: parseFloat(a[sub + '/climb_up_speed'] ?? '1'),
      msg: textOf(child(node, 'granny_dead_msg')),
      name: a[sub + '/name'] ?? '',
    }
    agents[kind].sound = sets[agents[kind].set]?.sound
    if (kind === 'robot') lightning(agents[kind].set)
  }
  for (const [t, kind] of [
    [10, 'dog'],
    [104, 'demonpoodle'],
  ] as [number, string][]) {
    if (!cells.includes(t)) continue
    const ty = types[t]
    const a = ty?.attrs ?? {}
    agents[kind] = {
      set: ty?.extra?.['spawn/animator'] ?? '',
      walk: parseFloat(a['spawn/walk_speed'] ?? '1'),
      run: parseFloat(a['spawn/run_speed'] ?? '1'),
      climbDown: parseFloat(a['spawn/climb_down_speed'] ?? '1'),
      climbUp: parseFloat(a['spawn/climb_up_speed'] ?? '1'),
      msg: '',
      name: a['spawn/name'] ?? '',
    }
    agents[kind].sound = sets[agents[kind].set]?.sound
  }
  // the skeleton poodle (<106><spawn _class="SkeletonPoodle">): its init (0x408ed0) reads only the animator and sfx -- no speeds,
  // no name, no granny_dead_msg
  if (cells.includes(106)) {
    const set = types[106]?.extra?.['spawn/animator'] ?? ''
    agents.skeletonpoodle = { set, sound: sets[set]?.sound, walk: 0, climbDown: 0, climbUp: 0, msg: '', name: '' }
  }
  const imgs = new Map<string, Img>()
  await Promise.all(
    [...want].map(async ([k, r]) => {
      imgs.set(k, await image(r))
    }),
  )
  const music = parseInt(textOf(child(m, 'music')), 10) || 0,
    bonus = (parseInt(textOf(child(m, 'bonus')), 10) || 0) !== 0 // 0x479490
  return {
    data: {
      throwable,
      world,
      strings: Object.fromEntries((at(xml('strings.txt'), 'strings')?.kids ?? []).map(k => ['strings/' + k.tag, textOf(k)])),
      name: textOf(child(m, 'name')),
      cells,
      cellData,
      types,
      sets,
      tips,
      first,
      flags,
      bgAnims,
      tutorial: isTut,
      bonus,
      drmeow: soundList(child(skin, 'drmeow')),
      skinName,
      agents,
      skinSets,
      shine,
      animEffect,
    },
    imgs,
    music,
    bonus,
  }
}

function tipOf(k: XNode, want: Map<string, Recipe>): TipData {
  const rect = child(k, 'rect'),
    off = child(k, 'offset')
  const bm = child(k, 'bitmap')?.attrs.bitmap ?? '',
    al = child(k, 'alpha')?.attrs.bitmap
  const img = 'tipwin_' + base(bm)
  if (bm) want.set(img, al ? { b: bm, a: al } : { b: bm })
  const flag = (a: string) => (k.attrs[a] !== undefined ? (parseInt(k.attrs[a], 10) || 0) !== 0 : false)
  const d: TipData = {
    x: +k.attrs.x,
    y: +k.attrs.y,
    strings: [],
    arrows: [],
    img,
    rect: [+(rect?.attrs.x ?? 0), +(rect?.attrs.y ?? 0), +(rect?.attrs.w ?? 0), +(rect?.attrs.h ?? 0)],
    off: [+(off?.attrs.x ?? 0), +(off?.attrs.y ?? 0)],
    dynamic: flag('dynamic'),
    blocking: flag('blocking'),
    disabled: flag('disabled'),
    sound: child(k, 'soundfx')?.attrs.file,
  }
  for (const s of child(k, 'strings')?.kids ?? []) d.strings.push(s.text.replace(/\r/g, '').trim())
  for (const a of k.kids.filter(c => c.tag === 'arrow')) {
    const arrowArt = child(a, 'bitmap')
    if (!arrowArt?.attrs.bitmap) continue
    const key = base(arrowArt.attrs.bitmap).replace('.png', '').replace(/-/g, '_')
    want.set(key, { b: arrowArt.attrs.bitmap, a: arrowArt.attrs.alphamap })
    d.arrows.push({ x: +a.attrs.x, y: +a.attrs.y, img: key })
  }
  const vo = child(k, 'voiceover')
  if (vo?.attrs.file) d.voiceover = vo.attrs.file
  for (const f of ['candig', 'canmove', 'candirtrespawn', 'codenext', 'timer', 'enemiesmove'] as const) {
    const c = child(k, f)
    if (c) d[f] = textOf(c)
  }
  const tn = child(k, 'tilenext')
  if (tn) d.tilenext = { x: +tn.attrs.x, y: +tn.attrs.y, next: tn.attrs.next }
  return d
}

/** the HUD menu button's art and size, and the HUD height (for the in-game menu button) */
export async function hudButtonArt() {
  const b = at(xml('game.txt'), 'game/hud/button'),
    hb = at(xml('game.txt'), 'game/hud/bitmap')
  if (!b?.attrs.bitmap || !hb?.attrs.bitmap) return null
  const recipe = { b: b.attrs.bitmap, a: b.attrs.alphamap },
    im = await image(recipe),
    hud = await image({ b: hb.attrs.bitmap, a: hb.attrs.alphamap })
  return { recipe, w: im.w, h: im.h, hudH: hud.h }
}
