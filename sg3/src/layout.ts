import type { Ctx, FontName, Item, LevelRec, Progress, TipSpec } from './types.ts'
import { pages, fonts } from './ui.ts'
import { advance, cellOf } from './cells.ts'
import { text } from './archive.ts'
import { parseXml, at, textOf as xtext } from './xml.ts'
import { node } from './db.ts'
import { buildNumber } from './loadscreen.tsx'
import { WORLDS } from './worldmap.ts'
import { fx, stock, price, itemText, idleText } from './shop.ts'
export { pages, fonts }
/** app.txt <total_flowers>: the denominator of the map's "Total flowers" percentage (app+0xf2e0) */
let totalFlowers = 0
const TOTAL = () => (totalFlowers ||= parseInt(node('application/total_flowers')?.text ?? '0', 10) || 1)

/* the profile's level records, as the menus read them (a profile without progress yet reads as a new game) */
const recOf = (p: Progress | null, n: number): LevelRec =>
  p?.levels[(p.world ?? 0) * 100 + n] ?? {
    unlocked: n === 1 && !p,
    completed: false,
    best: 0,
    bestFlowers: 0,
    totalFlowers: 0,
    coins: 0,
  }
function sums(p: Progress | null) {
  let score = 0,
    flowers = 0
  if (p)
    for (const r of Object.values(p.levels)) {
      score += r.best
      flowers += r.bestFlowers
    }
  return { score, flowers }
}
/** The CSS of a font's text: its web font (made of its bitmap while the game loads, bitmapFonts.ts) at the size where one font pixel is one
    pixel, a line its cell height. Its glyphs carry the bitmap's colours. */
export const face = (f: FontName) => familyCss(fonts[f].family, fonts[f].h)
export const familyCss = (family: string, h: number) => ({ fontFamily: `"${family}"`, fontSize: h + 'px', lineHeight: h + 'px' })

/** the item number's owned counter (selhuditem / countitem): DAT_004ef6d8, 6d4, 6e4, 6d0, 6e8, 6dc, 6e0, 6ec, 6f0 */
const owned = (ctx: Ctx, n: number) => ctx.prog?.owned?.[n] ?? 0
/** the high score row on the page (app+0xf0f0 page, table 0 of the frm tables) */
const hsRow = (ctx: Ctx, i: number) => ctx.scores?.[(ctx.hsPage ?? 0) * 10 + i]
/** UIGranny +0x4c: the dot Granny is at or heading for (Play/Replay/current_shop follow it) */
const dot = (ctx: Ctx) => ctx.mapDot ?? ctx.prog?.pos ?? 1
const medalPct = (ctx: Ctx) => (sums(ctx.prog).flowers / TOTAL()) * 100

/** The page widget visibility test (0x437450). */
export function isVisible(it: Item, ctx: Ctx): boolean {
  const v = it.visible
  if (!v) return true
  let m: RegExpExecArray | null
  if (v === 'download' || v === 'online_demo' || v === 'download_demo' || v === 'highscores') return false
  if (v === 'fullscreenavaliable') return true // this - 0x3c: screen modes can be switched
  if (v === 'next10') return (ctx.hsPage ?? 0) < 9
  if (v === 'prev10') return 0 < (ctx.hsPage ?? 0)
  if ((m = /^user_exists(\d)$/.exec(v))) return !!ctx.profiles[+m[1]]
  if (v === 'download_hasmoreinfo') return false
  if ((m = /^highscore_scr(\d)$/.exec(v))) return 0 < (hsRow(ctx, +m[1])?.[1] ?? -1)
  const sh = ctx.shop
  // itemselN: selected (DAT_004ef638) or just bought (DAT_004ec39c)
  if ((m = /^itemsel(\d)$/.exec(v))) return !!sh && (+m[1] - 1 === sh.sel || +m[1] - 1 === sh.bought)
  // itemvisN: the shop has it (stock == 1)
  if ((m = /^itemvis(\d)$/.exec(v))) return !!sh && stock(ctx.prog, sh.idx, +m[1]) === 1
  // item_flickN: in stock, the light off (0 < flickerT, !lightOff), an item selected that is not item 1, N - 1 == DAT_004ef800
  if ((m = /^item_flick(\d)$/.exec(v))) {
    const n = +m[1]
    const lit = 0 < fx.flickerT && !fx.lightOff && !!sh && sh.sel !== 0 && n - 1 === sh.flickItem
    return !!sh && stock(ctx.prog, sh.idx, n) === 1 && lit
  }
  // shop_detailsN: N <= the theme (app+0xd0cc: 1 for the pirates)
  if ((m = /^shop_details(\d+)$/.exec(v))) return +m[1] <= THEME
  if ((m = /^selhuditem(\d)$/.exec(v))) return 0 < owned(ctx, +m[1])
  if ((m = /^(world_unlocked|world_locked|arr_world_unlocked|world_just_unlocked)(\d)$/.exec(v))) {
    // 0x437e88..0x438213; the array at 0x4ef7c0
    const u = ctx.unlocked,
      i = +m[2],
      just = ctx.justUnlocked ?? -1,
      t = ctx.pageT ?? 0
    if (m[1] === 'world_unlocked') return u[i]
    // locked, or just unlocked and the page is younger than 130 ticks (its lock fades over ticks 100..115)
    if (m[1] === 'world_locked') return !u[i] || (just === i && t < 130)
    // the particles of the world just unlocked, while the one after it is still shut
    if (m[1] === 'world_just_unlocked') return just === i && (i === 4 || !u[i + 1])
    if (i === 4) return !!ctx.prog?.vipUsed
    return u[i] && !(u[i + 1] ?? false) // the arrow marks the furthest unlocked world
  }
  // the level Granny stands on: Play while it is open and unfinished, Replay once finished (the shop is not a level)
  if (v === 'current_unlocked') {
    const n = dot(ctx),
      r = recOf(ctx.prog, n)
    return n < 1000 && r.unlocked && !r.completed
  }
  if (v === 'current_completed') {
    const n = dot(ctx)
    return n < 1000 && recOf(ctx.prog, n).completed
  }
  if (v === 'current_shop') return 999 < dot(ctx)
  if (v === 'can_continue') return !!ctx.started?.[ctx.active]
  // the skins list (app+0xf2b8): the default granny only -- the custom granny files of the user's folder do not exist here
  if (v === 'preview_granny') return SKINS > 1
  if (v === 'doesnt_have_skin') return SKINS < 2
  /* medals: 1 at 10 %, 2 at 40 %, 3 at 90 %, 4 at 99 % of the total flowers (0x4210b0); a medal just earned (app+0xd0dc) waits
     for the page's first 50 ticks (its particles play meanwhile) */
  if ((m = /^medal(\d)$/.exec(v))) return medalPct(ctx) >= MEDALS[+m[1] - 1]
  if (/^medalfx\d$/.test(v)) return false
  if (v === 'share_enabled') return true // uix/ase absent
  return false // sdk_avail: app+0xd024, no SDK here
}
const MEDALS = [10, 40, 90, 99]
const THEME = 1
const SKINS = 1

/** comma groups of three (0x436xxx highscore_scr) */
const commas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** 0x413950: game.txt <rankings>[min(score, maxscore) * count / maxscore], the last one at most */
export function rankingOf(score: number) {
  const ranks = (node('game/rankings')?.kids ?? []).map(k => k.text.trim())
  const max = parseInt(node('game/maxscore')?.text ?? '0', 10) || 1
  let i = Math.trunc((ranks.length * Math.min(score, max)) / max)
  if (ranks.length <= i) i = ranks.length - 1
  return ranks[i] ?? ''
}
/** the game's HUD score (0x439b20: +0x60 / 10), for "ranking"; set by the session */
export const live = { hudScore: () => 0 }

/** The dynamic text of a widget (0x435c00). */
export function textOf(it: Item, ctx: Ctx): string {
  const u = it.usertext
  if (!u) return it.text || ''
  let m: RegExpExecArray | null
  if (u === 'current_profile') return ctx.profiles[ctx.active] || ''
  if ((m = /^profile(\d)$/.exec(u))) return ctx.profiles[+m[1]] || node('strings/new_player')?.text.trim() || ''
  if (u === 'build_number') return buildNumber(node('application/version')) // version/pre + 75 + version/post (app.txt)
  if (u === 'togglefs') return node(ctx.fullscreen ? 'strings/switch_windowed' : 'strings/switch_fullscreen')?.text.trim() ?? ''
  if ((m = /^highscore_num(\d)$/.exec(u))) return String(+m[1] + 1 + (ctx.hsPage ?? 0) * 10)
  if ((m = /^highscore_nam(\d)$/.exec(u))) return hsRow(ctx, +m[1])?.[0] ?? ''
  if ((m = /^highscore_scr(\d)$/.exec(u))) return commas(hsRow(ctx, +m[1])?.[1] ?? -1)
  const sh = ctx.shop,
    sel = sh?.sel ?? -1
  // the shop texts read DAT_004ef638 unsigned: none selected (-1) is "> 9", the idle texts
  if (u === 'itemname') return sel >>> 0 > 9 ? idleText('name') : itemText(sel + 1, 'name')
  if (u === 'itemdesc') return sel >>> 0 > 9 ? (sh?.msg ? sh.msg : idleText('description')) : itemText(sel + 1, 'description')
  if (u === 'itemprice') return sel >>> 0 > 9 || sel > 8 || !sh ? '' : String(price(ctx.prog, sh.idx, sel + 1))
  if (u === 'bought_msg') return sh?.msg ?? ''
  if (u === 'money_fx') {
    // counts up to the money over the 60 ticks after a purchase
    const c = ctx.prog?.coins ?? 0
    if (fx.buyFadeT <= 0) return String(c)
    const t = 1 - fx.buyFadeT / 60,
      before = sh?.moneyBefore ?? c
    return String(Math.trunc(before + (c - before) * t))
  }
  if ((m = /^countitem(\d)$/.exec(u))) {
    const k = owned(ctx, +m[1])
    return k ? String(k) : ''
  }
  /* the map's stats (0x436bxx): lives DAT_004ef6c0, total score DAT_004ef6c4, ftol(total flowers / 3647 * 100) "%", coins DAT_004ef6cc */
  if (u === 'points') return String(sums(ctx.prog).score) // DAT_004ef6c4
  if (u === 'ranking') return rankingOf(live.hudScore()) // 0x413950 on the game's HUD score, read when drawn
  if (u === 'stat1') return String(ctx.prog?.lives ?? 5)
  if (u === 'stat2') return String(sums(ctx.prog).score)
  if (u === 'stat3') return Math.trunc((sums(ctx.prog).flowers / TOTAL()) * 100) + '%'
  if (u === 'stat4') return String(ctx.prog?.lives ?? 5)
  if (u === 'stat5') return String(ctx.prog?.coins ?? 0)
  return ctx.extra?.[u] ?? ''
}

/** 0x4803b0: the glyph layout of a text object with a wrap width: each glyph goes at the pen; past the left edge + wrap, the line breaks
    after the last space, newline, CR, tab, '-' or ')' before it (that character ends the old line), or, when the line has
    none, after the glyph itself. Returns the lines' texts. */
export function wrapLines(font: FontName, s: string, wrap: number): string[] {
  const w = fonts[font].w
  const adv = (ch: string) => w[cellOf(ch)]
  const lines: string[] = []
  let start = 0,
    x = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\n') {
      lines.push(s.slice(start, i))
      start = i + 1
      x = 0
      continue
    }
    x += adv(s[i])
    if (0 < wrap && wrap < x) {
      // back from the glyph before: the line's first glyph (at the left edge) ends the search before its character is tested
      let j = i - 1
      for (; j > start; j--) if ('\n \r\t-)'.includes(s[j])) break
      if (j <= start) {
        lines.push(s.slice(start, i + 1))
        start = i + 1
      } else {
        lines.push(s.slice(start, j + 1))
        start = j + 1
        i = j
      }
      x = 0
    }
  }
  lines.push(s.slice(start))
  return lines
}

/** the width of a string in a font (0x47ff00) */
export const textWidth = (font: FontName, s: string) => advance(fonts[font].w, s)

/* Menu update loop (0x465781..0x465986): vertical cursor, help_line restore, heights. Pure function. */
export type Row = { it: Item; y: number; vis: boolean; text: string; W: number }
export function layout(name: string, ctx: Ctx): Row[] {
  let cursor = 0,
    saved = -1
  const out: Row[] = []
  for (const it of pages[name]) {
    if (!it.abs && saved >= 0 && it.help) cursor = saved
    const vis = isVisible(it, ctx)
    const y = it.abs ? it.yoff : cursor + it.yoff
    const label = textOf(it, ctx)
    out.push({ it, y, vis, text: label, W: it.font && label ? textWidth(it.font, label) : 0 })
    if (!it.abs) {
      let h = 0
      if (it.cls && ['UIBuffer', 'UIBitmap', 'UISlider', 'UIBitmapLink'].includes(it.cls)) h = it.height || 0
      else if (it.font) h = fonts[it.font].h
      if (it.adv !== undefined) h = it.adv // the port's added link shares a line
      cursor += h // advances even when hidden
    }
    if (it.cls === 'UIHelpLine') saved = cursor
  }
  return out
}

/** a level's <name> in its .map file */
const names = new Map<string, string>()
export function levelName(world: string, n: number) {
  const k = world + '/' + n
  if (!names.has(k)) names.set(k, xtext(at(parseXml(text(`assets/maps/${world}/${n}.map`)), 'map/name')))
  return names.get(k)!
}

/** UILevelMark draw (0x466f84): the locked art while +0xfc (unlocked) is clear, the current art while unlocked and not completed,
    the completed ('enabled') art once +0x104 is set; 'fading' is the first visit to the map after the first completion of the level
    Granny stands on (app+0xf2cc > 0). */
export type MarkState = 'locked' | 'current' | 'done' | 'fading'
export function markState(n: number, ctx: Ctx, unlockedBy = 0): MarkState {
  // a shop's mark is open with the level that unlocks it (its unlocked_by), and is never "completed"
  if (n >= 1000) return recOf(ctx.prog, unlockedBy).unlocked ? 'current' : 'locked'
  const r = recOf(ctx.prog, n)
  if (!r.unlocked) return 'locked'
  if (!r.completed) return 'current'
  return ctx.mapFade && ctx.prog?.pos === n ? 'fading' : 'done'
}

/* Where UILevelMark places the four lines of its tooltip, relative to the tip anchor (0x466e8a..0x466f45 pushes
   (8,5) (24,24) (79,24) (111,24)): the name, then the flower count, coin count and best score on the window's icon row. */
const MARK_OFFS: [number, number][] = [
  [8, 5],
  [24, 24],
  [79, 24],
  [111, 24],
]

/** UILevelMark hover text (0x466ad9..0x466e87): a shop; a locked level; an unlocked level not yet finished ("\n0\n0\nBest score: 0");
    a finished one: "best flowers/flowers" (or "0" when the level has none), "coins found/coins" over its 16 coin slots, the best score. */
export function markTip(n: number, ctx: Ctx, world = WORLDS[ctx.prog?.world ?? 0]): TipSpec {
  if (n >= 1000) return { text: 'Enter the Shop to buy useful Items!' }
  const r = recOf(ctx.prog, n),
    name = levelName(world, n)
  let tip: string
  if (!r.unlocked) tip = 'Locked!\n0\n0\nBest score: 0'
  else if (!r.completed) tip = `${name}\n0\n0\nBest score: 0`
  else
    tip = `${name}\n${r.totalFlowers === 0 ? '0' : `${r.bestFlowers}/${r.totalFlowers}`}\n${(r.taken ?? []).filter(k => k >= 0 && k < 16).length}/${r.coins}\nBest score: ${r.best}`
  return { text: tip, back: true, offs: MARK_OFFS }
}
