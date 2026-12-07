/* The page: the game's 800x600 window as a stage, scaled uniformly to fit and centred, showing the frames the game draws
   (View.tsx). The game's cursor replaces the system's while the page has the focus, as in SG3 (App.tsx there): the
   pointer's place over the stage, in the stage's pixels, and the focus are kept for it (pointerStore). */
import { useEffect, useLayoutEffect, useState, type PointerEvent, type Ref } from 'react'
import { useStore } from 'zustand'
import View from './View.tsx'
import { H, W } from './engine/gfx.ts'
import { pointerStore } from './store.ts'

export default function App({ stage }: { stage: Ref<HTMLDivElement> }) {
  const [k, setK] = useState(1)
  useLayoutEffect(() => {
    const fit = () => setK(Math.min(innerWidth / W, innerHeight / H))
    fit()
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [])
  useEffect(() => {
    const on = () => pointerStore.setState({ focused: true }),
      off = () => pointerStore.setState({ focused: false })
    window.addEventListener('focus', on)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('focus', on)
      window.removeEventListener('blur', off)
    }
  }, [])
  const focused = useStore(pointerStore, s => s.focused)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return
    const r = e.currentTarget.getBoundingClientRect()
    pointerStore.setState({ x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H, over: true })
  }
  return (
    <div
      ref={stage}
      className={focused ? 'stage own-cursor' : 'stage'}
      style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${k})` }}
      onPointerMove={move}
      onPointerDown={move}
      onPointerLeave={() => pointerStore.setState({ over: false })}
    >
      <View />
    </div>
  )
}
