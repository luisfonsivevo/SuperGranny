/* The menus (MenuDialog, ui.txt), read from the game's XML: every page under /ui/pages, each child with a _class made into
   a widget by that class's init (the factory 0x428f80, the classes registered by 0x412c90). A child with a toggle attribute
   is made only when the app's toggle of that name is true when the pages are built (0x418580), and a widget whose init
   fails makes the whole build fail. The widgets keep their state between visits to their page, as in the original.
     UIBuffer            0x419960  height
     UIText              0x4199a0  font (required), text or usertext, x (the side it slides in from)
     UILink              0x419c80  UIText's, hilightfont and pushedfont (required), target, key
     UIBitmap            0x41a370  bitmap (required), width/height (default the bitmap's), xoff, yoff
     UIBitmapLink        0x41a4f0  UIBitmap's, target, hilight (required), key, usesounds ("true")
     UISlider            0x41adf0  underlay, overlay, setting, checksound, left, right
     UIMusic             0x41b2d0  file, loop ("true", any case)
     UILevelPreviewPane  0x41b360  titlefont and subtitlefont (required), callback
   (UIHighscoreEntry and UILevelSelector are registered but no page uses them.) */
import { bytes, has, type Recipe } from './archive.ts'
import { node, val } from './db.ts'
import { child, textOf, type XNode } from './xml.ts'
import { artKey } from './assetmap.ts'
import { familyOf } from './bitmapFonts.ts'

/* ---- fonts (FUN_00426ea0): a font node's bitmap and its .fm metrics ---- */
export type Font = { family: string; h: number; w: number[] }
const fontCache = new Map<string, Font>()
export function fontOf(n: XNode | null): Font | null {
  const bm = child(n, 'bitmap')?.attrs.bitmap?.toLowerCase()
  if (!bm || !has(bm)) return null
  let f = fontCache.get(bm)
  if (!f) {
    const fm = new TextDecoder('windows-1252').decode(bytes(n!.attrs.metrics ?? textOf(child(n, 'metrics'))))
    const ty = parseInt(/<tilesy>(\d+)/.exec(fm)![1], 10)
    // a table of 96 advances, zeroed, each <l> setting entry c to ftol(w)
    const w = new Array<number>(96).fill(0)
    for (const m of fm.matchAll(/<l\s+c="(\d+)"\s+w="([^"]+)"/g)) w[+m[1]] = Math.trunc(parseFloat(m[2]))
    f = { family: familyOf(bm), h: Math.trunc(imageSize(bm).h / ty), w }
    fontCache.set(bm, f)
  }
  return f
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

/** an image node (FUN_004267b0): its bitmap and alphamap, as attributes or child text */
export type Art = { key: string; w: number; h: number }
export function artOf(n: XNode | null | undefined): Art | null {
  const b = val(n, 'bitmap')
  if (!b || !has(b)) return null
  const a = val(n, 'alphamap')
  const r: Recipe = a && has(a) ? { b, a } : { b }
  const s = imageSize(b)
  return { key: artKey(r, s), w: s.w, h: s.h }
}

const int = (s: string | undefined) => (s === undefined ? 0 : parseInt(s, 10) || 0)
/** an attribute the init reads through FUN_00409410: missing reads as empty */
const str = (n: XNode, k: string) => val(n, k) ?? ''

type TextBase = {
  font: Font
  text: string
  user: boolean // +0x30: text is the name of a usertext
  dir: number // +0x20: x="-1" / "1"
  // run time: shown (+0x18), slide offset (+0x1c)
  on: boolean
  off: number
}
export type TextWidget = TextBase & { cls: 'UIText' }
export type LinkWidget = TextBase & {
  cls: 'UILink'
  hilight: Font
  pushed: Font
  target: string
  key: number // +0x4c, -1 without one
  over: boolean // +0x54: the mouse is over it
  down: boolean // +0x55: the mouse button was down over it
}
type BitmapBase = {
  art: Art
  w: number // +0x14
  h: number // +0x18: also its height in the page
  xoff: number
  yoff: number
  on: boolean // +0x1c
}
export type BitmapWidget = BitmapBase & { cls: 'UIBitmap' }
export type BitmapLinkWidget = BitmapBase & {
  cls: 'UIBitmapLink'
  hilight: Art
  target: string
  key: number
  sounds: boolean // +0x29
  over: boolean // +0x28
}
export type SliderWidget = {
  cls: 'UISlider'
  under: Art
  over: Art
  setting: string
  check: string | null
  left: string
  right: string
  on: boolean // +0x11
  v: number // +0x14
  last: number // +0x44: the value the check sound last played for
  reread: boolean // +0x20
  mute: boolean // +0x2d: no check sound for the next change (set when shown)
  hover: boolean // +0x10
  drag: boolean // +0x2c
}
export type Widget =
  | { cls: 'UIBuffer'; height: number }
  | TextWidget
  | LinkWidget
  | BitmapWidget
  | BitmapLinkWidget
  | SliderWidget
  | { cls: 'UIMusic'; file: string; loop: boolean }
  | { cls: 'UILevelPreviewPane'; title: Font; subtitle: Font; callback: string; on: boolean; map: string | null }

function textWidget(n: XNode): TextBase | null {
  const font = fontOf(child(n, 'font'))
  if (!font) return null
  const t = n.attrs.text !== undefined ? { text: n.attrs.text, user: false } : { text: str(n, 'usertext'), user: true }
  return { font, ...t, dir: int(str(n, 'x')), on: false, off: 0 }
}
function bitmapWidget(n: XNode): BitmapBase | null {
  const art = artOf(n)
  if (!art) return null
  return {
    art,
    w: n.attrs.width !== undefined ? int(n.attrs.width) : art.w,
    h: n.attrs.height !== undefined ? int(n.attrs.height) : art.h,
    xoff: int(n.attrs.xoff),
    yoff: int(n.attrs.yoff),
    on: false,
  }
}

function make(n: XNode): Widget | null {
  switch (n.attrs._class) {
    case 'UIBuffer':
      return { cls: 'UIBuffer', height: int(str(n, 'height')) }
    case 'UIText': {
      const t = textWidget(n)
      return t && { ...t, cls: 'UIText' }
    }
    case 'UILink': {
      const t = textWidget(n)
      const hilight = fontOf(child(n, 'hilightfont')),
        pushed = fontOf(child(n, 'pushedfont'))
      if (!t || !hilight || !pushed) return null
      const key = n.attrs.key !== undefined ? int(n.attrs.key) : -1
      return { ...t, cls: 'UILink', hilight, pushed, target: str(n, 'target'), key, over: false, down: false }
    }
    case 'UIBitmap': {
      const b = bitmapWidget(n)
      return b && { ...b, cls: 'UIBitmap' }
    }
    case 'UIBitmapLink': {
      const b = bitmapWidget(n)
      const hilight = artOf(child(n, 'hilight'))
      if (!b || !hilight) return null
      const key = n.attrs.key !== undefined ? int(n.attrs.key) : -1
      const sounds = n.attrs.usesounds === undefined || n.attrs.usesounds === 'true'
      return { ...b, cls: 'UIBitmapLink', hilight, target: str(n, 'target'), key, sounds, over: false }
    }
    case 'UISlider': {
      const under = artOf(child(n, 'underlay')),
        over = artOf(child(n, 'overlay'))
      if (!under || !over) return null
      return {
        cls: 'UISlider',
        under,
        over,
        setting: str(n, 'setting'),
        check: child(n, 'checksound')?.attrs.file ?? null,
        left: str(n, 'left'),
        right: str(n, 'right'),
        on: false,
        v: 0,
        last: 0,
        reread: true,
        mute: false,
        hover: false,
        drag: false,
      }
    }
    case 'UIMusic':
      return { cls: 'UIMusic', file: str(n, 'file'), loop: str(n, 'loop').toLowerCase() === 'true' }
    case 'UILevelPreviewPane': {
      const title = fontOf(child(n, 'titlefont')),
        subtitle = fontOf(child(n, 'subtitlefont'))
      if (!title || !subtitle) return null
      return { cls: 'UILevelPreviewPane', title, subtitle, callback: str(n, 'callback'), on: false, map: null }
    }
  }
  return null
}

export const pages = new Map<string, Widget[]>()
/** 0x418580: every page's widgets, a child with a toggle only when that toggle is true; false when a widget fails */
export function buildPages(toggle: (name: string) => boolean): boolean {
  pages.clear()
  for (const p of node('ui/pages')?.kids ?? []) {
    const list: Widget[] = []
    for (const c of p.kids) {
      if (c.attrs.toggle !== undefined && !toggle(c.attrs.toggle)) continue
      const w = make(c)
      if (!w) return false
      list.push(w)
    }
    pages.set(p.tag, list)
  }
  resetLinks()
  return true
}

/* (not in the game: as SG3's port has it) "Reset to Defaults" on the options pages, a line of its own above their way back,
   coming in from the other side. It takes the place of the 20 px gap there: a line more would run the page off the screen. */
function resetLinks() {
  const add = (page: string, beside: string) => {
    const l = pages.get(page)
    const i = l?.findIndex(w => w.cls === 'UILink' && w.target === beside) ?? -1
    if (!l || i < 1 || l[i - 1].cls !== 'UIBuffer') return
    const back = l[i] as LinkWidget
    l[i - 1] = { ...back, text: 'Reset to Defaults', user: false, target: 'reset_volume', key: -1, dir: -back.dir || 1 }
  }
  add('options', '/mainmenu')
  add('ingame_options', '/ingame')
}
