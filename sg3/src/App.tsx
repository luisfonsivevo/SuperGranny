import React, { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import { getSetting, setSetting, setFullscreen, isFullscreen } from './settings.ts'
import { useStore, SPEED, TICKS_PER_SEC, mapFadeClock } from './store.ts'
import Level from './Level.tsx'
import { layout, face, fonts, textWidth, markTip, markState, type Row } from './layout.ts'
import { ASSETS, artSize } from './assetmap.ts'
import { flower, tooltipBack, tooltipFont, cursorArt, takesKeyboard } from './ui.ts'
import { checkSound, musicForPage, escapeTarget, menuSound, voiceForPage } from './audio.ts'
import MenuTip from './MenuTip.tsx'
import { tickShop, fx } from './shop.ts'
import { rand } from './game/float.ts'
import { wrapLines } from './layout.ts'
import MapGranny from './MapGranny.tsx'
import MarkShine from './MarkShine.tsx'
import { getWorld, findPath, neighbourFor, unlockedNode, WORLDS, recKey } from './worldmap.ts'
import { justUnlocked, clearJustUnlocked } from './store.ts'
import type { Ctx, FontName, Item, TipSpec, TipState } from './types.ts'
import { isRepeat } from './keyRepeat.ts'
import { ShopItem } from './game/codes.ts'

/** An image key from the page data -> its data URL (a missing key renders nothing). */
const art = (key: string | undefined): string | undefined => (key ? ASSETS[key] : undefined)
/** Custom properties (--fi etc.) are not in CSSProperties. */
const vars = (v: Record<string, string>) => v as CSSProperties

/* fadeintime / fadeduration are in ticks: a CSS animation delay and duration, not a loop */
/* UIBitmap 0x465c90 / UIText: nothing is drawn until fadeintime has run out (-1 when absent); then it fades in over fadeduration;
   fadeouttime counts from that moment (its clock only runs once the fade-in delay is over), and the widget then fades out over
   fadeduration and stays hidden */
const fade = (it: Item): CSSProperties => {
  if (it.fi == null && it.fo == null) return {}
  const fi = Math.max(it.fi ?? 0, 0),
    t = (n: number) => `${n / TICKS_PER_SEC}s`
  return vars({ '--fi': t(fi), '--fd': t(it.fd ?? 0), ...(it.fo != null && it.fo > 0 ? { '--fo': t(fi + it.fo) } : {}) })
}
const fadeClass = (it: Item) => (it.fi == null && it.fo == null ? '' : it.fo != null && it.fo > 0 ? ' fade fadeout' : ' fade')

/* One line of game text. The slide is a CSS transition, not a loop:
   enter   from translateX(-dir*W) to 0 at 50 px/tick   (@starting-style gives the start state)
   leave   continues in the same direction for 30 ticks  (.out) */
/** A text or link row that is known to have a font. */
type TextRow = Row & { it: Item & { font: FontName } }

/** the left edge of a text line, as Line places it */
const lineLeft = (it: Item, W: number) => (it.abs ? 0 : 320) + it.xoff - (it.al === 'r' ? W : it.al === 'l' ? 0 : W / 2)

/** UIBitmapLink draw 0x465fa0: absolute at its xoff; otherwise centred on the dialog's middle (x + w/2 + xoff - w/2) */
const bitmapLinkLeft = (it: Item) => (it.abs ? it.xoff : 320 + it.xoff - Math.trunc((it.w ?? 0) / 2))

/** the named opacities (0x4389f0..): outline_blinkN fades the item just bought out over the 60 ticks after the purchase, and
    pulses the selected one as |sin(ms * 0.005)| * 0.6 + 0.4 (QueryPerformanceCounter ms); world_lockedN is opaque while locked */
function alphaOf(a: string, ctx: Ctx): number {
  let m: RegExpExecArray | null
  if ((m = /^outline_blink(\d)$/.exec(a))) {
    if (ctx.shop && +m[1] - 1 === ctx.shop.bought) return fx.buyFadeT / 60
    return Math.abs(Math.sin(performance.now() * 0.005)) * 0.6 + 0.4
  }
  if ((m = /^world_locked(\d)$/.exec(a))) {
    // 0x4382xx: shut 1; just unlocked: 1 until tick 100, then gone over 15 ticks
    const i = +m[1],
      t = ctx.pageT ?? 0
    if (!ctx.unlocked[i]) return 1
    if (ctx.justUnlocked !== i) return 0
    if (t < 100) return 1
    return t < 115 ? 1 - (t - 100) / 15 : 0
  }
  return 1
}
/** one line of a font at a position (no slide) */
function TextAt({ font, text, left, top }: { font: FontName; text: string; left: number; top: number }) {
  return (
    <div className="w" style={{ left, top, width: textWidth(font, text), height: fonts[font].h, ...face(font) }}>
      <span>{text}</span>
    </div>
  )
}

/* UIInputText draw (0x45d260): its text and, while (ms / 500) is odd, a '|', in its font, centred by the width of the text with
   the '|'; the keys go to an input element that is not seen */
function InputText({
  it,
  y,
  value,
  onChange,
  onEnter,
}: {
  it: Item
  y: number
  value: string
  onChange: (s: string) => void
  onEnter: () => void
}) {
  const font = it.font!,
    shown = it.uppercase ? value.toUpperCase() : value
  const W = textWidth(font, shown + '|'),
    left = (it.abs ? 0 : 320) + it.xoff - Math.trunc(W / 2),
    h = fonts[font].h
  const [phase] = useState(() => -(Date.now() % 1000))
  return (
    <>
      <div className="w" style={{ left, top: y, width: W, height: h, ...face(font) }}>
        <span>
          {shown}
          <i className="caret" style={{ animationDelay: `${phase}ms` }}>
            |
          </i>
        </span>
      </div>
      <input
        className="inp"
        style={{ left, top: y, width: W, height: h }}
        autoFocus
        maxLength={10}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !isRepeat(e.nativeEvent)) onEnter()
        }}
      />
    </>
  )
}

/** UIGate's art (0x466150): "closed", or "opened"; opening it (0x45e300) plays "opening" frame by frame, then "opened" */
function GateArt({ it, open }: { it: Item; open: boolean }) {
  const fr = it.frames!
  const was = useRef(open)
  const [k, setK] = useState(-1)
  useEffect(() => {
    if (!open || was.current) {
      was.current = open
      return
    }
    was.current = true
    let i = 0,
      t = fr.openingDur[0] ?? 0,
      last = performance.now(),
      raf = 0
    setK(0)
    const step = (now: number) => {
      t -= (now - last) / 33.333
      last = now
      while (t <= 0 && i < fr.opening.length) {
        i++
        t += fr.openingDur[i] ?? 0
      }
      if (i >= fr.opening.length) {
        setK(-1)
        return
      }
      setK(i)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [open, fr])
  const key = k >= 0 ? fr.opening[k] : open ? fr.opened[0] : fr.closed[0]
  return <img src={art(key)} alt="" draggable={false} />
}

const lastPt = { x: NaN, y: NaN }
function Line({
  row,
  leaving,
  onClick,
  onMove,
}: {
  row: TextRow
  leaving?: boolean
  onClick: () => void
  onMove?: (e: React.PointerEvent) => void
}) {
  const { it, y, text, W } = row
  const link = it.cls === 'UILink'
  const style: CSSProperties = {
    left: lineLeft(it, W),
    top: y,
    width: W,
    height: fonts[it.font].h,
    ...face(it.font),
    ...fade(it),
    ...vars({
      '--from': `${-it.dir * W}px`,
      '--dur': `${W / SPEED / TICKS_PER_SEC}s`,
      '--to': `${it.dir * SPEED * 30}px`,
      ...(it.linkFaces ? { '--hilight': `"${it.linkFaces.hilight}"`, '--pushed': `"${it.linkFaces.pushed}"` } : {}),
    }),
  }
  const cls = ['w', fadeClass(it).trim(), link && !leaving ? 'lnk' : '', it.dir ? 'slide' : '', leaving ? 'out' : ''].join(' ')
  const Tag = link ? 'button' : 'div' // stable element type so a leaving line keeps its DOM node
  return (
    <Tag
      className={cls}
      style={style}
      onClick={link && !leaving ? onClick : undefined}
      onPointerMove={link && !leaving ? onMove : undefined}
      tabIndex={-1}
    >
      <span>{text}</span>
    </Tag>
  )
}

/* Tooltip (skin.txt /skin/tooltip, drawn by 0x4745e0): anchored at the mouse x, mouse y + 22 (0x465f55..0x465f82);
   shown after the pointer has been still for 18 ticks (0.6 s); SetTip (0x473aa0) restarts the wait whenever the position changes.
   flag 0 -> no window art, a rect of the widest line x (lines * font height) filled rgb(0,100,160), text from its top-left;
   if x + width >= 640 it moves left by its width, and x is clamped to >= 0. */
const TIP_DELAY_MS = (18 / TICKS_PER_SEC) * 1000
function useTip() {
  const [tip, setTip] = useState<TipState | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const clear = () => {
    clearTimeout(timer.current)
    setTip(null)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const handlers = (spec: TipSpec | string) => ({
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const r = e.currentTarget.closest('#stage')!.getBoundingClientRect()
      const x = Math.floor((e.clientX - r.left) / (r.width / 640)),
        y = Math.floor((e.clientY - r.top) / (r.width / 640))
      clearTimeout(timer.current)
      setTip(null)
      timer.current = setTimeout(
        () => setTip({ ...(typeof spec === 'string' ? { text: spec } : spec), x, y: y + 22 }),
        TIP_DELAY_MS,
      )
    },
    onPointerLeave: clear,
  })
  return [tip, handlers] as const
}

/** One line of a font's text: the tooltips' and the menu tips' */
export function Scaled({ text, left, top, font }: { text: string; left: number; top: number; font: FontName }) {
  return (
    <div className="tl" style={{ left, top, width: textWidth(font, text), height: fonts[font].h, ...face(font) }}>
      <span>{text}</span>
    </div>
  )
}

/* map_level_window.jpg is 267x77; flag != 0 in SetTip draws it at (x-10, y-10) and the text lines at the anchor + their offsets */
const BACK_W = () => tooltipBack().w

function Tip({ tip }: { tip: TipState | null }) {
  if (!tip) return null
  const lines = tip.text.split('\n')
  const font = tooltipFont()
  const w = tip.back ? BACK_W() : Math.max(...lines.map(l => textWidth(font, l)))
  let x = tip.x
  if (x + w >= 640) x -= w
  if (x < 0) x = 0
  if (tip.back)
    return (
      <>
        <img className="tipw" src={ASSETS[tooltipBack().key]} alt="" style={{ left: x - 10, top: tip.y - 10 }} />
        {lines.map((l, i) => (
          <Scaled key={i} text={l} font={font} left={x + (tip.offs?.[i]?.[0] ?? 0)} top={tip.y + (tip.offs?.[i]?.[1] ?? 0)} />
        ))}
      </>
    )
  return (
    <div className="tip" style={{ left: x, top: tip.y, width: w, height: lines.length * fonts[font].h }}>
      {lines.map((l, i) => (
        <Scaled key={i} text={l} font={font} left={0} top={i * fonts[font].h} />
      ))}
    </div>
  )
}

/* UIGate::update (0x466150) runs UIBitmapLink::update first, which calls SetTip(x, y+22, 0) with the widget's (empty) tip text; the
   gate then sets "strings/path_blocked" and calls SetTip(.., 1) at the same position. SetTip (0x473aa0) ignores a call whose position is
   unchanged, so the second call never reaches the flag: the gate's tooltip is the plain filled rectangle, not the level window. */
const gateTip = (text: string): TipSpec => ({ text })

type PageProps = { name: string; ctx: Ctx; leaving?: boolean; onGo?: (it: Pick<Item, 'target'>) => void }
/** One page: the level, or a menu page. `onGo` replaces the store's link handling (the pages Level shows over the game). */
export function Page(props: PageProps) {
  if (props.name === 'level') return props.leaving ? null : <Level />
  return <MenuPage {...props} />
}
function MenuPage({ name, ctx, leaving, onGo }: PageProps) {
  const [tip, tipHandlers] = useTip()
  // a world's map page ("<world>_map"): its graph
  const mapWorld = /^(\w+)_map$/.exec(name)?.[1]
  const isMap = !!mapWorld && WORLDS.includes(mapWorld)
  const world = isMap ? getWorld(mapWorld!) : null
  const storeGo = useStore(s => s.go)
  const clearFade = useStore(s => s.clearFade)
  const setPos = useStore(s => s.setPos)
  const [walk, setWalk] = useState<number[]>([])
  /* MenuDialog selection (+0x80): on open the first visible widget (0x45a3b0); the mouse over a link selects it (0x465aa0, with
     the "mouseover" sound); up/down move to the previous/next visible selectable widget and stop at the ends (0x45a530);
     Enter/Space press the selection; the flower is drawn on both sides of a selected selectable widget (0x465520) */
  const rowsNow = layout(name, ctx)
  const selectable = (r: Row) =>
    r.vis && ((r.it.cls === 'UILink' && !!r.text) || r.it.cls === 'UISlider' || (r.it.cls === 'UIBitmapLink' && !!r.it.isButton))
  const [sel, setSel] = useState(() => rowsNow.findIndex(selectable))
  /* the mouse only takes the selection when it actually moves over a link: a menu that opens (or a selection the keys moved)
     under a still cursor keeps the keyboard's choice */
  const pick = (i: number, e: React.PointerEvent) => {
    if (e.screenX === lastPt.x && e.screenY === lastPt.y) return
    lastPt.x = e.screenX
    lastPt.y = e.screenY
    if (i !== sel) {
      setSel(i)
      if (layout(name, ctx)[i]?.it.usesounds !== false) menuSound('mouseover')
    }
  }
  const press = (it: Item) => {
    if (it.usesounds !== false) menuSound('activate')
    go(it)
  }
  useStore(s => s.settingsRev) // the sliders re-read their settings (0x45a290)
  useEffect(() => {
    if (leaving) return
    const k = (e: KeyboardEvent) => {
      if (name === 'level' || takesKeyboard(name)) return
      const rows = layout(name, ctx)
      if (isRepeat(e)) return // the WndProc drops auto-repeat (lParam bit 30)
      // UISlider's key listener (0x45c080): Left/Right while it is the selection fire its left/right target on the next draw
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && rows[sel]?.it.cls === 'UISlider' && rows[sel].vis) {
        e.preventDefault()
        const it = rows[sel].it,
          t = e.key === 'ArrowLeft' ? it.left : it.right
        if (t) go({ target: t })
        return
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (sel < 0) return
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        for (let i = sel + d; i >= 0 && i < rows.length; i += d)
          if (selectable(rows[i])) {
            setSel(i)
            menuSound('mouseover')
            return
          }
      } else if (
        (e.key === 'Enter' || e.key === ' ') &&
        sel >= 0 &&
        rows[sel] &&
        selectable(rows[sel]) &&
        rows[sel].it.cls !== 'UISlider'
      ) {
        e.preventDefault()
        press(rows[sel].it)
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  const go = onGo ?? storeGo
  /* levsel<N> (0x4348xx): N is Granny's destination (+0x50) -> she is put there and the level starts; otherwise she walks to N.
     So a second click on the same dot starts it, whether she has arrived or not. */
  const [dest, setDest] = useState<number>(ctx.prog?.pos ?? 1)
  // +0x4c: the dot Granny is at (updated as she passes each dot while walking); the walk starts from here
  const [cur, setCurState] = useState<number>(ctx.prog?.pos ?? 1)
  const setCur = (n: number) => {
    setCurState(n)
    useStore.setState({ mapDot: n })
  }
  // the dot she stands on when the page opens (later moves set it through setCur)
  useEffect(() => {
    if (isMap && !leaving) useStore.setState({ mapDot: ctx.prog?.pos ?? 1 })
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per page, with the position at that moment
  }, [name, leaving])
  const walkTo = (n: number) => {
    if (!world) return
    if (n === dest && n < 1000 && unlockedNode(ctx.prog, n, world)) {
      setWalk([])
      setPos(n)
      go({ target: 'current_levsel' })
      return
    }
    if (n === dest && n >= 1000 && unlockedNode(ctx.prog, n, world)) {
      setWalk([])
      setPos(n)
      useStore.getState().enterShop(n)
      return
    } // 0x4348xx: the shop opens
    /* levsel<n> for another dot (0x4348xx): a level needs its record unlocked (+0xfc); a shop needs the level of its <unlocked_by>
       COMPLETED (+0x104), while the walk itself (0x4673c0) never tests a shop -- so the arrow keys can take Granny onto a shop
       whose level is only unlocked, and Enter there opens it (the "her own dot" branch has no test) */
    if (n >= 1000 && !ctx.prog?.levels[recKey(world.index, world.nodes.get(n)?.unlockedBy ?? 0)]?.completed) return
    const path = findPath(world, ctx.prog, cur, n)
    if (path && path.length) {
      setWalk(path)
      setDest(n)
      if (n > 999)
        useStore.getState().showMenuTip('shop', 8) // 0x467a40, then /tips/tips/shop for a shop
      else if (n === world.last) useStore.getState().showMenuTip('last_' + world.name, world.index + 0x1b) // the world's last level
    }
  }
  /* the map's keys: arrows walk to the linked dot in that direction; Enter/Space send levsel for Granny's dot, which starts the
     level when it is her destination (0x467db0 -> levsel<+0x4c + 1>) */
  useEffect(() => {
    if (!world || leaving) return
    const k = (e: KeyboardEvent) => {
      if (isRepeat(e)) return
      const dirs: Record<string, 'L' | 'R' | 'U' | 'D'> = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D' }
      const here = cur // 0x467db0 works from +0x4c, the dot she is at now
      if (dirs[e.key]) {
        // 0x467db0: an arrow only walks (0x467a40); it never sends levsel
        const n = neighbourFor(world, here, dirs[e.key])
        if (n != null) {
          const path = findPath(world, ctx.prog, cur, n)
          if (path && path.length) {
            setWalk(path)
            setDest(n)
          }
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        walkTo(here)
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  // arriving from a level summary: walk to the finished level's first unlock
  const pendingWalk = useStore(s => s.walkTo)
  useEffect(() => {
    if (!world || leaving || pendingWalk == null) return
    useStore.setState({ walkTo: null })
    const path = findPath(world, ctx.prog, cur, pendingWalk)
    if (path && path.length) {
      setWalk(path)
      setDest(pendingWalk)
    }
  }, [world, leaving, pendingWalk, ctx.prog, cur])
  /* the shop's timers run with the main loop (0x439200..): a redraw each display frame while the shop is up */
  const [, setTick] = useState(0)
  useEffect(() => {
    if (name !== 'shop' || leaving) return
    let last = performance.now(),
      raf = 0
    const f = (now: number) => {
      tickShop((now - last) / 33.333, rand, () => {
        const sh = useStore.getState().shop
        if (sh && sh.bought !== -1) useStore.setState({ shop: { ...sh, bought: -1 } })
      })
      last = now
      setTick(t => t + 1)
      raf = requestAnimationFrame(f)
    }
    raf = requestAnimationFrame(f)
    return () => cancelAnimationFrame(raf)
  }, [name, leaving])
  /* the map's fade clock (mapFadeClock, app+0xf2cc) runs while the map is shown: each frame's ticks come off it and the fading
     mark's completed art takes alpha ftol((1 - t / 60) * 255) / 255 (as --mark-fade on the page); at 0 the mark is completed */
  const fading = !leaving && isMap && !!ctx.mapFade
  useEffect(() => {
    if (!fading) return
    const stage = document.getElementById('stage')
    let last = performance.now(),
      raf = 0
    const f = (now: number) => {
      mapFadeClock.t = Math.fround(mapFadeClock.t - (now - last) / (1000 / TICKS_PER_SEC))
      last = now
      if (!(0 < mapFadeClock.t)) {
        stage?.style.removeProperty('--mark-fade')
        clearFade()
        return
      }
      stage?.style.setProperty('--mark-fade', String(Math.trunc((1 - mapFadeClock.t / 60) * 255) / 255))
      raf = requestAnimationFrame(f)
    }
    raf = requestAnimationFrame(f)
    return () => cancelAnimationFrame(raf)
  }, [fading, clearFade])
  // the map's one-time tips: the world's scene tip on entering (slot theme + 2), the first medal's when medal1 shows
  useEffect(() => {
    if (leaving) return
    const st = useStore.getState()
    if (isMap && layout(name, ctx).some(r => r.vis && r.it.visible === 'medal1')) st.showMenuTip('first_medal', 0x21)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- tested when the page opens, with what it shows then
  }, [name, leaving])
  const draft = useStore(s => s.draft)
  const setDraft = useStore(s => s.setDraft)
  const rows = layout(name, ctx)
  const n = /^create_user(\d)$/.exec(name)
  return (
    <>
      {rows.map(({ it, y, vis, text, W }, i) => {
        if (!vis) return null
        if (it.cls === 'UIBitmapLink')
          return leaving ? null : (
            <button
              key={i}
              className="bl"
              tabIndex={-1}
              style={{ left: bitmapLinkLeft(it) + 1, top: y + 1, width: (it.w ?? 0) - 1, height: (it.h ?? 0) - 1 }}
              onClick={() => press(it)}
              onPointerMove={e => pick(i, e)}
              {...(it.tip ? tipHandlers(it.tip) : {})}
            >
              {/* the hit box is inset by 1, the art is not: base and hover images both sit at the widget's own x,y, and the hover image replaces the base */}
              {it.bitmap && <img className="base" src={art(it.bitmap)} alt="" draggable={false} />}
              <img className="hov" src={art(it.hi)} alt="" draggable={false} />
            </button>
          )
        if (it.cls === 'UILevelMark' || it.cls === 'UIGate') {
          // hover: hand cursor, hilight art under the state art, tooltip
          if (leaving) return null
          const st = it.cls === 'UILevelMark' && it.cur ? markState(it.mark ?? 0, ctx, it.unlockedBy) : 'locked'
          const gateOpen = it.cls === 'UIGate' && !!ctx.prog?.gates?.includes(recKey(ctx.prog?.world ?? 0, it.unlocks ?? -1))
          const done = it.done
          return (
            <div key={i} className="mk" style={{ left: it.xoff, top: y, width: it.w, height: it.h }}>
              {it.hi && <img className="under" src={art(it.hi)} alt="" draggable={false} />}
              {st === 'locked' &&
                (it.cls === 'UIGate' ? (
                  <GateArt it={it} open={gateOpen} />
                ) : (
                  <img src={art(it.bitmap)} alt="" draggable={false} />
                ))}
              {(st === 'current' || st === 'fading') && <img src={art(it.cur)} alt="" draggable={false} />}
              {st === 'done' && <img src={art(done)} alt="" draggable={false} />}
              {st === 'fading' && <img className="mdone" src={art(done)} alt="" draggable={false} />}
              {it.hidden && world && <MarkShine id={`${world.name}/${it.mark}`} x={(it.w ?? 0) >> 1} y={it.h ?? 0} />}
              <div
                className="hit"
                data-hand
                style={{ left: 1, top: 1, width: (it.w ?? 0) - 1, height: (it.h ?? 0) - 1 }}
                onClick={
                  it.cls === 'UILevelMark'
                    ? () => walkTo(it.mark ?? 0)
                    : () => {
                        if (!gateOpen) useStore.getState().openGate(recKey(ctx.prog?.world ?? 0, it.unlocks ?? 0))
                      }
                }
                {...tipHandlers(it.cls === 'UIGate' ? gateTip(it.tip ?? '') : markTip(it.mark ?? 0, ctx))}
              />
            </div>
          )
        }
        if (it.cls === 'UIGranny') {
          if (leaving) return null
          if (!world || !it.animator) return null
          return (
            <MapGranny
              key={i}
              animator={it.animator}
              world={world}
              at={ctx.prog?.pos ?? 1}
              path={walk}
              stick={(ctx.prog?.owned[ShopItem.WalkingStick] ?? 0) !== 0}
              onArrive={dot => {
                setWalk([])
                setPos(dot)
                setCur(dot)
              }}
              onPass={setCur}
            />
          )
        }
        if (it.cls === 'UIBitmap' && art(it.bitmap)) {
          // UIBitmap draw 0x465c90: absolute at xoff, else centred on the dialog's middle; drawn at its own size
          const left = bitmapLinkLeft(it)
          return leaving ? null : (
            <React.Fragment key={i}>
              <img
                className={'bm' + fadeClass(it)}
                src={art(it.bitmap)}
                alt=""
                style={{ left, top: y, ...fade(it), ...(it.alpha ? { opacity: alphaOf(it.alpha, ctx) } : {}) }}
              />
              {it.tip && (
                <div
                  className="hit"
                  style={{ left: left + 1, top: y + 1, width: (it.w ?? 0) - 1, height: (it.h ?? 0) - 1 }}
                  {...tipHandlers(it.tip)}
                />
              )}
            </React.Fragment>
          )
        }
        if (it.cls === 'UIText' && it.font && text && it.wrap) {
          // a wrap width: the block is placed by the wrap width (0x480280), its lines left-aligned from there (0x4803b0)
          if (leaving && !it.dir) return null
          const left = lineLeft(it, it.wrap),
            h = fonts[it.font].h
          return (
            <React.Fragment key={i}>
              {wrapLines(it.font, text, it.wrap).map((l, k) => (
                <TextAt key={k} font={it.font!} text={l} left={left} top={y + k * h} />
              ))}
            </React.Fragment>
          )
        }
        if ((it.cls === 'UIText' || it.cls === 'UILink') && it.font && text) {
          /* UIText draw (0x45ad90): a leaving widget without a slide direction is not drawn */
          if (leaving && !it.dir) return null
          return (
            <Line
              key={i}
              row={{ it: it as TextRow['it'], y, vis, text, W }}
              leaving={leaving}
              onClick={() => press(it)}
              onMove={e => pick(i, e)}
            />
          )
        }
        if (leaving) return null
        if (it.cls === 'UIInputText')
          return (
            <InputText
              key={i}
              it={it}
              y={y}
              value={draft}
              onChange={setDraft}
              onEnter={() => {
                if (n) go({ target: 'confirm_user' + n[1] })
              }}
            />
          )
        if (it.cls === 'UISlider') return <Slider key={i} it={it} y={y} onHover={e => pick(i, e)} />
        return null
      })}
      {!leaving &&
        (() => {
          // the flower on both sides of the selection: left at (left - flower w - 10), right at (right + 10), centred on its height
          const r = rows[sel],
            fl = flower()
          if (!r || !fl || !selectable(r)) return null
          const isText = r.it.cls === 'UILink' && r.it.font
          // a slider is a centred widget (slot 0x24) whose width (slot 0x1c, 0x45c060) is its underlay + 50: the paws sit 10 px
          // outside that width around x 320 + xoff (0x465520), beyond its arrow buttons
          const sl = r.it.cls === 'UISlider' ? artSize(r.it.under!) : null
          const left = isText ? lineLeft(r.it, r.W) : sl ? 320 + r.it.xoff - ((sl.w + 50) >> 1) : bitmapLinkLeft(r.it),
            w = isText ? r.W : sl ? sl.w + 50 : (r.it.w ?? 0)
          const h = isText ? fonts[r.it.font!].h : sl ? sl.h : (r.it.h ?? 0),
            top = r.y + (h >> 1) - (fl.h >> 1)
          // 0x465520: a widget with +0x20 (is_button 2, the shop's items) gets one flower centred on it
          if (r.it.oneFlower)
            return <img className="bm flower" src={ASSETS[fl.key]} alt="" style={{ left: left + (w >> 1) - (fl.w >> 1), top }} />
          return (
            <>
              <img className="bm flower" src={ASSETS[fl.key]} alt="" style={{ left: left - fl.w - 10, top }} />
              <img className="bm flower" src={ASSETS[fl.key]} alt="" style={{ left: left + w + 10, top }} />
            </>
          )
        })()}
      {!leaving && <Tip tip={tip} />}
    </>
  )
}

/* UISlider (vtable 0x4c9edc, draw 0x45bd50): the underlay centred at ((640 - w) / 2 + xoff, y), the overlay over it cut to
   its own width * value, truncated (0x45bf67: fistp with the control word set to chop). While the button is held inside the underlay the value is (mouse x - left) / w (its setting clamps and is
   read back). A change of value plays <checksound> at the new value, except on the frame the page opens. Hovering selects it;
   the keyboard can select it; Enter does nothing, Left/Right fire its left/right targets (its own key listener 0x45c080). */
function Slider({ it, y, onHover }: { it: Item; y: number; onHover: (e: React.PointerEvent) => void }) {
  const u = artSize(it.under!),
    o = artSize(it.over!),
    left = ((640 - u.w) >> 1) + it.xoff
  const v = getSetting(it.setting ?? '')
  const last = useRef<number | null>(null)
  useEffect(() => {
    if (last.current !== null && last.current !== v && it.checksound) checkSound(it.checksound, v)
    last.current = v
  }, [v, it.checksound])
  // a range input in underlay pixels over the art: its value is the pixel under the pointer, set as px / w
  const set = (px: number) => {
    if (px >= 1 && px < u.w) setSetting(it.setting ?? '', Math.fround(px / u.w))
  }
  return (
    <div className="sld" style={{ left, top: y, width: u.w, height: u.h }}>
      <img className="bm" src={ASSETS[it.under!]} alt="" draggable={false} style={{ left: 0, top: 0 }} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: Math.trunc(o.w * v), height: o.h, overflow: 'hidden' }}>
        <img className="bm" src={ASSETS[it.over!]} alt="" draggable={false} style={{ left: 0, top: 0 }} />
      </div>
      <input
        type="range"
        className="slin"
        data-hand
        min={0}
        max={u.w - 1}
        step={1}
        tabIndex={-1}
        aria-label={it.setting}
        value={Math.min(u.w - 1, Math.round(u.w * v))}
        onChange={e => set(+e.currentTarget.value)}
        onKeyDown={e => e.preventDefault()} // the menu's own keys (Left/Right fire the slider's buttons)
        onPointerMove={onHover}
      />
    </div>
  )
}

function useFit(ref: RefObject<HTMLElement | null>) {
  const [s, setS] = useState(1)
  useLayoutEffect(() => {
    // measured before the first paint, so the first frame is already scaled to the window
    setS(ref.current!.clientWidth / 640)
    const ro = new ResizeObserver(([e]) => setS(e.contentRect.width / 640))
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [ref])
  return s
}

/* The game draws its own cursor (app.txt <mouse>): the arrow sprite, or the hand while a widget that sets it is hovered
   (UILink, UIBitmapLink, UILevelMark, UIGate, UISlider: each calls the cursor setter with 1 in its hover test; the frame
   starts back at 0), each a cell of <image> with its hot spot (px, py). `moved` is when the mouse last moved (performance.now),
   and `n` counts the moves. */
function useCursor() {
  const [c, setC] = useState<{ x: number; y: number; hand: boolean; moved: number; n: number } | null>(null)
  const handlers = {
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch') return
      const r = e.currentTarget.getBoundingClientRect(),
        k = r.width / 640
      const x = (e.clientX - r.left) / k,
        y = (e.clientY - r.top) / k,
        hand = !!(e.target as Element).closest('button,[data-hand],input[type=range]')
      setC(prev => ({ x, y, hand, moved: performance.now(), n: (prev?.n ?? 0) + 1 }))
    },
    onPointerLeave: () => setC(null),
  }
  return [c, handlers] as const
}

export default function App() {
  const wrap = useRef<HTMLDivElement>(null)
  const scale = useFit(wrap)
  const page = useStore(s => s.page)
  const pageId = useStore(s => s.pageId)
  const leaving = useStore(s => s.leaving)
  const profiles = useStore(s => s.profiles)
  const active = useStore(s => s.active)
  const fullscreen = useStore(s => s.fullscreen)
  const started = useStore(s => s.started)
  const unlocked = useStore(s => s.unlocked)
  const prog = useStore(s => s.prog)
  const extra = useStore(s => s.extra)
  const mapDot = useStore(s => s.mapDot)
  const go = useStore(s => s.go)
  const scores = useStore(s => s.scores)
  const hsPage = useStore(s => s.hsPage)
  const shop = useStore(s => s.shop)
  // the overworld's clock (dialog manager +0xb4) while a world's unlock plays
  const [pageT, setPageT] = useState(0)
  useEffect(() => {
    setPageT(0)
    if (page !== 'overworld_map' || justUnlocked < 0) return
    const start = performance.now()
    let raf = 0
    const f = (now: number) => {
      const t = (now - start) / 33.333
      setPageT(t)
      if (t < 200) raf = requestAnimationFrame(f)
    }
    raf = requestAnimationFrame(f)
    return () => {
      cancelAnimationFrame(raf)
      clearJustUnlocked()
    }
  }, [page])
  const mapFade = useStore(s => s.mapFade)
  const levelPage = useStore(s => s.levelPage)
  const ctx = {
    profiles,
    started,
    active,
    fullscreen,
    unlocked: prog?.unlocked ?? unlocked,
    prog,
    extra,
    mapDot,
    scores,
    hsPage,
    shop,
    justUnlocked,
    mapFade,
    pageT,
  }
  const [cursor, cursorHandlers] = useCursor()
  /* the app's keys (0x438d80) that work everywhere: F switches the screen mode, H opens the help (the level also pauses
     on F: Level). Not on a page that takes typing (the original reads them while a name is typed, too). */
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (takesKeyboard(page) || isRepeat(e)) return
      if (e.code === 'KeyF') void setFullscreen(!isFullscreen())
      else if (e.code === 'KeyH') useStore.getState().go({ target: 'show_help' })
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [page])
  /* Escape follows the page's key="27" link (ui.txt); arrows/Enter are the page's own (Page) */
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || page === 'level' || takesKeyboard(page)) return
      if (isRepeat(e)) {
        e.preventDefault()
        return
      } // the WndProc drops auto-repeat
      const t = escapeTarget(page)
      if (t) {
        e.preventDefault()
        go({ target: t })
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [page, go])
  /* the paw cursor only while the page has focus: without focus the keyboard does not reach it either */
  const [focused, setFocused] = useState(() => document.hasFocus())
  useEffect(() => {
    const on = () => setFocused(true),
      off = () => setFocused(false)
    window.addEventListener('focus', on)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('focus', on)
      window.removeEventListener('blur', off)
    }
  }, [])
  /* the mouse button (0x481ea0(1)): a link under the mouse draws with its pushedfont while it is down (0x465aa0) */
  const [down, setDown] = useState(false)
  useEffect(() => {
    const d = (e: globalThis.PointerEvent) => {
        if (e.button === 0) setDown(true)
      },
      u = (e: globalThis.PointerEvent) => {
        if (e.button === 0) setDown(false)
      },
      off = () => setDown(false)
    window.addEventListener('pointerdown', d)
    window.addEventListener('pointerup', u)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('pointerdown', d)
      window.removeEventListener('pointerup', u)
      window.removeEventListener('blur', off)
    }
  }, [])
  // each page's UIMusic (the level sets its own track)
  useEffect(() => {
    if (page !== 'level') {
      musicForPage(page)
      return voiceForPage(page)
    }
  }, [page])
  // levelsummary: "hint: press space bar to skip this screen"
  useEffect(() => {
    if (page !== 'levelsummary') return
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isRepeat(e)) {
        e.preventDefault()
        go({ target: 'nextlevel' })
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [page, go])
  return (
    <div id="wrap" ref={wrap}>
      <div
        id="stage"
        className={[focused ? 'own-cursor' : '', down ? 'down' : ''].join(' ').trim() || undefined}
        style={{ transform: `scale(${scale})` }}
        {...cursorHandlers}
      >
        {leaving.map(l => (
          <Page key={l.id} name={l.name} ctx={l.ctx} leaving />
        ))}
        <Page key={pageId} name={page} ctx={ctx} />
        <MenuTip />
        {cursor &&
          focused &&
          (() => {
            const k = cursorArt()[cursor.hand ? 'hand' : 'arrow']
            /* 0x439729: the cursor is drawn only while the mouse has moved within 300 ticks (app+0xf10c counts the ticks it
               stays put), or while a page is up or fading (0x45a200). Each move remounts the image (key), restarting the
               countdown; when hiding becomes possible later, the time already spent still counts. */
            const idle = page === 'level' && !levelPage && leaving.length === 0
            const hide = idle ? { animationDelay: `${10000 - (performance.now() - cursor.moved)}ms` } : {}
            return (
              <img
                key={`cursor${cursor.n}`}
                className={idle ? 'cursor idle' : 'cursor'}
                src={ASSETS[k.key]}
                alt=""
                style={{ left: cursor.x - k.px, top: cursor.y - k.py, ...hide }}
              />
            )
          })()}
      </div>
    </div>
  )
}
