/* An animation's frame as a page element: its region of its art at (x - ax, y - ay), as AnimSet.draw blits it
   (0x4037a0). */
import type { Frame } from './game/anim.ts'

/** each art's picture as a URL for the elements, made once */
const urls = new WeakMap<HTMLCanvasElement, string>()
function urlOf(c: HTMLCanvasElement) {
  let u = urls.get(c)
  if (u === undefined) urls.set(c, (u = c.toDataURL('image/png')))
  return u
}

export default function FrameEl({ fr, x, y }: { fr: Frame | null; x: number; y: number }) {
  if (!fr || fr.sw <= 0 || fr.sh <= 0) return null
  return (
    <div
      className="bm"
      style={{
        left: x - fr.ax,
        top: y - fr.ay,
        width: fr.sw,
        height: fr.sh,
        backgroundImage: `url(${urlOf(fr.img.el)})`,
        backgroundPosition: `${-fr.sx}px ${-fr.sy}px`,
        backgroundRepeat: 'no-repeat',
      }}
    />
  )
}
