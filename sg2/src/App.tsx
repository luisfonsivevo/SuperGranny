/* The game's window: while a level is drawn, its canvases (the level, the HUD, the tips) with their text over each as
   elements in the game's web fonts; the menus' pictures and text, the background tile under them and the cursor are the
   page's elements, never a canvas: with no level drawn there is no canvas at all. One frame a display refresh, as the
   framework's loop (0x42a6xx) runs one a vertical blank: dt is the time since the last frame in ticks of 1/30 s
   (milliseconds * 0.03), averaged with the last frame's. The mouse is sampled for the frame like the framework's
   (0x456510): where it is and whether button 1 is held; the boxes the game tests it in are buttons, whose own events say
   whether the pointer is over one and which one was pressed since the last frame. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { App as Application } from './app.ts'
import {
  mouse,
  cursor,
  opaque,
  urlOf,
  Paint,
  pointer,
  takeHits,
  type Hit,
  type Pic,
  type Text,
  type FrameTexts,
  type Backdrop,
} from './menu.ts'
import { musicTick } from './audio.ts'
import { isRepeat } from './keyRepeat.ts'
import { ART } from './assetmap.ts'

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

function TextAt({ t }: { t: Text }) {
  return (
    <div
      className="gt"
      style={{
        fontFamily: `"${t.font.family}"`,
        fontSize: t.font.h + 'px',
        lineHeight: t.font.h + 'px',
        transform: `translate(${t.x}px, ${t.y}px)`,
        opacity: t.alpha === undefined ? undefined : t.alpha / 255,
      }}
    >
      <span>{t.text}</span>
    </div>
  )
}

/** a menu picture: its image's region at its place and size, or its colour's box */
function PicAt({ p }: { p: Pic }) {
  const s: CSSProperties = { left: p.x, top: p.y, width: p.w, height: p.h }
  if (p.alpha < 1) s.opacity = p.alpha
  if ('fill' in p) s.background = p.fill
  else {
    const kx = p.w / p.sw,
      ky = p.h / p.sh
    s.backgroundImage = `url(${urlOf(p.el)})`
    s.backgroundSize = `${p.el.width * kx}px ${p.el.height * ky}px`
    s.backgroundPosition = `${-p.sx * kx}px ${-p.sy * ky}px`
  }
  return <div className="pic" style={s} />
}
/** the menus' background tile (0x41c380): tiles from (o - w, o - h), as far right as o + w * ftol(640 / w) */
function BackdropAt({ b }: { b: Backdrop }) {
  return (
    <div
      className="pic"
      style={{
        left: 0,
        top: 0,
        width: Math.min(640, b.o + b.w * Math.trunc(640 / b.w)),
        height: 480,
        backgroundImage: `url(${urlOf(ART[b.key].el)})`,
        backgroundPosition: `${b.o}px ${b.o}px`,
        backgroundRepeat: 'repeat',
      }}
    />
  )
}
/** ids for the boxes' buttons, one per thing tested, for as long as it lives */
const ids = new WeakMap<object, number>()
let lastId = 0
const idOf = (o: object) => {
  let i = ids.get(o)
  if (i === undefined) ids.set(o, (i = ++lastId))
  return i
}
/** a box the game tests the mouse in: a button over its pixels. The pointer entering and leaving it is the pointer over
    the box; a left press on it, the box pressed (the frame reads both) */
function HitAt({ h, press }: { h: Hit; press: (key: object) => void }) {
  const key = h.key
  const ref = useRef<HTMLButtonElement>(null)
  // come under a pointer that stays put (a page opening under it): over it once the page has it hovered; gone from the
  // page with the pointer over it: no longer over it
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (ref.current?.matches(':hover')) pointer.over = key
    })
    return () => {
      cancelAnimationFrame(raf)
      if (pointer.over === key) pointer.over = null
    }
  }, [key])
  const enter = () => (pointer.over = key)
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      className="hit"
      style={{ left: h.x, top: h.y, width: Math.max(0, h.w), height: Math.max(0, h.h) }}
      onPointerEnter={enter}
      onPointerMove={enter}
      onPointerLeave={() => {
        if (pointer.over === key) pointer.over = null
      }}
      onPointerDown={e => {
        enter()
        if (e.button === 0) press(key)
      }}
    />
  )
}
/** a canvas of the level's, shown while the level is drawn */
function CanvasAt({ el }: { el: HTMLCanvasElement }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    if (el.parentNode !== d) d.replaceChildren(el)
  }, [el])
  return <div ref={ref} />
}
const surface = () => Object.assign(document.createElement('canvas'), { width: 640, height: 480, className: 'bg' })
/** a menu picture that covers the window with opaque pixels: nothing under it shows */
const covers = (p: Pic) =>
  p.alpha >= 1 &&
  p.x <= 0 &&
  p.y <= 0 &&
  p.x + p.w >= 640 &&
  p.y + p.h >= 480 &&
  ('fill' in p ? /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(p.fill) : p.sx >= 0 && p.sy >= 0 && opaque(p.el))

export default function App({ app }: { app: Application }) {
  const wrap = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  // the level's canvases: drawn each frame, on the page only while the level is drawn
  const [cv] = useState(() => ({ world: surface(), hud: surface(), over: surface() }))
  const scale = useFit(wrap)
  const [shown, setShown] = useState<FrameTexts>({ layers: [[], [], []], clip: null, level: false, pics: [], backdrop: null })
  const [cursorAt, setCursorAt] = useState<{ x: number; y: number; hand: boolean } | null>(null)
  const [hitBoxes, setHitBoxes] = useState<Hit[]>([])
  // a box pressed since the last frame
  const pressedOn = useRef<object | null>(null)
  const texts = shown.layers
  useEffect(() => {
    const g = cv.world.getContext('2d')!,
      hg = cv.hud.getContext('2d')!,
      og = cv.over.getContext('2d')!
    let raf = 0,
      last = 0,
      dt = 1,
      seen = { x: -1, y: -1 }, // app+0x20f8 / +0x20fc: where the mouse was
      still = 0 // app+0x2100: ticks it has stayed there
    const frame = (now: number) => {
      if (last) dt = Math.fround((now - last) * 0.03 + dt) * 0.5
      last = now
      // the box pressed since the last frame (app+0x2ec's press, on the box's button)
      pointer.pressed = pressedOn.current
      pressedOn.current = null
      g.fillStyle = '#000'
      g.fillRect(0, 0, 640, 480)
      hg.clearRect(0, 0, 640, 480)
      og.clearRect(0, 0, 640, 480)
      setShown(app.frame({ world: g, hud: hg, over: og, menu: new Paint() }, dt))
      // the music's fades (0x458f60), with dt at most 10
      musicTick(dt <= 10 ? dt : 10)
      setHitBoxes(takeHits())
      // the cursor: hidden once the mouse has stayed put for 300 ticks with no page up (0x41c380)
      if (mouse.x === seen.x && mouse.y === seen.y) still = Math.fround(still + dt)
      else {
        seen = { x: mouse.x, y: mouse.y }
        still = 0
      }
      setCursorAt(0 <= mouse.x && (still < 300 || app.menu.busy()) ? { x: mouse.x, y: mouse.y, hand: cursor.hand } : null)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    const at = (e: PointerEvent) => {
      const r = stage.current!.getBoundingClientRect(),
        k = r.width / 640
      mouse.x = Math.trunc((e.clientX - r.left) / k)
      mouse.y = Math.trunc((e.clientY - r.top) / k)
    }
    const move = (e: PointerEvent) => at(e)
    const down = (e: PointerEvent) => {
      at(e)
      if (e.button === 0) mouse.held = true
    }
    const up = (e: PointerEvent) => {
      at(e)
      if (e.button === 0) mouse.held = false
    }
    const leave = () => {
      mouse.x = mouse.y = -1
    }
    const key = (e: KeyboardEvent) => {
      // WM_CHAR (0x45a4c0, repeats too): a typed character for the page's text input
      const ch = e.key === 'Backspace' ? '\b' : e.key === 'Enter' ? '\r' : e.key.length === 1 ? e.key : ''
      const typing = app.menu.typingNow()
      if (ch) {
        if (e.key === 'Backspace') e.preventDefault()
        app.menu.char(ch)
      }
      if (typing) {
        // the name field's exclusive listener takes every key (menu.ts typingNow)
        if (e.code === 'Space' || e.code === 'Enter') e.preventDefault()
        return
      }
      if (isRepeat(e)) return // the window procedure drops auto-repeat
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'BrowserBack'].includes(e.code))
        e.preventDefault()
      app.key(e.code)
      app.menu.key(e.code)
      app.game?.key(e.code, true)
    }
    const keyUp = (e: KeyboardEvent) => app.game?.key(e.code, false)
    const blur = () => {
      mouse.held = false
      app.deactivate()
    }
    const vis = () => {
      if (document.hidden) blur()
    }
    const focus = () => app.activate()
    const el = stage.current!
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    el.addEventListener('pointerleave', leave)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    document.addEventListener('visibilitychange', vis)
    return () => {
      document.removeEventListener('visibilitychange', vis)
      cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      el.removeEventListener('pointerleave', leave)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
    }
  }, [app, cv])
  // a menu picture covering the window hides the level under it: its canvases are not shown then
  const level = shown.level && !shown.pics.some(covers)
  const cur = app.cursor
  const c = cursorAt && (cursorAt.hand ? cur.hand : cur.arrow)
  return (
    <div id="wrap" ref={wrap}>
      <div id="stage" ref={stage} style={{ transform: `scale(${scale})` }}>
        {/* the frame's layers, each picture under its own words, as the game draws them one after the other: the level,
            the HUD, then the tips and the menus (the words are page elements, so a layer's words would otherwise sit over
            everything drawn after them) */}
        {shown.backdrop && <BackdropAt b={shown.backdrop} />}
        {level && <CanvasAt el={cv.world} />}
        <div
          className="tl"
          style={
            shown.clip
              ? {
                  clipPath: `inset(${shown.clip.y}px ${640 - shown.clip.x - shown.clip.w}px ${480 - shown.clip.y - shown.clip.h}px ${shown.clip.x}px)`,
                }
              : undefined
          }
        >
          {texts[0].map((t, i) => (
            <TextAt key={'w' + i} t={t} />
          ))}
        </div>
        {level && <CanvasAt el={cv.hud} />}
        {texts[1].map((t, i) => (
          <TextAt key={'h' + i} t={t} />
        ))}
        {level && <CanvasAt el={cv.over} />}
        {shown.pics.map((p, i) => (
          <PicAt key={'p' + i} p={p} />
        ))}
        {texts[2].map((t, i) => (
          <TextAt key={'m' + i} t={t} />
        ))}
        {hitBoxes.map(h => (
          <HitAt key={idOf(h.key)} h={h} press={k => (pressedOn.current = k)} />
        ))}
        {c && cursorAt && (
          <PicAt
            p={{
              el: ART[cur.art.key].el,
              sx: c.x,
              sy: c.y,
              sw: c.w,
              sh: c.h,
              x: cursorAt.x - c.px,
              y: cursorAt.y - c.py,
              w: c.w,
              h: c.h,
              alpha: 1,
            }}
          />
        )}
      </div>
    </div>
  )
}
