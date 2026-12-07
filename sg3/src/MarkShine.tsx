/* A hidden map mark's shine (UILevelMark, hidden="1": the secret levels, whose mark art is see-through). Its init (0x45ddd0)
   gives it a "game/fx/shine" effect and a wait of rand() / 32767 * 60 ticks (0x4c8a20); its draw (0x466950) counts the
   wait down and, when it runs out, plays "shine" once at the mark's bottom centre; when that ends the next wait is
   rand() / 32767 * 300 ticks (0x4c47d0). The wait only runs while the map is drawn. */
import { useEffect, useRef } from 'react'
import { AnimSet } from './game/anim.ts'
import { rand } from './game/float.ts'
import { image, text } from './archive.ts'
import { parseXml, at, child, textOf } from './xml.ts'
import { useStore } from './store.ts'
import { menuTipArt } from './MenuTip.tsx'

let data: Promise<{ anims: Record<string, string>; arts: Awaited<ReturnType<typeof image>>[] }> | null = null
function loadShine() {
  return (data ??= (async () => {
    const b = at(parseXml(text('assets/xml/animations.txt')), 'animations/shine_fx')
    const anims: Record<string, string> = {}
    for (const k of child(b, 'animations')?.kids ?? []) anims[k.tag] = textOf(k)
    const arts = await Promise.all((child(b, 'art')?.kids ?? []).map(k => image({ b: k.attrs.bitmap, a: k.attrs.alphamap })))
    return { anims, arts }
  })())
}

/** each hidden mark's wait (+0x98) and whether its shine is playing, kept while the page comes and goes, as the game's
    marks are made once */
const marks = new Map<string, { wait: number; set: AnimSet | null }>()

export default function MarkShine({ id, x, y }: { id: string; x: number; y: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let raf = 0,
      last = performance.now(),
      alive = true
    let m = marks.get(id)
    if (!m) {
      m = { wait: Math.fround((rand() / 32767) * 60), set: null }
      marks.set(id, m)
    }
    const st = m
    loadShine().then(({ anims, arts }) => {
      st.set ??= new AnimSet(anims, arts)
      const set = st.set
      const tick = (now: number) => {
        if (!alive) return
        // a blocking tip freezes the page (the main loop hands the dialogs dt 0)
        const tip = useStore.getState().menuTip
        const dt = tip && menuTipArt(tip)?.blocking ? 0 : (now - last) / 33.333
        last = now
        const g = ref.current?.getContext('2d')
        g?.clearRect(0, 0, 64, 64)
        let playing = false
        if (!(st.wait > 0)) {
          // the wait is out: the shine plays until its last frame
          playing = set.advance(dt, false)
          if (playing && g) set.draw(g as unknown as CanvasRenderingContext2D, 32, 48)
        }
        if (!playing) {
          const waiting = st.wait > 0
          st.wait = Math.fround(st.wait - dt)
          if (st.wait < 0) set.play('shine')
          if (!waiting) st.wait = Math.fround((rand() / 32767) * 300)
        }
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
    }
  }, [id])
  return (
    <canvas
      ref={ref}
      width={64}
      height={64}
      className="bm"
      style={{ position: 'absolute', left: x - 32, top: y - 48, pointerEvents: 'none' }}
    />
  )
}
