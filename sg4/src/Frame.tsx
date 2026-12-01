/* The frame the game drew (engine/gfx.ts): its layers one over another in the 800x600 stage. A canvas layer is the
   canvas itself; a DOM layer's elements are boxes placed by their matrices, showing their image regions, colours or
   repeated images, with their alpha; the additive ones blend with what is under them (plus-lighter); a colour other
   than white multiplies the image through an SVG colour matrix, as the vertex colour multiplies the texture. */
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { useStore } from 'zustand'
import { frameStore } from './store.ts'
import type { DomOp } from './engine/gfx.ts'

const hex = (c: number) => c.toString(16).padStart(6, '0')
const tintId = (c: number) => 't' + hex(c)

function style(o: DomOp): CSSProperties {
  const s: CSSProperties = { width: o.w, height: o.h, transform: `matrix(${o.m.join(',')})` }
  if (o.alpha < 1) s.opacity = o.alpha
  if (o.add) s.mixBlendMode = 'plus-lighter'
  if (o.tint !== 0xffffff) s.filter = `url(#${tintId(o.tint)})`
  if (o.color !== undefined) s.background = o.color
  else if (o.repeat) {
    // a pattern: the image at its size, repeated across from the transform's origin
    s.backgroundImage = `url(${o.url})`
    s.backgroundRepeat = 'repeat-x'
    s.backgroundSize = `${o.iw}px ${o.ih}px`
    s.backgroundPosition = `${o.sx}px ${o.sy}px`
  } else {
    const kx = o.w / o.sw!,
      ky = o.h / o.sh!
    s.backgroundImage = `url(${o.url})`
    s.backgroundRepeat = 'no-repeat'
    s.backgroundSize = `${o.iw! * kx}px ${o.ih! * ky}px`
    s.backgroundPosition = `${-o.sx! * kx}px ${-o.sy! * ky}px`
  }
  return s
}

function CanvasLayer({ el }: { el: HTMLCanvasElement }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    if (el.parentNode !== d) d.replaceChildren(el)
  }, [el])
  return <div ref={ref} className="layer" />
}

function DomLayer({ ops }: { ops: DomOp[] }) {
  return (
    <div className="layer">
      {ops.map((o, i) => (
        <div key={i} className="op" style={style(o)} />
      ))}
    </div>
  )
}

export default function Frame() {
  const layers = useStore(frameStore, s => s.layers)
  const tints = new Set<number>()
  for (const l of layers) if (l.kind === 'dom') for (const o of l.ops) if (o.tint !== 0xffffff) tints.add(o.tint)
  let c = 0,
    d = 0
  return (
    <>
      <svg className="tints" aria-hidden="true">
        <defs>
          {[...tints].map(t => (
            <filter key={t} id={tintId(t)} colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values={`${((t >> 16) & 0xff) / 255} 0 0 0 0 0 ${((t >> 8) & 0xff) / 255} 0 0 0 0 0 ${(t & 0xff) / 255} 0 0 0 0 0 1 0`}
              />
            </filter>
          ))}
        </defs>
      </svg>
      {layers.map(l =>
        l.kind === 'canvas' ? <CanvasLayer key={'c' + c++} el={l.el} /> : <DomLayer key={'d' + d++} ops={l.ops} />,
      )}
    </>
  )
}
