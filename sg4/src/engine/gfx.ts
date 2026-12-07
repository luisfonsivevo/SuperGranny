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
   The level's frame (its background and the level, game/level.ts) is drawn into canvases; everything else (the menus,
   the modal screens, the map, the HUD, the cursor) is the page's own elements (scene.ts, View.tsx). The canvases are
   kept in a pool and reused frame to frame. */
let g: CanvasRenderingContext2D
export function setContext(ctx: CanvasRenderingContext2D) {
  g = ctx
}
export const ctx = () => g

/** a texture's URL for the page's elements: the textures' are made as they load, others (the opaque copies) when first
    used */
const urls = new Map<CanvasImageSource, string>()
export function urlOf(img: CanvasImageSource) {
  let u = urls.get(img)
  if (u === undefined) {
    u = (img as HTMLCanvasElement).toDataURL?.() ?? ''
    urls.set(img, u)
  }
  return u
}

const pool: HTMLCanvasElement[] = []
/** the `n`th canvas of the frame, its context the one drawn to, cleared (to black when `black`: the back buffer) */
export function frameCanvas(n: number, black: boolean) {
  let el = pool[n]
  if (!el) el = pool[n] = canvas(W, H)
  const c = el.getContext('2d')!
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.globalAlpha = 1
  c.globalCompositeOperation = 'source-over'
  if (black) {
    c.fillStyle = '#000'
    c.fillRect(0, 0, W, H)
  } else c.clearRect(0, 0, W, H)
  g = c
  return el
}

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
export function opaque(img: HTMLCanvasElement) {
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
  const src = rgb === 0xffffff ? base : tinted(base, sx, sy, sw, sh, rgb)
  if (src === base) g.drawImage(src, sx, sy, sw, sh, -px, -py, dw, sh)
  else g.drawImage(src, 0, 0, sw, sh, -px, -py, dw, sh)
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
    if (rgb === 0xffffff) g.drawImage(t.img, sx, sy, sw, sh, 0, 0, w, h)
    else g.drawImage(tinted(t.img, sx, sy, sw, sh, rgb), 0, 0, sw, sh, 0, 0, w, h)
  }
  g.restore()
}
