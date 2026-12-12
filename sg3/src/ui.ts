/* The menus, read from the game's XML at run time: every page under /ui/pages (and the cutscene pages, /ui_cutscenes/
   pages_cutscenes, which extend it), each child with a _class made into a widget by that class's init, the fonts the
   widgets use (their .fm metrics), and the art they show (registered with assetmap, loaded before the menus render).
     UIObject      0x45a6b0  xoff, yoff, help_line, visible, absolute
     UIBuffer      0x45a7e0  height
     UIText        0x45a840  font (required), text or usertext, fadeintime/fadeouttime/fadeduration, x (slide), left/right_align
     UILink        0x45b4f0  + hilightfont, pushedfont, target, key
     UIBitmap      0x45b800  bitmap (required: without it the widget is not made), width/height (default the bitmap's), fades,
                             alpha, tip
     UIBitmapLink  0x45ba30  UIBitmap's, target, hilight (required); no bitmap: its size is the hilight's; key, usesounds,
                             is_button
     UISlider      0x45bc20  underlay, overlay, setting, checksound, left, right
     UIMusic       0x45c0c0  file, loop
     UIInputText   0x45d110  font, length, target, uppercase
     UIPath        0x45e9e0  world_map/<map_name>/marks/<n>/mark and .../shops/<n>/mark: level marks centred on (x, y)
   A widget whose init fails is dropped (0x47f7e0). */
import { bytes, has, type Recipe } from './archive.ts'
import { node, val } from './db.ts'
import { child, textOf, type XNode } from './xml.ts'
import { artKey, artSize } from './assetmap.ts'
import type { FontMetrics, FontName, Item } from './types.ts'
import { familyOf } from './bitmapFonts.ts'

/* ---- fonts: each <font> node's, by its bitmap; metrics from the .fm (advances) and the bitmap (height / tilesy) ---- */
export const fonts = {} as Record<FontName, FontMetrics>
/** game.txt <hud><factory_font> (IngameHud +0x14): the bonus level's clock */
export const hudFont = (): FontName => fontOf(node('game/hud/factory_font'))!
/** game.txt <hud><font> (IngameHud +0xc): the HUD's words, and a blocking tip's "press any key" */
export const hudTextFont = (): FontName => fontOf(node('game/hud/font'))!
/** /skin/text/font (the Game's +4, 0x40b780): the level's words */
export const textFont = (): FontName => fontOf(node('skin/text/font'))!
/** /skin/tooltip/font: the map's tooltips */
export const tooltipFont = (): FontName => fontOf(node('skin/tooltip/font'))!
/** a <font> node's font (its metrics read once) */
export function fontOf(n: XNode | null | undefined): FontName | null {
  const b = child(n, 'bitmap')
  const bm = b?.attrs.bitmap?.toLowerCase()
  const f = bm
  if (!f) return null
  if (!fonts[f]) {
    const fm = new TextDecoder('windows-1252').decode(bytes(n!.attrs.metrics ?? textOf(child(n, 'metrics'))))
    const ty = parseInt(/<tilesy>(\d+)/.exec(fm)![1], 10)
    // Font::Load (0x47f930): a table of 96 advances, zeroed, each <l> setting entry c to ftol(w)
    const w = new Array<number>(96).fill(0)
    for (const m of fm.matchAll(/<l\s+c="(\d+)"\s+w="([^"]+)"/g)) w[+m[1]] = Math.trunc(parseFloat(m[2]))
    fonts[f] = { family: familyOf(bm!), h: Math.trunc(imageSize(bm!).h / ty), w }
  }
  return f
}
/** the web font of a font node's bitmap (bitmapFonts.ts names each after its bitmap's file) */
const faceOf = (n: XNode | null) => {
  const bm = child(n, 'bitmap')?.attrs.bitmap
  return bm ? familyOf(bm.toLowerCase()) : null
}

/** the JPEG markers its size is looked for among: a start of frame is one of Sof0..Sof15 that is not one of the others */
enum JpegMarker {
  Sof0 = 0xc0,
  Dht = 0xc4,
  Jpg = 0xc8,
  Dac = 0xcc,
  Sof15 = 0xcf,
}

/** a PNG's or JPEG's size, from its header */
export function imageSize(path: string): { w: number; h: number } {
  const b = bytes(path)
  if (b[0] === 0x89 && b[1] === 0x50)
    return {
      w: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0,
      h: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0,
    }
  for (let i = 2; i < b.length;) {
    if (b[i] !== 0xff) {
      i++
      continue
    }
    const m = b[i + 1],
      len = (b[i + 2] << 8) | b[i + 3]
    if (m >= JpegMarker.Sof0 && m <= JpegMarker.Sof15 && m !== JpegMarker.Dht && m !== JpegMarker.Jpg && m !== JpegMarker.Dac)
      return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] }
    i += 2 + len
  }
  throw new Error('no image size: ' + path)
}

/** the art of a node (0x47ee80): its bitmap and alphamap, as attributes or child text */
export function artOf(n: XNode | null | undefined): { key: string; w: number; h: number } | null {
  const b = val(n, 'bitmap')
  if (!b) return null
  const a = val(n, 'alphamap')
  const r: Recipe = a && has(a) ? { b, a } : { b }
  const s = imageSize(b)
  return { key: artKey(r, s), w: s.w, h: s.h }
}

const int = (s: string | undefined, d = 0) => (s === undefined ? d : parseInt(s, 10) || 0)
const num = (s: string | undefined, d: number) => (s === undefined ? d : parseFloat(s))
/** 0x479490: a boolean is its number */
const bool = (s: string | undefined) => int(s) !== 0

function base(tag: string, cls: Item['cls'], n: XNode): Item {
  return {
    tag,
    cls,
    dir: 0,
    font: null,
    text: null,
    usertext: null,
    target: null,
    xoff: int(n.attrs.xoff),
    yoff: int(n.attrs.yoff),
    help: bool(n.attrs.help_line),
    abs: bool(n.attrs.absolute),
    visible: n.attrs.visible ?? null,
    toggle: n.attrs.toggle ?? null,
    length: null,
    height: 0,
  }
}

/* -1 = the default fade times (DAT_004c47c8) */
const fades = (it: Item, n: XNode) => {
  if (n.attrs.fadeintime !== undefined) it.fi = num(n.attrs.fadeintime, 0)
  if (n.attrs.fadeduration !== undefined) it.fd = num(n.attrs.fadeduration, 0)
  if (n.attrs.fadeouttime !== undefined) it.fo = num(n.attrs.fadeouttime, 0)
}

function text(it: Item, n: XNode): Item | null {
  const f = fontOf(child(n, 'font'))
  if (!f) return null
  it.font = f
  if (n.attrs.text !== undefined) it.text = n.attrs.text
  else it.usertext = n.attrs.usertext ?? ''
  fades(it, n)
  it.dir = int(n.attrs.x)
  if (int(n.attrs.left_align) > 0) it.al = 'l'
  if (int(n.attrs.right_align) > 0) it.al = 'r'
  if (int(n.attrs.wrap_width) > 0) it.wrap = int(n.attrs.wrap_width)
  return it
}

function bitmap(it: Item, n: XNode): boolean {
  const a = artOf(n)
  if (a) it.bitmap = a.key
  it.w = n.attrs.width !== undefined ? int(n.attrs.width) : a ? a.w : -1
  it.height = n.attrs.height !== undefined ? int(n.attrs.height) : a ? a.h : -1 // the layout's advance
  it.h = a ? a.h : it.height // the hover test uses the image's own size (0x465c90 / 0x465fa0: +0x58 / +0x80 width, height)
  fades(it, n)
  if (n.attrs.alpha !== undefined) it.alpha = n.attrs.alpha
  if (n.attrs.tip !== undefined) it.tip = n.attrs.tip
  return !!a
}

function widget(tag: string, n: XNode, out: Item[]) {
  const cls = n.attrs._class
  switch (cls) {
    case 'UIBuffer': {
      const it = base(tag, cls, n)
      it.height = int(n.attrs.height)
      out.push(it)
      return
    }
    case 'UIHelpLine':
      out.push(base(tag, cls, n))
      return
    case 'UIText': {
      const it = text(base(tag, cls, n), n)
      if (it) out.push(it)
      return
    }
    case 'UILink': {
      const it = text(base(tag, cls, n), n)
      if (!it) return
      // 0x45b4f0: a link fails its init without a hilightfont and a pushedfont; 0x465aa0 draws with the hilightfont while the
      // mouse is over it, the pushedfont while the button is also down
      const hilight = faceOf(child(n, 'hilightfont')),
        pushed = faceOf(child(n, 'pushedfont'))
      if (!hilight || !pushed) return
      it.linkFaces = { hilight, pushed }
      it.target = n.attrs.target ?? ''
      if (n.attrs.key !== undefined) it.key = int(n.attrs.key)
      out.push(it)
      return
    }
    case 'UIBitmap': {
      const it = base(tag, cls, n)
      if (!bitmap(it, n)) return
      if (n.attrs.target !== undefined) it.target = n.attrs.target
      out.push(it)
      return
    }
    case 'UIBitmapLink':
    case 'UITableButton': {
      const it = base(tag, 'UIBitmapLink', n)
      const ok = bitmap(it, n)
      it.target = n.attrs.target ?? ''
      const hi = artOf(child(n, 'hilight'))
      if (!hi) return
      it.hi = hi.key
      if (!ok) {
        it.w = hi.w
        it.height = it.h = hi.h
      }
      if (n.attrs.key !== undefined) it.key = int(n.attrs.key)
      it.usesounds = n.attrs.usesounds === undefined ? true : bool(n.attrs.usesounds)
      if (n.attrs.is_button !== undefined) {
        it.isButton = int(n.attrs.is_button) !== 0
        it.oneFlower = int(n.attrs.is_button) === 2
      } // +0x76, +0x20 (0x45ba30)
      out.push(it)
      return
    }
    case 'UISlider': {
      const it = base(tag, cls, n)
      const u = artOf(child(n, 'underlay')),
        o = artOf(child(n, 'overlay'))
      if (!u || !o) return
      it.under = u.key
      it.over = o.key
      it.w = u.w
      it.height = it.h = u.h
      it.setting = n.attrs.setting ?? ''
      it.checksound = child(n, 'checksound')?.attrs.file ?? null
      it.left = n.attrs.left ?? ''
      it.right = n.attrs.right ?? ''
      out.push(it)
      return
    }
    case 'UIMusic': {
      const it = base(tag, cls, n)
      it.file = n.attrs.file ?? ''
      it.loop = bool(n.attrs.loop) || n.attrs.loop === 'true'
      out.push(it)
      return
    }
    case 'UIVoice': {
      const it = base(tag, cls, n)
      it.file = child(n, 'sound')?.attrs.file ?? ''
      if (n.attrs.max_music_volume !== undefined) it.maxMusic = int(n.attrs.max_music_volume)
      out.push(it)
      return
    }
    case 'UIInputText': {
      const it = base(tag, cls, n)
      it.font = fontOf(child(n, 'font'))
      if (n.attrs.length !== undefined) it.length = n.attrs.length
      if (n.attrs.target !== undefined) it.target = n.attrs.target
      it.uppercase = bool(n.attrs.uppercase)
      out.push(it)
      return
    }
    case 'UIPath': {
      // the level marks and the shops of the map, centred on their points
      const map = n.attrs.map_name ?? ''
      const mark = (pt: XNode, m: XNode | null, shop: boolean) => {
        if (!m) return
        const it = base('mark', 'UILevelMark', m)
        const a = artOf(m)
        if (!a) return
        it.bitmap = a.key
        it.w = a.w
        it.h = a.h
        it.abs = true
        it.xoff = int(pt.attrs.x) - (a.w >> 1)
        it.yoff = int(pt.attrs.y) - (a.h >> 1)
        it.hi = artOf(child(m, 'hilight'))?.key
        it.cur = artOf(child(m, 'unlocked'))?.key
        it.done = artOf(child(m, 'completed'))?.key
        it.mark = int(m.attrs.level_number)
        it.hidden = bool(m.attrs.hidden)
        it.target = m.attrs.target ?? ''
        if (shop) it.unlockedBy = int(pt.attrs.unlocked_by)
        out.push(it)
      }
      for (const pt of node(`world_map/${map}/marks`)?.kids ?? []) mark(pt, child(pt, 'mark'), false)
      for (const pt of node(`world_map/${map}/shops`)?.kids ?? []) mark(pt, child(pt, 'mark'), true)
      return
    }
    case 'UIGate': {
      const it = base(tag, cls, n)
      const sheet = artOf(child(child(n, 'art'), 'bitmap'))
      if (!sheet) return
      const fr = (i: number) =>
        artKey(
          {
            ...recipeOf(child(child(n, 'art'), 'bitmap')!),
            crop: [(i % (sheet.w >> 5)) * 32, Math.trunc(i / (sheet.w >> 5)) * 32, 32, 32],
          },
          { w: 32, h: 32 },
        )
      const anims: Record<string, number[]> = {},
        durs: Record<string, number[]> = {}
      for (const k of child(n, 'animations')?.kids ?? []) {
        const parts = textOf(k).split(/\s+/).filter(Boolean)
        anims[k.tag] = parts.map(s => int(s.split(':')[0]))
        durs[k.tag] = parts.map(s => num(s.split(':')[1], 1))
      }
      it.frames = {
        closed: (anims.closed ?? [0]).map(fr),
        opening: (anims.opening ?? []).map(fr),
        opened: (anims.opened ?? [0]).map(fr),
        openingDur: durs.opening ?? [],
      }
      it.bitmap = it.frames.closed[0]
      it.w = 32
      it.h = 32
      it.target = n.attrs.target ?? ''
      it.unlocksFrom = int(n.attrs.unlocks_from)
      it.unlocks = int(n.attrs.unlocks)
      out.push(it)
      return
    }
    case 'UIGranny': {
      const it = base(tag, cls, n)
      it.animator = child(n, 'animator')
      out.push(it)
      return
    }
    case 'UIMedalParticles':
    case 'UISceneParticles':
    case 'UIPreviewGranny': {
      const it = base(tag, cls, n)
      const a = artOf(n)
      if (a) {
        it.bitmap = a.key
        it.w = a.w
        it.h = a.h
      }
      out.push(it)
      return
    }
    default:
      return // classes no page of this port shows (the editor's tables and panes)
  }
}

function recipeOf(n: XNode): Recipe {
  const b = val(n, 'bitmap')!,
    a = val(n, 'alphamap')
  return a && has(a) ? { b, a } : { b }
}

export const pages: Record<string, Item[]> = {}
/** reads every page; called once the archive is open */
export function buildPages() {
  const lists = [node('ui/pages'), node('ui_cutscenes/pages_cutscenes')]
  for (const l of lists)
    for (const p of l?.kids ?? []) {
      if (pages[p.tag]) continue
      const out: Item[] = []
      for (const w of p.kids) widget(w.tag, w, out)
      pages[p.tag] = out
    }
  pages.level = []
  // the first run's windowed/fullscreen question is left out: fullscreen is the options page's toggle
  delete pages.ask_fullscreen
  // the port's "Reset to Defaults" (not in the game): beside the options pages' View Credits / Back, on the same line
  const reset = (page: string, beside: string, move: number, x: number) => {
    const l = pages[page],
      i = l.findIndex(it => it.cls === 'UILink' && it.target === beside)
    l[i] = { ...l[i], xoff: move }
    l.splice(i + 1, 0, {
      ...l[i],
      tag: 'reset',
      text: 'Reset to Defaults',
      usertext: null,
      target: 'reset_volume',
      key: undefined,
      dir: -l[i].dir || 1,
      xoff: x,
      yoff: -fonts[l[i].font!].h,
      adv: 0,
    })
  }
  reset('options', '/credits', -150, 140)
  reset('ingame_options', 'back', -150, 90)
}

/** A page with a UIInputText: its KeyboardInput (0x43a610) is put at the front of the app's key listeners as an exclusive one,
    and the key dispatch (0x481ad0) stops there, so the page's own keys (Enter/Space on the selection, the arrows, Escape) do
    not run; Enter confirms through the text input itself (0x43a4d0), and every other char is typed, space included. */
export const takesKeyboard = (page: string) => !!pages[page]?.some(it => it.cls === 'UIInputText')

/** /ui/flower: the selection marker of every menu */
export const flower = () => artOf(node('ui/flower'))!
/** /skin/tooltip/back: the level window behind a mark's tooltip */
export const tooltipBack = () => artOf(child(node('skin/tooltip'), 'back'))!
export { artSize }

/** app.txt <mouse>: a cell of its <image> per cursor, with the hot spot */
export function cursorArt() {
  const m = node('application/mouse'),
    img = child(m, 'image')!
  const cell = (tag: string) => {
    const c = child(m, tag)!.attrs
    const r: Recipe = { ...recipeOf(img), crop: [int(c.x), int(c.y), int(c.w), int(c.h)] }
    return { key: artKey(r, { w: int(c.w), h: int(c.h) }), px: int(c.px), py: int(c.py) }
  }
  return { arrow: cell('arrow'), hand: cell('hand') }
}
/** game.txt <upsell><loadscreen>: its image and background */
export function upsellArt() {
  const ls = node('game/upsell/loadscreen')
  return { image: artOf(child(ls, 'image'))!, background: artOf(child(ls, 'background'))! }
}
/** registers the art the menu chrome uses besides the pages' own */
/** a tip's template window art (its <bitmap> and <alpha>, merged in by _extends) */
export const tipWindowArt = (n: XNode) =>
  artOf({
    tag: 'b',
    attrs: { bitmap: child(n, 'bitmap')?.attrs.bitmap ?? '', alphamap: child(n, 'alpha')?.attrs.bitmap ?? '' },
    kids: [],
    text: '',
    parent: null,
  })
export function buildChrome() {
  fontOf(node('tiles/82/font')) // the cat gate's count
  hudFont()
  hudTextFont()
  textFont()
  tooltipFont()
  flower()
  tooltipBack()
  cursorArt()
  upsellArt()
  for (const t of node('tips/tips')?.kids ?? []) tipWindowArt(t)
}
