/* The frame on the page (scene.ts): its layers one over another in the 800x600 stage.
   - A canvas layer is the canvas the level was drawn into: the only canvases on the page, and only while the level
     shows (scene.ts leaves out those under a page covering the whole stage).
   - A menu's, modal screen's or the HUD's layer is its sprites and texts as elements, in the order the game draws
     them, each kept from frame to frame (keyed by the sprite, the text or the object), then its buttons and sliders:
     each an element over its collision box; the game's test of the box for the mouse is the pointer over the element
     or under another's over it (CollisionChunk.hit), as the game tests every box.
   - A sprite is its frame's region of its texture, placed as the game places its quad (its pivot at its place, scaled
     and turned about it, the view transform before that), with its alpha; additive ones blend with what is under them
     (plus-lighter); a colour other than white multiplies it (an SVG colour matrix, as the vertex colour multiplies the
     texture).
   - A text is real text in the game's font made a web font (engine/font.ts), one element a line, at the line's top
     left, as tall as the font times its scale, coloured by the same multiply.
   - The cursor is the cursor's sprite at the pointer, while the page has the focus (the system's arrow shows
     otherwise). */
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { frameStore, pointerStore } from './store.ts'
import type { Item, Layer, Segment, TextDraw } from './scene.ts'
import { opaque, outside, urlOf } from './engine/gfx.ts'
import { fonts } from './engine/font.ts'
import { frameQuad, type CollisionChunk, type SpriteQuad, type TextRenderChunk } from './engine/systems.ts'
import type { GameObject } from './engine/objects.ts'
import { UISlider, cursor } from './ui.ts'
import { UIDecoredLabel, UIFireworksFX, UILevelDot } from './mapui.ts'

/* ---- keys: an object's for as long as it lives ---- */
const ids = new WeakMap<object, number>()
let lastId = 0
function key(o: object) {
  let i = ids.get(o)
  if (i === undefined) ids.set(o, (i = ++lastId))
  return i
}

/* ---- the colours that multiply (each a filter, made when first used) ---- */
const hex = (c: number) => c.toString(16).padStart(6, '0')
const tints = new Set<number>()
function tint(rgb: number) {
  if (rgb === 0xffffff) return undefined
  tints.add(rgb)
  return `url(#t${hex(rgb)})`
}
function Tints() {
  return (
    <svg className="tints" aria-hidden="true">
      <defs>
        {[...tints].map(t => (
          <filter key={t} id={'t' + hex(t)} colorInterpolationFilters="sRGB">
            <feColorMatrix
              type="matrix"
              values={`${((t >> 16) & 0xff) / 255} 0 0 0 0 0 ${((t >> 8) & 0xff) / 255} 0 0 0 0 0 ${(t & 0xff) / 255} 0 0 0 0 0 1 0`}
            />
          </filter>
        ))}
      </defs>
    </svg>
  )
}

const identity = (m: number[]) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0

/** a sprite quad (quad, engine/gfx.ts): its texture region `dw` x `sh`, its pivot at (x, y), scaled and turned, the view
    transform `view` before that */
function Sprite({ q, view }: { q: SpriteQuad; view?: number[] }) {
  const kx = q.dw / q.sw
  const img = q.blend === 'opaque' ? opaque(q.tex.img) : q.tex.img
  const t: string[] = []
  if (view && !identity(view)) t.push(`matrix(${view.join(',')})`)
  t.push(`translate(${q.x}px,${q.y}px)`)
  if (q.rot) t.push(`rotate(${q.rot}deg)`)
  if (q.scale !== 1) t.push(`scale(${q.scale})`)
  t.push(`translate(${-q.px}px,${-q.py}px)`)
  const s: CSSProperties = {
    width: q.dw,
    height: q.sh,
    transform: t.join(' '),
    backgroundImage: `url(${urlOf(img)})`,
    backgroundSize: `${q.tex.w * kx}px ${q.tex.h}px`,
    backgroundPosition: `${-q.sx * kx}px ${-q.sy}px`,
    filter: tint(q.rgb),
  }
  // a region past the texture's edges: the texture repeats (D3D's wrap addressing)
  if (outside(q.tex, q.sx, q.sy, q.sw, q.sh)) s.backgroundRepeat = 'repeat'
  if (q.blend !== 'opaque' && q.alpha < 1) s.opacity = q.alpha
  if (q.blend === 'add') s.mixBlendMode = 'plus-lighter'
  if (q.blend === 'sub') {
    // reverse subtract (gfx.ts): the texture black over what is there, then that inverted, the texture added and
    // inverted again (1 - min(1, 1 - d + s) = max(0, d - s))
    const box: CSSProperties = { width: q.dw, height: q.sh, transform: s.transform, backdropFilter: 'invert(1)' }
    return (
      <>
        <div className="spr" style={{ ...s, filter: 'brightness(0)' }} />
        <div className="spr" style={box} />
        <div className="spr" style={{ ...s, mixBlendMode: 'plus-lighter' }} />
        <div className="spr" style={box} />
      </>
    )
  }
  return <div className="spr" style={s} />
}

/** a line of text, its top left at (x, y): each char as the game reads it (its low byte), in the font made of the game's
    font; a char whose pen moves back (none in the game's fonts) advances none in the web font, its text taking the
    rest back. It is laid out at the font's own size, its advances whole pixels, and then scaled, as the game scales
    each glyph's quad and its pen: laid out at the scaled size instead, the browser would round each glyph's place
    anew at each size, and a text growing or shrinking (UIMenuFX) would shake. */
function Text({ t }: { t: TextDraw }) {
  const { font, scale } = t
  const runs: ReactNode[] = []
  let run = ''
  for (let i = 0; i < t.s.length; i++) {
    const c = t.s.charCodeAt(i) & 0xff,
      a = font.advance(c)
    if (a >= 0) {
      run += String.fromCharCode(c)
      continue
    }
    if (run) runs.push(run)
    run = ''
    runs.push(
      <span key={i} style={{ marginRight: a }}>
        {String.fromCharCode(c)}
      </span>,
    )
  }
  if (run) runs.push(run)
  const h = font.height
  const s: CSSProperties = {
    transform: `translate(${t.x}px,${t.y}px)` + (scale !== 1 ? ` scale(${scale})` : ''),
    fontFamily: `"${font.family}"`,
    fontSize: h,
    lineHeight: h + 'px',
    filter: tint(t.rgb),
  }
  if (t.alpha < 1) s.opacity = t.alpha
  return (
    <div className="txt" style={s}>
      {runs}
    </div>
  )
}

/** a text chunk's lines (0x474560) */
function ChunkText({ c }: { c: TextRenderChunk }) {
  if (!c.text) return null
  const { a, lines } = c.layout()
  return (
    <>
      {lines.map((l, i) => (
        <Text key={i} t={{ font: c.font, s: l.s, x: l.x, y: l.y, scale: c.scale, rgb: c.color, alpha: a }} />
      ))}
    </>
  )
}

/** UILevelDot's paths (0x488620): the path texture along each way, its middle at its place, 32 high, the texture a
    128-pixel length of it, repeated */
function Paths({ dot }: { dot: UILevelDot }) {
  return (
    <>
      {dot.paths().map((p, i) => (
        <div
          key={i}
          className="path"
          style={{
            left: p.x - p.len / 2,
            top: p.y - 16,
            width: p.len,
            transform: `rotate(${p.rot}rad)`,
            backgroundImage: `url(${urlOf(p.tex.img)})`,
            opacity: Math.min(1, p.alpha),
          }}
        />
      ))}
    </>
  )
}

/** UILevelDot's window (0x47e9f0) */
function LevelWindow({ dot }: { dot: UILevelDot }) {
  const w = dot.window()
  if (!w) return null
  return (
    <>
      {w.frame && <Sprite q={w.frame} />}
      {w.lines.map((l, i) => (
        <Text key={i} t={{ font: fonts.main, s: l.s, x: l.x, y: l.y, scale: 1, rgb: 0xffffff, alpha: 1 }} />
      ))}
      {w.icon && <Sprite q={w.icon} />}
    </>
  )
}

/** UIDecoredLabel's frame (0x47cfa0, 0x413c40): nine quads of its 64 x 64 texture. The corners are its texels 0-24 and
    28-52 at their size, the edges and the middle its texels 24-28 stretched round the w x h middle; the texture's
    texels past 52 (dark, see-through) are never drawn. The nine pieces are put together into one picture (off the page)
    at the pixels the stage shows it at, each piece's edges at whole pixels there, and that picture is the element's: as
    separate pieces their edges blended with what is under them wherever the stage's scale put them between pixels, a
    line between each two, where the game's quads meet without one. */
const frames = new Map<string, string>()
function framePicture(img: CanvasImageSource, w: number, h: number, bw: number, bh: number, res: number) {
  const k = `${w},${h},${res}`
  let u = frames.get(k)
  if (u !== undefined) return u
  const pw = Math.round(w * res),
    ph = Math.round(h * res)
  const c = document.createElement('canvas')
  c.width = Math.max(1, pw)
  c.height = Math.max(1, ph)
  const g = c.getContext('2d')!
  const xs = [0, 24, 24 + bw, w].map(v => Math.round(v * res)),
    ys = [0, 24, 24 + bh, h].map(v => Math.round(v * res))
  const ss = [0, 24, 28],
    sl = [24, 4, 24]
  for (let r = 0; r < 3; r++)
    for (let col = 0; col < 3; col++) {
      const dw = xs[col + 1] - xs[col],
        dh = ys[r + 1] - ys[r]
      if (dw > 0 && dh > 0) g.drawImage(img, ss[col], ss[r], sl[col], sl[r], xs[col], ys[r], dw, dh)
    }
  u = c.toDataURL()
  // the frames of the last few sizes (a frame grows to its width over 0.3 seconds, then stays)
  if (frames.size > 64) frames.delete(frames.keys().next().value!)
  frames.set(k, u)
  return u
}
function DecoredFrame({ label }: { label: UIDecoredLabel }) {
  const b = label.frameBox()
  if (!b || b.alpha <= 0) return null
  const bw = Math.max(0, b.w),
    bh = Math.max(0, b.h)
  const w = 48 + bw,
    h = 48 + bh
  const res = Math.max(1, Math.ceil(Math.min(innerWidth / 800, innerHeight / 600) * devicePixelRatio))
  return (
    <div
      className="decor"
      style={{
        left: b.x,
        top: b.y,
        width: w,
        height: h,
        backgroundImage: `url(${framePicture(b.tex.img, w, h, bw, bh, res)})`,
        opacity: Math.min(1, b.alpha),
      }}
    />
  )
}

/** UIFireworksFX's emitters (0x47d460), each in turn (0x410c20): each particle a square of its texture's region (or of
    its colour, untextured), turned about its top left corner, those of an emitter that adds adding to what is under */
function Particles({ fx }: { fx: UIFireworksFX }) {
  const out: ReactNode[] = []
  fx.em.forEach((e, i) =>
    e.quads().forEach((p, j) => {
      const k = `${i}.${j}`
      if (!p.t) {
        const s: CSSProperties = {
          width: p.size,
          height: p.size,
          transform: `translate(${p.x}px,${p.y}px)` + (p.rot ? ` rotate(${p.rot}deg)` : ''),
          background: '#' + hex(p.rgb),
          opacity: Math.min(1, p.alpha),
        }
        if (p.blend === 'add') s.mixBlendMode = 'plus-lighter'
        out.push(<div key={k} className="spr" style={s} />)
        return
      }
      if (p.sw <= 0 || p.sh <= 0) return
      // the region at its height, as wide as high, then scaled to the square
      const q: SpriteQuad = {
        tex: p.t,
        sx: p.sx,
        sy: p.sy,
        sw: p.sw,
        sh: p.sh,
        x: p.x,
        y: p.y,
        px: 0,
        py: 0,
        scale: p.size / p.sh,
        rot: p.rot,
        alpha: p.alpha,
        rgb: p.rgb,
        blend: p.blend,
        dw: p.sh,
      }
      out.push(<Sprite key={k} q={q} />)
    }),
  )
  return <>{out}</>
}

/** an object's own drawing */
function Own({ o, pre }: { o: GameObject; pre: boolean }) {
  if (o instanceof UILevelDot) return pre ? <Paths dot={o} /> : <LevelWindow dot={o} />
  if (o instanceof UIDecoredLabel) return <DecoredFrame label={o} />
  if (o instanceof UIFireworksFX) return <Particles fx={o} />
  return null
}

function ItemView({ it, view }: { it: Item; view: number[] }) {
  if (it.k === 'spr') {
    const q = it.c.quad()
    return q && <Sprite q={q} view={view} />
  }
  if (it.k === 'txt') return <ChunkText c={it.c} />
  return <Own o={it.o} pre={it.k === 'pre'} />
}
const itemKey = (it: Item) => (it.k === 'spr' || it.k === 'txt' ? it.k + key(it.c) : it.k + key(it.o))

/** a button's or slider's element over its collision box: the pixels whose whole coordinates are in the box (0x431ae0
    takes the mouse's whole pixel, the box's edges in) */
function Hit({ o }: { o: GameObject }) {
  const c = o.chunk<CollisionChunk>('COLI')
  if (!c) return null
  const p = c.pos
  const l = Math.ceil(c.x0 + p.x),
    t = Math.ceil(c.y0 + p.y)
  const s: CSSProperties = {
    left: l,
    top: t,
    width: Math.max(0, Math.floor(c.x1 + p.x) + 1 - l),
    height: Math.max(0, Math.floor(c.y1 + p.y) + 1 - t),
  }
  if (c.disabled) s.pointerEvents = 'none'
  const ref = (el: Element | null) => {
    c.el = el
  }
  if (o instanceof UISlider) {
    // a range input across the box, a value per pixel: dragged to the pixel x across it, the value is x / width, as the
    // game takes the mouse's pixel (0x47d220); its 1-pixel thumb puts each value under its own pixel
    const w = Math.round(c.x1 - c.x0)
    return (
      <input
        ref={ref}
        type="range"
        className="hit slin"
        min={0}
        max={w}
        step={1}
        tabIndex={-1}
        aria-label={o.source === 'SVOL' ? 'Sound volume' : o.source === 'MVOL' ? 'Music volume' : o.source}
        value={Math.max(0, Math.min(w, Math.round(o.v * w)))}
        onChange={e => o.set(+e.currentTarget.value / w)}
        onKeyDown={e => e.preventDefault()}
        style={s}
      />
    )
  }
  const label = o.chunk<TextRenderChunk>('TEXT')?.text
  return <button ref={ref} className="hit" type="button" tabIndex={-1} aria-label={label || undefined} style={s} />
}

function UILayer({ seg }: { seg: Segment }) {
  return (
    <div className="layer">
      {seg.items.map(it => (
        <ItemView key={itemKey(it)} it={it} view={seg.view} />
      ))}
      {seg.objects.map(o => (
        <Hit key={key(o)} o={o} />
      ))}
    </div>
  )
}

function CanvasLayer({ el }: { el: HTMLCanvasElement }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    if (el.parentNode !== d) d.replaceChildren(el)
  }, [el])
  return <div ref={ref} className="layer" />
}

/** the cursor's sprite at the pointer */
function Cursor() {
  const p = useStore(pointerStore)
  if (!p.over || !p.focused) return null
  const q = frameQuad(cursor, p.x, p.y, 0, 1, 1, 1, 0, 0xffffff)
  return q && <Sprite q={q} />
}

export default function View() {
  const layers = useStore(frameStore, s => s.layers)
  let canvases = 0,
    texts = 0,
    quads = 0
  return (
    <>
      {layers.map((l: Layer) => {
        if (l.kind === 'canvas') return <CanvasLayer key={'c' + canvases++} el={l.el} />
        if (l.kind === 'ui') return <UILayer key={`u${key(l.seg.man)}${l.seg.phase}`} seg={l.seg} />
        if (l.kind === 'text') return <Text key={'x' + texts++} t={l.t} />
        if (l.kind === 'quad') return <Sprite key={'q' + quads++} q={l.q} />
        return <Cursor key="cursor" />
      })}
      <Tints />
    </>
  )
}
