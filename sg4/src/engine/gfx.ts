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

/* ---- drawing ---- */
let g: CanvasRenderingContext2D
export function setContext(ctx: CanvasRenderingContext2D) {
  g = ctx
}
export const ctx = () => g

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

/** a texture region as a sprite quad: its pivot (px, py) at (x, y), scaled, rotated by `rot` degrees, the colour
    (0xRRGGBB) times the texture, with the alpha */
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
) {
  if (sw === 0 || sh === 0 || scale === 0 || alpha <= 0) return
  g.save()
  g.globalAlpha = Math.min(1, alpha)
  if (blend === 'add') g.globalCompositeOperation = 'lighter'
  g.translate(x, y)
  if (rot) g.rotate((rot * Math.PI) / 180)
  if (scale !== 1) g.scale(scale, scale)
  const src = rgb === 0xffffff ? t.img : tinted(t.img, sx, sy, sw, sh, rgb)
  if (src === t.img) g.drawImage(src, sx, sy, sw, sh, -px, -py, sw, sh)
  else g.drawImage(src, 0, 0, sw, sh, -px, -py, sw, sh)
  g.restore()
}
