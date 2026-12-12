/* The one-time tips the menus open (0x422940 -> 0x41fa30 -> Tip 0x472ad0): /tips/tips/<name> drawn with its template
   (window art at (x - offset.x, y - offset.y), its strings centred in the template's text rect, one font height each),
   growing in at 20 % per tick and shrinking out the same way (0x4732f0), the template's soundfx when it is made.
   A blocking tip freezes the page (the main loop gives it dt 0). After 60 ticks (DAT_004ec3a4), strings/press_any_key
   blinks at (320 - w/2, 240) in the HUD's font (the app's +0x53c +0xc) while sin(clock * 0.2) > 0, and a mouse button or a key closes it (0x41f980). */
import { useEffect, useRef, useState } from 'react'
import { node, val } from './db.ts'
import { child } from './xml.ts'
import { tipWindowArt, fontOf, hudTextFont } from './ui.ts'
import type { FontName } from './types.ts'
import { ASSETS } from './assetmap.ts'
import { fonts, textWidth } from './layout.ts'
import { sfx } from './audio.ts'
import { useStore } from './store.ts'
import { Scaled } from './App.tsx'
import { isRepeat } from './keyRepeat.ts'

export type TipArt = {
  key: string
  w: number
  h: number
  x: number
  y: number
  ox: number
  oy: number
  rect: number[]
  strings: string[]
  /** its <font> (the template's) */
  font: FontName
  sound?: string
  blocking: boolean
}

/** the tip's resolved node (its template merged in by the db) */
export function menuTipArt(name: string): TipArt | null {
  const n = node('tips/tips/' + name)
  if (!n) return null
  const art = tipWindowArt(n)
  if (!art) return null
  const r = child(n, 'rect'),
    o = child(n, 'offset')
  return {
    ...art,
    x: +(n.attrs.x ?? 0),
    y: +(n.attrs.y ?? 0),
    ox: +(o?.attrs.x ?? 0),
    oy: +(o?.attrs.y ?? 0),
    rect: [+(r?.attrs.x ?? 0), +(r?.attrs.y ?? 0), +(r?.attrs.w ?? 0), +(r?.attrs.h ?? 0)],
    strings: (child(n, 'strings')?.kids ?? []).map(k => k.text.replace(/\r/g, '').trim()),
    font: fontOf(child(n, 'font'))!,
    sound: child(n, 'soundfx')?.attrs.file,
    blocking: (parseInt(n.attrs.blocking ?? '0', 10) || 0) !== 0,
  }
}

export default function MenuTip() {
  const name = useStore(s => s.menuTip)
  const [scale, setScale] = useState(0)
  const [wait, setWait] = useState(60)
  const [clock, setClock] = useState(0)
  const open = useRef(true)
  const art = name ? menuTipArt(name) : null
  useEffect(() => {
    if (!name) return
    open.current = true
    let s = 0,
      w = 60,
      c = 0,
      last = performance.now(),
      raf = 0
    const sound = menuTipArt(name)?.sound
    if (sound) sfx(sound) // 0x472ad0: the soundfx as the window is made
    setScale(0)
    setWait(60)
    const step = (now: number) => {
      const rawDt = (now - last) / 33.333
      last = now
      const dt = rawDt > 1 ? 1 : rawDt
      s = open.current ? Math.min(100, s + dt * 20) : s - dt * 20
      w -= rawDt
      c += rawDt
      setScale(s)
      setWait(w)
      setClock(c)
      if (s < 0) {
        useStore.setState({ menuTip: null })
        return
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    const close = () => {
      if (w < 0) open.current = false
    }
    const key = (e: KeyboardEvent) => {
      if (!isRepeat(e)) close()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', close, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', close, true)
    }
  }, [name])
  if (!name || !art) return null
  const k = Math.max(0, scale) / 100
  const left = art.x - art.ox,
    top = art.y - art.oy
  const [rx, ry, rw, rh] = art.rect,
    lh = fonts[art.font].h
  let ty = ry + ((rh >> 1) - ((lh * art.strings.length) >> 1))
  const press = val(node('strings'), 'press_any_key') ?? ''
  return (
    <div className="maptip">
      {k > 0 && (
        <div
          style={{
            position: 'absolute',
            left: left + (art.w - art.w * k) / 2,
            top: top + (art.h - art.h * k) / 2,
            transform: `scale(${k})`,
            transformOrigin: '0 0',
          }}
        >
          <img className="bm" src={ASSETS[art.key]} alt="" style={{ left: 0, top: 0 }} />
          {art.strings.map((s, i) => {
            const w = textWidth(art.font, s),
              lineTop = ty
            ty += lh
            return <Scaled key={i} text={s} font={art.font} left={(rw >> 1) - (w >> 1) + rx} top={lineTop} />
          })}
        </div>
      )}
      {art.blocking && wait < 0 && Math.sin(clock * 0.2) > 0 && (
        <Scaled text={press} font={hudTextFont()} left={0x140 - (textWidth(hudTextFont(), press) >> 1)} top={0xf0} />
      )}
    </div>
  )
}
