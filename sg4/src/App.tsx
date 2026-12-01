/* The page: the game's 800x600 window as a stage, scaled uniformly to fit and centred, showing the frames the game draws
   (Frame.tsx). The game draws its own cursor. */
import { useLayoutEffect, useState, type Ref } from 'react'
import Frame from './Frame.tsx'
import { H, W } from './engine/gfx.ts'

export default function App({ stage }: { stage: Ref<HTMLDivElement> }) {
  const [k, setK] = useState(1)
  useLayoutEffect(() => {
    const fit = () => setK(Math.min(innerWidth / W, innerHeight / H))
    fit()
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [])
  return (
    <div ref={stage} className="stage" style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${k})` }}>
      <Frame />
    </div>
  )
}
