/* The renderer: the game draws with Direct3D 8 into an 800x600 back buffer; here a canvas of that size does.
   Textures (0x4198c0): an image, and if there is one beside it, its alpha map "<name>_alpha.png" (or .jpg), whose red
   channel becomes the texture's alpha (0x412740 moves each pixel's red byte into the alpha byte). Sprites (0x412fb0)
   are quads around a pivot: scaled, rotated by the angle (degrees), translated; their vertex colour (the colour with
   the alpha) multiplies the texture. Off-screen quads are skipped. Text glyphs (0x40bae0) are quads with a top and a
   bottom colour. D3D's half-pixel offset (-0.5) maps texels to pixels as a canvas does without it. */
import { bytes, has } from '../archive.ts'

export const W = 800
export const H = 600

export type Tex = { w: number; h: number; img: HTMLCanvasElement }

const textures = new Map<string, Promise<Tex | null>>()
const loaded = new Map<string, Tex | null>()

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

async function decode(path: string) {
  return createImageBitmap(new Blob([bytes(path) as BlobPart]))
}

async function build(path: string): Promise<Tex | null> {
  if (!has(path)) return null
  const col = await decode(path)
  const c = canvas(col.width, col.height)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(col, 0, 0)
  const base = path.slice(0, -4)
  const alpha = [base + '_alpha.png', base + '_alpha.jpg'].find(has)
  if (alpha) {
    const am = await decode(alpha)
    const ac = canvas(col.width, col.height).getContext('2d', { willReadFrequently: true })!
    ac.drawImage(am, 0, 0, col.width, col.height)
    const px = g.getImageData(0, 0, col.width, col.height),
      a = ac.getImageData(0, 0, col.width, col.height).data
    const d = px.data
    for (let i = 0; i < d.length; i += 4) d[i + 3] = a[i]
    g.putImageData(px, 0, 0)
  }
  // its URL for the page's elements (urlOf): made now, while loading may wait for it
  const blob = await new Promise<Blob | null>(r => (c.toBlob ? c.toBlob(r) : r(null)))
  if (blob) urls.set(c, URL.createObjectURL(blob))
  return { w: col.width, h: col.height, img: c }
}

/** a texture by its file name, loaded once */
export function texture(path: string): Promise<Tex | null> {
  const key = path.replace(/\\/g, '/').toLowerCase()
  let p = textures.get(key)
  if (!p) {
    p = build(path).then(t => {
      loaded.set(key, t)
      return t
    })
    textures.set(key, p)
  }
  return p
}
/** a texture already loaded (the loaders await texture() before the first frame) */
export const loadedTexture = (path: string) => loaded.get(path.replace(/\\/g, '/').toLowerCase()) ?? null

/* ---- drawing ----
   A frame is drawn into layers, shown one over another in the order drawn: the level's (back and level, game/level.ts)
   into canvases, everything else (the menus, the modal screens, the map, the HUD, the cursor) recorded as elements
   for the page (DomCtx), which the React app renders (Frame.tsx). Both take the same 2D calls, so the drawing code is
   the same for either. */
let g: CanvasRenderingContext2D
export function setContext(ctx: CanvasRenderingContext2D) {
  g = ctx
}
export const ctx = () => g

/** an element of a DOM layer: a box w x h placed by the matrix m (canvas order), showing an image's region (sx, sy,
    sw, sh) stretched over it, or the image repeated across from the box's origin (repeat), or a colour; with its
    alpha, its colour multiplying the image (tint), and the additive blend */
export type DomOp = {
  m: number[]
  w: number
  h: number
  alpha: number
  add: boolean
  tint: number
  url?: string
  iw?: number
  ih?: number
  sx?: number
  sy?: number
  sw?: number
  sh?: number
  repeat?: boolean
  color?: string
}
export type Layer = { kind: 'canvas'; el: HTMLCanvasElement } | { kind: 'dom'; ops: DomOp[] }

/** a canvas's URL for the elements: the textures' are made as they load, others (the opaque copies) when first used */
const urls = new Map<CanvasImageSource, string>()
export function urlOf(img: CanvasImageSource) {
  let u = urls.get(img)
  if (u === undefined) {
    u = (img as HTMLCanvasElement).toDataURL?.() ?? ''
    urls.set(img, u)
  }
  return u
}

type Pat = { img: CanvasImageSource; w: number; h: number; repeat: string }
const size = (img: CanvasImageSource) => {
  const i = img as { width: number; height: number }
  return { w: i.width, h: i.height }
}

/** the 2D calls the drawing code makes, recorded as a DOM layer's elements */
export class DomCtx {
  ops: DomOp[] = []
  m = [1, 0, 0, 1, 0, 0]
  globalAlpha = 1
  globalCompositeOperation = 'source-over'
  fillStyle: string | Pat = '#000'
  /** the colour the next image is multiplied by (quad and rect set it instead of making a tinted copy) */
  tint = 0xffffff
  private stack: { m: number[]; a: number; c: string; f: string | Pat; t: number }[] = []
  save() {
    this.stack.push({ m: [...this.m], a: this.globalAlpha, c: this.globalCompositeOperation, f: this.fillStyle, t: this.tint })
  }
  restore() {
    const s = this.stack.pop()
    if (!s) return
    this.m = s.m
    this.globalAlpha = s.a
    this.globalCompositeOperation = s.c
    this.fillStyle = s.f
    this.tint = s.t
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.m = [a, b, c, d, e, f]
  }
  translate(x: number, y: number) {
    const m = this.m
    m[4] += m[0] * x + m[2] * y
    m[5] += m[1] * x + m[3] * y
  }
  scale(x: number, y: number) {
    const m = this.m
    m[0] *= x
    m[1] *= x
    m[2] *= y
    m[3] *= y
  }
  rotate(r: number) {
    const [a, b, c, d] = this.m,
      cs = Math.cos(r),
      sn = Math.sin(r)
    this.m[0] = a * cs + c * sn
    this.m[1] = b * cs + d * sn
    this.m[2] = c * cs - a * sn
    this.m[3] = d * cs - b * sn
  }
  createPattern(img: CanvasImageSource, repeat: string): Pat {
    return { img, ...size(img), repeat }
  }
  private at(x: number, y: number) {
    const m = [...this.m]
    m[4] += m[0] * x + m[2] * y
    m[5] += m[1] * x + m[3] * y
    return m
  }
  private base(x: number, y: number, w: number, h: number) {
    return { m: this.at(x, y), w, h, alpha: this.globalAlpha, add: this.globalCompositeOperation === 'lighter', tint: this.tint }
  }
  drawImage(img: CanvasImageSource, ...a: number[]) {
    const { w: iw, h: ih } = size(img)
    let [sx, sy, sw, sh, dx, dy, dw, dh] = [0, 0, iw, ih, 0, 0, iw, ih]
    if (a.length === 2) [dx, dy] = a
    else if (a.length === 4) [dx, dy, dw, dh] = a
    else [sx, sy, sw, sh, dx, dy, dw, dh] = a
    if (dw === 0 || dh === 0 || sw === 0 || sh === 0) return
    const o: DomOp = { ...this.base(dx, dy, Math.abs(dw), Math.abs(dh)), url: urlOf(img), iw, ih, sx, sy, sw, sh }
    // a negative width or height draws the region mirrored, back from dx or dy
    if (dw < 0) [o.m[0], o.m[1]] = [-o.m[0], -o.m[1]]
    if (dh < 0) [o.m[2], o.m[3]] = [-o.m[2], -o.m[3]]
    this.ops.push(o)
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const f = this.fillStyle
    if (typeof f === 'string') this.ops.push({ ...this.base(x, y, w, h), tint: 0xffffff, color: f })
    // a pattern starts at the transform's origin
    else this.ops.push({ ...this.base(x, y, w, h), url: urlOf(f.img), iw: f.w, ih: f.h, sx: -x, sy: -y, repeat: true })
  }
}

/* the frame's layers: each a canvas (from a pool, reused frame to frame) or a recorder, a new one each time the drawing
   goes from one kind to the other */
const pool: HTMLCanvasElement[] = []
let layers: Layer[] = []
let canvases = 0
let kind: 'canvas' | 'dom' | null = null
/** the frame starts: no layers yet; the drawing goes to the page's elements until target('canvas') */
export function beginFrame() {
  layers = []
  canvases = 0
  kind = null
  target('dom')
}
/** where the drawing goes from here: the same layer if it is of that kind, else a new one over it */
export function target(k: 'canvas' | 'dom') {
  if (k === kind) return
  kind = k
  if (k === 'dom') {
    const d = new DomCtx()
    layers.push({ kind: 'dom', ops: d.ops })
    g = d as unknown as CanvasRenderingContext2D
    return
  }
  // nothing recorded since the last canvas: drawing goes on in it
  const top = layers[layers.length - 1],
    under = layers[layers.length - 2]
  if (top?.kind === 'dom' && !top.ops.length && under?.kind === 'canvas') {
    layers.pop()
    g = under.el.getContext('2d')!
    return
  }
  let el = pool[canvases]
  if (!el) {
    el = pool[canvases] = canvas(W, H)
  }
  canvases++
  const c = el.getContext('2d')!
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.globalAlpha = 1
  c.globalCompositeOperation = 'source-over'
  // the bottom layer is the back buffer, cleared to black; one over others shows them where it is not drawn
  if (layers.every(l => l.kind === 'dom' && !l.ops.length)) {
    c.fillStyle = '#000'
    c.fillRect(0, 0, W, H)
  } else c.clearRect(0, 0, W, H)
  layers.push({ kind: 'canvas', el })
  g = c
}
/** the frame's layers, the empty recorders left out */
export function endFrame(): Layer[] {
  const l = layers.filter(x => x.kind === 'canvas' || x.ops.length)
  layers = []
  kind = null
  return l
}
const isDom = (c: CanvasRenderingContext2D) => c instanceof DomCtx

/** the device's view transform (D3DTS_VIEW): set by an update (UIMapZoomFX), used by the sprite systems' drawing,
    which sets it back to the identity when it is done (0x470440). [a, b, c, d, e, f] as canvas takes it. */
export const view = { m: [1, 0, 0, 1, 0, 0] }
export function applyView() {
  const [a, b, c, d, e, f] = view.m
  g.setTransform(a, b, c, d, e, f)
}
export function resetView() {
  view.m = [1, 0, 0, 1, 0, 0]
  g.setTransform(1, 0, 0, 1, 0, 0)
}

/** colour as 0xRRGGBB; the tinted copies of a texture region are cached per colour */
const tints = new Map<HTMLCanvasElement, Map<string, HTMLCanvasElement>>()
function tinted(img: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number, rgb: number) {
  let m = tints.get(img)
  if (!m) tints.set(img, (m = new Map()))
  const key = `${sx},${sy},${sw},${sh},${rgb}`
  let c = m.get(key)
  if (!c) {
    c = canvas(Math.max(1, Math.ceil(sw)), Math.max(1, Math.ceil(sh)))
    const t = c.getContext('2d')!
    t.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
    t.globalCompositeOperation = 'multiply'
    t.fillStyle = '#' + rgb.toString(16).padStart(6, '0')
    t.fillRect(0, 0, sw, sh)
    t.globalCompositeOperation = 'destination-in'
    t.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
    m.set(key, c)
  }
  return c
}

export type Blend = 'normal' | 'add' | 'opaque'

/** a texture with its alpha ignored: drawn with alpha blending off (0x412320(0)), its pixels replace what is there */
const opaques = new Map<HTMLCanvasElement, HTMLCanvasElement>()
function opaque(img: HTMLCanvasElement) {
  let c = opaques.get(img)
  if (!c) {
    c = canvas(img.width, img.height)
    const t = c.getContext('2d', { willReadFrequently: true })!
    t.drawImage(img, 0, 0)
    const px = t.getImageData(0, 0, c.width, c.height)
    for (let i = 3; i < px.data.length; i += 4) px.data[i] = 255
    t.putImageData(px, 0, 0)
    opaques.set(img, c)
  }
  return c
}

/** a texture region as a sprite quad (`dw` wide): its pivot (px, py) at (x, y), scaled, rotated by `rot` degrees,
    the colour (0xRRGGBB) times the texture, with the alpha */
export function quad(
  t: Tex,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  x: number,
  y: number,
  px: number,
  py: number,
  scale: number,
  rot: number,
  alpha: number,
  rgb = 0xffffff,
  blend: Blend = 'normal',
  dw = sw,
) {
  if (sw <= 0 || sh === 0 || dw <= 0 || scale === 0 || (alpha <= 0 && blend !== 'opaque')) return
  g.save()
  g.globalAlpha = blend === 'opaque' ? 1 : Math.min(1, alpha)
  if (blend === 'add') g.globalCompositeOperation = 'lighter'
  g.translate(x, y)
  if (rot) g.rotate((rot * Math.PI) / 180)
  if (scale !== 1) g.scale(scale, scale)
  const base = blend === 'opaque' ? opaque(t.img) : t.img
  if (isDom(g)) (g as unknown as DomCtx).tint = rgb
  const src = rgb === 0xffffff || isDom(g) ? base : tinted(base, sx, sy, sw, sh, rgb)
  if (src === base) g.drawImage(src, sx, sy, sw, sh, -px, -py, dw, sh)
  else g.drawImage(src, 0, 0, sw, sh, -px, -py, dw, sh)
  g.restore()
}

/** a texture region stretched over a rectangle (the quads of 0x412fb0 with their own width and height) */
export function stretch(
  t: Tex,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number,
) {
  if (sw <= 0 || sh <= 0 || w <= 0 || h <= 0 || alpha <= 0) return
  g.save()
  g.globalAlpha = Math.min(1, alpha)
  g.drawImage(t.img, sx, sy, sw, sh, x, y, w, h)
  g.restore()
}

/** 0x412fb0 as the particles use it: a texture region (none: the vertex colour alone) over x, y, w, h, turned by
    `rot` degrees about that corner, the colour (0xRRGGBB) times the texture, with the alpha */
export function rect(
  t: Tex | null,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  x: number,
  y: number,
  w: number,
  h: number,
  rot: number,
  alpha: number,
  rgb = 0xffffff,
  blend: Blend = 'normal',
) {
  if (w === 0 || h === 0 || alpha <= 0) return
  g.save()
  g.globalAlpha = Math.min(1, alpha)
  if (blend === 'add') g.globalCompositeOperation = 'lighter'
  g.translate(x, y)
  if (rot) g.rotate((rot * Math.PI) / 180)
  if (!t) {
    g.fillStyle = '#' + rgb.toString(16).padStart(6, '0')
    g.fillRect(0, 0, w, h)
  } else if (sw > 0 && sh > 0) {
    if (isDom(g)) (g as unknown as DomCtx).tint = rgb
    if (rgb === 0xffffff || isDom(g)) g.drawImage(t.img, sx, sy, sw, sh, 0, 0, w, h)
    else g.drawImage(tinted(t.img, sx, sy, sw, sh, rgb), 0, 0, sw, sh, 0, 0, w, h)
  }
  g.restore()
}
