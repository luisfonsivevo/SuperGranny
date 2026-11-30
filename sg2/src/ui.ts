/* The menus (MenuDialog, ui.txt; with the cutscene pages of cutscenes.txt), read from the game's XML: every page under the
   dialog's pages node, each child with a _class made into a widget by that class's init (the factory 0x457f50, the classes
   registered by 0x432410). A child with a toggle attribute is made only when the app's toggle of that name is true when
   the pages are built (0x43b7e0), and a widget whose init fails makes the whole build fail. Each widget adds itself to the
   page (slot 13; a UILevelPreviewPane adds its four parts after itself). The widgets keep their state between visits to
   their page, as in the original.
   Most widgets have SG2's layout fields: xoff/yoff (+0x18/+0x1c), help_line (+0xc: drawn on the row the last UIHelpLine
   started) and visible (+0xd/+0x10: drawn only while that toggle is true, slot 12 0x43c600).
     UIBuffer            0x43c630  height
     UIText              0x43c680  font (required), text or usertext, x (the side it slides in from), xoff, yoff,
                                   help_line, visible
     UILink              0x43da90  UIText's, hilightfont and pushedfont (required), target, key
     UIInputText         0x440b80  UIText's, length (default 20): the text typed (shown: emptied)
     UIBitmap            0x43e1a0  bitmap (required), width/height (default the bitmap's), xoff, yoff, fadeintime,
                                   fadeduration, help_line
     UIBitmapLink        0x43e430  UIBitmap's, target, hilight (required), key, usesounds ("true")
     UISlider            0x43f2d0  underlay, overlay, setting, checksound, left, right
     UIMusic             0x43f760  file, loop ("true", any case)
     UIVoice             0x43f7f0  sound: played when its page shows, stopped when it goes
     UIHelpLine          (no init) starts a row: the widgets after it with help_line="1" go on it
     UILevelPreviewPane  0x43f860  titlefont and subtitlefont (required), callback, xoff, yoff, help_line, and its parts
                                   decr (xoff - 120), incr (xoff + 120), level_name and sld (xoff), made from its children
   (UIFramedInputText, UITable and UITableButton belong to the level editor and the custom adventures, which this port
   leaves out, as the SG3 port does: they are not made. UIHighscoreEntry and UILevelSelector are registered but no page
   uses them.) */
import { bytes, has, type Recipe } from './archive.ts'
import { val } from './db.ts'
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
/** 0x4513a0: a boolean attribute is true when it reads as a non-zero number and is not "false" ("true" reads as false) */
const bool = (s: string | undefined) => s !== undefined && int(s) !== 0 && s.toLowerCase() !== 'false'
/** a float attribute (0x451370: atof) */
const float = (s: string | undefined) => (s === undefined ? 0 : Math.fround(parseFloat(s) || 0))
/** an attribute the init reads through FUN_00409410: missing reads as empty */
const str = (n: XNode, k: string) => val(n, k) ?? ''

/** the fields every SG2 widget has (UIObject): +0xc help_line, +0xd/+0x10 visible, +0x18 xoff, +0x1c yoff */
type Base = { help: boolean; visible: string | null; xoff: number; yoff: number }
type TextBase = Base & {
  font: Font
  text: string
  user: boolean // +0x44: text is the name of a usertext
  dir: number // +0x34: x="-1" / "1"
  // run time: shown (+0x2c), x (+0x30: slides in from the side, then sits at xoff)
  on: boolean
  off: number
  /** (the port's) drawn on the line of the widget before it, not a line of its own */
  sameRow?: boolean
}
export type TextWidget = TextBase & { cls: 'UIText' }
export type LinkWidget = TextBase & {
  cls: 'UILink'
  hilight: Font
  pushed: Font
  target: string
  key: number // +0x64, -1 without one
  over: boolean // +0x6c: the mouse is over it
  down: boolean // +0x6d: the mouse button was down over it
}
export type InputWidget = TextBase & {
  cls: 'UIInputText'
  length: number // its listener's +0x14: the most chars it takes
}
type BitmapBase = Base & {
  art: Art
  w: number // +0x2c
  h: number // +0x30: also its height in the page
  fade: number // +0x20: the ticks before it shows (fadeintime; -1 without one), counting down while it is drawn
  dur: number // +0x24: fadeduration
  left: number // +0x28: the fade's ticks left once it shows
  on: boolean // +0x34
}
export type BitmapWidget = BitmapBase & { cls: 'UIBitmap' }
export type BitmapLinkWidget = BitmapBase & {
  cls: 'UIBitmapLink'
  hilight: Art
  target: string
  key: number
  sounds: boolean // +0x45
  over: boolean // +0x44
}
export type SliderWidget = Base & {
  cls: 'UISlider'
  under: Art
  over: Art
  setting: string
  check: string | null
  left: string
  right: string
  on: boolean // +0x29
  v: number // +0x2c
  last: number // +0x5c: the value the check sound last played for
  reread: boolean // +0x38
  mute: boolean // +0x45: no check sound for the next change (set when shown)
  hover: boolean // +0x28
  drag: boolean // +0x44
  goLeft: boolean // +0x60: Left was pressed while it was the selection (sent at the next draw)
  goRight: boolean // +0x61
}
export type PreviewWidget = Base & {
  cls: 'UILevelPreviewPane'
  title: Font
  subtitle: Font
  callback: string
  on: boolean // +0x4c
  map: string | null
  level: number // +0x3c
}
export type Widget =
  | { cls: 'UIBuffer'; height: number; help: false; visible: null; xoff: 0; yoff: 0 }
  | { cls: 'UIHelpLine'; help: false; visible: null; xoff: 0; yoff: 0 }
  | TextWidget
  | LinkWidget
  | InputWidget
  | BitmapWidget
  | BitmapLinkWidget
  | SliderWidget
  | { cls: 'UIMusic'; file: string; loop: boolean; help: false; visible: null; xoff: 0; yoff: 0 }
  | { cls: 'UIVoice'; sound: XNode | null; help: false; visible: null; xoff: 0; yoff: 0 }
  | PreviewWidget

const noBase = { help: false, visible: null, xoff: 0, yoff: 0 } as const
/** xoff, yoff, help_line and visible, as the inits read them */
function base(n: XNode, visible = true): Base {
  return {
    help: bool(n.attrs.help_line),
    visible: visible ? (n.attrs.visible ?? null) : null,
    xoff: int(n.attrs.xoff),
    yoff: int(n.attrs.yoff),
  }
}

function textWidget(n: XNode): TextBase | null {
  const font = fontOf(child(n, 'font'))
  if (!font) return null
  const t = n.attrs.text !== undefined ? { text: n.attrs.text, user: false } : { text: str(n, 'usertext'), user: true }
  return { ...base(n), font, ...t, dir: int(n.attrs.x), on: false, off: 0 }
}
function bitmapWidget(n: XNode): BitmapBase | null {
  const art = artOf(n)
  if (!art) return null
  const dur = n.attrs.fadeduration !== undefined ? float(n.attrs.fadeduration) : 0
  return {
    ...base(n, false),
    art,
    w: n.attrs.width !== undefined ? int(n.attrs.width) : art.w,
    h: n.attrs.height !== undefined ? int(n.attrs.height) : art.h,
    fade: n.attrs.fadeintime !== undefined ? float(n.attrs.fadeintime) : -1,
    dur,
    left: dur,
    on: false,
  }
}
function slider(n: XNode): SliderWidget | null {
  const under = artOf(child(n, 'underlay')),
    over = artOf(child(n, 'overlay'))
  if (!under || !over) return null
  return {
    cls: 'UISlider',
    help: false,
    visible: null,
    xoff: 0,
    yoff: 0,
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
    goLeft: false,
    goRight: false,
  }
}

/** a widget and, for a UILevelPreviewPane, its parts after it (slot 13); null when an init fails */
function make(n: XNode): Widget[] | null {
  const one = (w: Widget | null) => (w ? [w] : null)
  switch (n.attrs._class) {
    case 'UIBuffer':
      return [{ cls: 'UIBuffer', ...noBase, height: int(str(n, 'height')) }]
    case 'UIHelpLine':
      return [{ cls: 'UIHelpLine', ...noBase }]
    case 'UITable':
    case 'UITableButton':
    case 'UIFramedInputText':
      return [] // the level editor's and the custom adventures' widgets: no page of this port shows them (as in SG3's)
    case 'UIText': {
      const t = textWidget(n)
      return one(t && { ...t, cls: 'UIText' })
    }
    case 'UILink': {
      const t = textWidget(n)
      const hilight = fontOf(child(n, 'hilightfont')),
        pushed = fontOf(child(n, 'pushedfont'))
      if (!t || !hilight || !pushed) return null
      const key = n.attrs.key !== undefined ? int(n.attrs.key) : -1
      return [{ ...t, cls: 'UILink', hilight, pushed, target: str(n, 'target'), key, over: false, down: false }]
    }
    case 'UIInputText': {
      const t = textWidget(n)
      if (!t) return null
      return [{ ...t, cls: 'UIInputText', user: false, length: n.attrs.length !== undefined ? int(n.attrs.length) : 20 }]
    }
    case 'UIBitmap': {
      const b = bitmapWidget(n)
      return one(b && { ...b, cls: 'UIBitmap' })
    }
    case 'UIBitmapLink': {
      const b = bitmapWidget(n)
      const hilight = artOf(child(n, 'hilight'))
      if (!b || !hilight) return null
      const key = n.attrs.key !== undefined ? int(n.attrs.key) : -1
      const sounds = n.attrs.usesounds === undefined || n.attrs.usesounds.toLowerCase() === 'true'
      return [{ ...b, cls: 'UIBitmapLink', hilight, target: str(n, 'target'), key, sounds, over: false }]
    }
    case 'UISlider':
      return one(slider(n))
    case 'UIMusic':
      return [{ cls: 'UIMusic', ...noBase, file: str(n, 'file'), loop: str(n, 'loop').toLowerCase() === 'true' }]
    case 'UIVoice':
      return [{ cls: 'UIVoice', ...noBase, sound: child(n, 'sound') }]
    case 'UILevelPreviewPane': {
      const title = fontOf(child(n, 'titlefont')),
        subtitle = fontOf(child(n, 'subtitlefont'))
      const b = base(n, false)
      const part = (k: string) => {
        const c = child(n, k)
        return c ? (make(c)?.[0] ?? null) : null
      }
      const decr = part('decr'),
        incr = part('incr'),
        name = part('level_name'),
        sld = part('sld')
      if (!decr || !incr || !name || !sld || !title || !subtitle) return null
      // the parts' places (0x43f860): the name and the slider at the pane's xoff, the buttons 120 to each side
      const at = (w: Widget, x: number, y?: number) => {
        ;(w as Base).xoff = x
        if (y !== undefined) (w as Base).yoff = y
      }
      at(name, b.xoff)
      at(sld, b.xoff)
      at(decr, b.xoff - 0x78, 0)
      at(incr, b.xoff + 0x78, 0)
      const pane: PreviewWidget = {
        ...b,
        cls: 'UILevelPreviewPane',
        title,
        subtitle,
        callback: str(n, 'callback'),
        on: false,
        map: null,
        level: -1,
      }
      return [pane, name, decr, incr, sld]
    }
  }
  return null
}

export const pages = new Map<string, Widget[]>()
/** 0x43b7e0: every page of the dialog's <pages_cutscenes> (which extends /ui/pages: the menus, then the cutscenes), a
    child with a toggle only when that toggle is true; false when a widget fails */
export function buildPages(root: XNode | null, toggle: (name: string) => boolean): boolean {
  pages.clear()
  for (const p of root?.kids ?? []) {
    const list: Widget[] = []
    for (const c of p.kids) {
      if (c.attrs.toggle !== undefined && !toggle(c.attrs.toggle)) continue
      const w = make(c)
      if (!w) return false
      list.push(...w)
    }
    pages.set(p.tag, list)
  }
  resetLinks()
  return true
}

/* (not in the game: as SG3's port has it) "Reset to Defaults" on the options pages, a line of its own above their way back,
   coming in from the other side. It takes the place of the 20 px gap there: a line more would run the page off the
   screen. On the main options page that is still 12 px too tall with the build number's line under Back (after a 10 px
   gap), so the build number moves up onto Back's line, at the right as before, its foot on the line's foot. */
function resetLinks() {
  const add = (page: string, beside: string) => {
    const l = pages.get(page)
    const i = l?.findIndex(w => w.cls === 'UILink' && w.target === beside) ?? -1
    if (!l || i < 1 || l[i - 1].cls !== 'UIBuffer') return
    const back = l[i] as LinkWidget
    l[i - 1] = {
      ...back,
      text: 'Reset to Defaults',
      user: false,
      target: 'reset_volume',
      key: -1,
      dir: -back.dir || 1,
      help: false,
    }
    const gap = l[i + 1],
      build = l[i + 2]
    if (gap?.cls === 'UIBuffer' && build?.cls === 'UIText' && build.user && build.text === 'build_number') {
      l.splice(i + 1, 1)
      build.sameRow = true
      build.yoff += back.font.h - build.font.h
    }
  }
  add('options', '/mainmenu')
  add('ingame_options', '/ingame')
}
