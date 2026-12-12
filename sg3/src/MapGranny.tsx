import { useStore } from './store.ts'
import { menuTipArt } from './MenuTip.tsx'
/* UIGranny (0x468890): Granny's marker on the world map. She walks the queued dots in straight segments; a segment takes
   length / 2 ticks (length / 4 with the walking stick); the set follows the walking direction; "walk" while moving and
   "idle" (or "walkingstick_idle") at rest. Drawn bottom-centre on the point, through the game's animation code: an
   element, its frame. */
import { useEffect, useRef, useState } from 'react'
import { AnimSet, type Frame } from './game/anim.ts'
import FrameEl from './FrameEl.tsx'
import { image, type Img } from './archive.ts'
import { child, textOf, type XNode } from './xml.ts'
import type { World } from './worldmap.ts'

/* the parsed animations and art are shared; each marker gets its own AnimSets (a page that is leaving still runs its marker,
   and a shared set let its walk play on under the new page's resting Granny) */
const data = new WeakMap<XNode, Promise<{ anims: Record<string, string>; left: Img[]; right: Img[] }>>()
/** the marker's set: its UIGranny's <animator> */
function loadSets(b: XNode) {
  let d = data.get(b)
  if (!d)
    data.set(
      b,
      (d = (async () => {
        const anims: Record<string, string> = {}
        for (const k of child(b, 'animations')?.kids ?? []) anims[k.tag] = textOf(k)
        const art = async (tag: string): Promise<Img[]> =>
          Promise.all((child(b, tag)?.kids ?? []).map(k => image({ b: k.attrs.bitmap, a: k.attrs.alphamap })))
        return { anims, left: await art('art_left'), right: await art('art_right') }
      })()),
    )
  return d.then(x => ({ l: new AnimSet(x.anims, x.left), r: new AnimSet(x.anims, x.right) }))
}

export default function MapGranny({
  animator,
  world,
  at: pos,
  path,
  stick,
  onArrive,
  onPass,
}: {
  animator: XNode
  world: World
  at: number
  path: number[]
  stick: boolean
  onArrive: (n: number) => void
  onPass?: (n: number) => void
}) {
  const [shown, setShown] = useState<{ fr: Frame | null; x: number; y: number }>({ fr: null, x: 0, y: 0 })
  const st = useRef({ x: 0, y: 0, from: { x: 0, y: 0 }, queue: [] as number[], t: 0, right: true, moving: false, init: false })
  const arrive = useRef(onArrive)
  arrive.current = onArrive
  const pass = useRef(onPass)
  pass.current = onPass
  useEffect(() => {
    const s = st.current,
      p = world.nodes.get(pos)
    if (!s.init && p) {
      s.x = p.x
      s.y = p.y
      s.init = true
    }
    if (path.length) {
      s.queue = [...path]
      s.from = { x: s.x, y: s.y }
      s.t = 0
    }
  }, [path, pos, world])
  useEffect(() => {
    let raf = 0,
      last = performance.now(),
      alive = true
    loadSets(animator).then(({ l, r }) => {
      const state = st.current,
        anim = state.moving ? (stick ? 'walkingstick_walk' : 'walk') : stick ? 'walkingstick_idle' : 'idle'
      l.play(anim)
      r.play(anim)
      const tick = (now: number) => {
        if (!alive) return
        // a blocking tip freezes the page (the main loop hands the dialogs dt 0)
        const tip = useStore.getState().menuTip
        const dt = tip && menuTipArt(tip)?.blocking ? 0 : (now - last) / 33.333
        last = now
        const s = st.current
        const target = s.queue.length ? world.nodes.get(s.queue[0]) : null
        if (target) {
          if (s.t === 0 && !s.moving) pass.current?.(s.queue[0]) // +0x4c: set to the dot she sets off for
          const len = Math.hypot(target.x - s.from.x, target.y - s.from.y)
          const dur = Math.max((len / 2) * (stick ? 0.5 : 1), 0.0001)
          s.t += dt
          const k = Math.min(s.t / dur, 1)
          if (target.x !== s.from.x) s.right = target.x > s.from.x
          s.x = s.from.x + (target.x - s.from.x) * k
          s.y = s.from.y + (target.y - s.from.y) * k
          if (!s.moving) {
            l.play(stick ? 'walkingstick_walk' : 'walk')
            r.play(stick ? 'walkingstick_walk' : 'walk')
            s.moving = true
          }
          if (k >= 1) {
            const n = s.queue.shift()!
            s.from = { x: target.x, y: target.y }
            s.t = 0
            if (s.queue.length) pass.current?.(s.queue[0]) // next segment: +0x4c = its dot
            if (!s.queue.length) {
              s.moving = false
              l.play(stick ? 'walkingstick_idle' : 'idle')
              r.play(stick ? 'walkingstick_idle' : 'idle')
              arrive.current(n)
            }
          }
        } else if (!l.cur) {
          l.play(stick ? 'walkingstick_idle' : 'idle')
          r.play(stick ? 'walkingstick_idle' : 'idle')
        }
        const set = s.right ? r : l
        set.advance(dt, true)
        setShown({ fr: set.frame(), x: Math.trunc(s.x), y: Math.trunc(s.y) })
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
    }
  }, [world, stick, animator])
  return <FrameEl fr={shown.fr} x={shown.x} y={shown.y} />
}
