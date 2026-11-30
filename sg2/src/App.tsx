/* The game's window: one canvas for everything drawn (the game, the menus' pictures), the frame's text over it as
   elements in the game's web fonts, and the cursor on its own canvas on top. One frame a display refresh, as the
   framework's loop (0x42a6xx) runs one a vertical blank: dt is the time since the last frame in ticks of 1/30 s
   (milliseconds * 0.03), averaged with the last frame's. The mouse is sampled for the frame like the framework's
   (0x456510): where it is, whether button 1 is held, and whether it was pressed since the last frame. */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { App as Application } from './app.ts'
import { mouse, cursor, type Text, type FrameTexts } from './menu.ts'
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

export default function App({ app }: { app: Application }) {
  const wrap = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLCanvasElement>(null)
  const hudCanvas = useRef<HTMLCanvasElement>(null)
  const overCanvas = useRef<HTMLCanvasElement>(null)
  const top = useRef<HTMLCanvasElement>(null)
  const scale = useFit(wrap)
  const [shown, setShown] = useState<FrameTexts>({ layers: [[], [], []], clip: null })
  const texts = shown.layers
  useEffect(() => {
    const g = screen.current!.getContext('2d')!,
      hg = hudCanvas.current!.getContext('2d')!,
      og = overCanvas.current!.getContext('2d')!,
      tg = top.current!.getContext('2d')!
    const cur = app.cursor
    let raf = 0,
      last = 0,
      dt = 1,
      pressed = false, // pressed since the last frame (app+0x2ec)
      seen = { x: -1, y: -1 }, // app+0x20f8 / +0x20fc: where the mouse was
      still = 0 // app+0x2100: ticks it has stayed there
    const frame = (now: number) => {
      if (last) dt = Math.fround((now - last) * 0.03 + dt) * 0.5
      last = now
      mouse.pressed = pressed
      pressed = false
      g.fillStyle = '#000'
      g.fillRect(0, 0, 640, 480)
      hg.clearRect(0, 0, 640, 480)
      og.clearRect(0, 0, 640, 480)
      setShown(app.frame({ world: g, hud: hg, over: og }, dt))
      // the music's fades (0x458f60), with dt at most 10
      musicTick(dt <= 10 ? dt : 10)
      // the cursor: hidden once the mouse has stayed put for 300 ticks with no page up (0x41c380)
      if (mouse.x === seen.x && mouse.y === seen.y) still = Math.fround(still + dt)
      else {
        seen = { x: mouse.x, y: mouse.y }
        still = 0
      }
      tg.clearRect(0, 0, 640, 480)
      if (0 <= mouse.x && (still < 300 || app.menu.busy())) {
        const c = cursor.hand ? cur.hand : cur.arrow
        tg.drawImage(ART[cur.art.key].el, c.x, c.y, c.w, c.h, mouse.x - c.px, mouse.y - c.py, c.w, c.h)
      }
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
      if (e.button === 0) {
        mouse.held = true
        pressed = true
      }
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
  }, [app])
  return (
    <div id="wrap" ref={wrap}>
      <div id="stage" ref={stage} style={{ transform: `scale(${scale})` }}>
        {/* the frame's layers, each picture under its own words, as the game draws them one after the other: the level,
            the HUD, then the tips and the menus (the words are page elements, so a layer's words would otherwise sit over
            everything drawn after them) */}
        <canvas className="bg" ref={screen} width={640} height={480} />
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
        <canvas className="bg" ref={hudCanvas} width={640} height={480} />
        {texts[1].map((t, i) => (
          <TextAt key={'h' + i} t={t} />
        ))}
        <canvas className="bg" ref={overCanvas} width={640} height={480} />
        {texts[2].map((t, i) => (
          <TextAt key={'m' + i} t={t} />
        ))}
        <canvas className="bg" ref={top} width={640} height={480} />
      </div>
    </div>
  )
}
