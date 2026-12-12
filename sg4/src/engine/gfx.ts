/* The renderer: the game draws with Direct3D 8 into an 800x600 back buffer; here a canvas of that size does.
   Textures (0x4198c0): an image, and if there is one beside it, its alpha map "<name>_alpha.png" (or .jpg), whose red
   channel becomes the texture's alpha (0x412740 moves each pixel's red byte into the alpha byte). Sprites (0x412fb0)
   are quads around a pivot: scaled, rotated by the angle (degrees), translated; their vertex colour (the colour with
   the alpha) multiplies the texture. Off-screen quads are skipped. Text glyphs (0x40bae0) are quads with a top and a
   bottom colour. D3D's half-pixel offset (-0.5) maps texels to pixels as a canvas does without it. */
import { bytes, has } from '../archive.ts'

export const W = 800
export const H = 600

/** a texture; `opaque`: every texel of it fully opaque */
export type Tex = { w: number; h: number; img: HTMLCanvasElement; opaque: boolean }

const textures = new Map<string, Promise<Tex | null>>()
const loaded = new Map<string, Tex | null>()

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** an image file: a browser's image, or a Targa file (which browsers do not read; D3DX does) */
async function decode(path: string): Promise<CanvasImageSource & { width: number; height: number }> {
  if (/\.tga$/i.test(path)) return tga(bytes(path))
  return createImageBitmap(new Blob([bytes(path) as BlobPart]))
}

/** A Targa file (the game's: 32-bit true colour, uncompressed (type 2) or run-length (10), 16 x 16 and 64 x 64) as a
    canvas. Also read: 24-bit and 16-bit (5-5-5, its top bit the alpha when the descriptor gives one) true colour,
    8-bit grey (3, 11); the descriptor's bit 5 puts the first row at the top, bit 4 the first column at the right.
    Pixels are BGR(A); without alpha bits a pixel is opaque. */
function tga(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const idLen = b[0],
    mapType = b[1],
    type = b[2]
  const mapLen = v.getUint16(5, true),
    mapBits = b[7]
  const w = v.getUint16(12, true),
    h = v.getUint16(14, true),
    bpp = b[16],
    desc = b[17]
  if (mapType !== 0 || ![2, 3, 10, 11].includes(type) || ![8, 16, 24, 32].includes(bpp))
    throw new Error(`a Targa file of type ${type}, ${bpp} bits, colour map ${mapType}`)
  const alphaBits = desc & 15
  let p = 18 + idLen + (mapType ? mapLen * Math.ceil(mapBits / 8) : 0)
  const n = bpp >> 3
  const out = new ImageData(w, h)
  const d = out.data
  const px = (o: number, i: number) => {
    if (bpp === 8) d.set([b[o], b[o], b[o], 255], i)
    else if (bpp === 16) {
      const c = b[o] | (b[o + 1] << 8)
      const k = (x: number) => (x << 3) | (x >> 2)
      d.set([k((c >> 10) & 31), k((c >> 5) & 31), k(c & 31), alphaBits && !(c & 0x8000) ? 0 : 255], i)
    } else d.set([b[o + 2], b[o + 1], b[o], bpp === 32 && alphaBits ? b[o + 3] : 255], i)
  }
  const at = (k: number) => {
    const x = k % w,
      y = Math.trunc(k / w)
    return ((desc & 0x20 ? y : h - 1 - y) * w + (desc & 0x10 ? w - 1 - x : x)) * 4
  }
  for (let k = 0; k < w * h;) {
    if (type < 9) {
      px(p, at(k++))
      p += n
      continue
    }
    const hdr = b[p++],
      count = (hdr & 0x7f) + 1
    if (hdr & 0x80) {
      for (let i = 0; i < count && k < w * h; i++) px(p, at(k++))
      p += n
    } else
      for (let i = 0; i < count && k < w * h; i++) {
        px(p, at(k++))
        p += n
      }
  }
  const c = canvas(w, h)
  c.getContext('2d')!.putImageData(out, 0, 0)
  return c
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
    // the colour image as it is, for the texture drawn with alpha blending off (opaque): once its alpha is in, the
    // canvas keeps no colour where it is 0 (and little where it is low)
    const rgb = canvas(col.width, col.height)
    rgb.getContext('2d')!.drawImage(col, 0, 0)
    colours.set(c, rgb)
    const am = await decode(alpha)
    const ac = canvas(col.width, col.height).getContext('2d', { willReadFrequently: true })!
    ac.drawImage(am, 0, 0, col.width, col.height)
    const px = g.getImageData(0, 0, col.width, col.height),
      a = ac.getImageData(0, 0, col.width, col.height).data
    const d = px.data
    for (let i = 0; i < d.length; i += 4) d[i + 3] = a[i]
    g.putImageData(px, 0, 0)
  }
  let solid = true
  const all = g.getImageData(0, 0, col.width, col.height).data
  for (let i = 3; i < all.length; i += 4)
    if (all[i] !== 255) {
      solid = false
      break
    }
  // its URL for the page's elements (urlOf): made now, while loading may wait for it
  const blob = await new Promise<Blob | null>(r => (c.toBlob ? c.toBlob(r) : r(null)))
  if (blob) urls.set(c, URL.createObjectURL(blob))
  return { w: col.width, h: col.height, img: c, opaque: solid }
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

/* ---- depth (the device's depth buffer: D16, made with it, cleared each frame to the far end) ----
   The projection is orthographic from depth 1000 (near) to -1000 (far) (0x412990), and a sprite's quad is at its zOrder
   (0x470590 to 0x475510), so a sprite with a higher zOrder is nearer. The depth test is on (the device's default) and
   passes a quad's pixel at its depth or nearer; a sprite writes its depth over its whole quad (no alpha test: its
   transparent texels too). The land (0x470ed0) and the particles (0x410c20) neither test nor write it. Sprites are
   drawn by zOrder within a manager, but a sprite drawn before the frame (preRender) is under the frame's: the bog
   (zOrder -1) is drawn before the level's background (-100, -99), which the depth test then keeps from covering it.
   Here: the quads the sprites drew on the frame's canvas (their corners on the canvas and their zOrder), and a sprite
   with a lower zOrder is not drawn within them. */
type Depth = { z: number; c: [number, number][] }
let depths: Depth[] = []
/** the zOrder the next quad is drawn at (null: not depth tested) */
let quadZ: number | null = null
export function atDepth<T>(z: number, draw: () => T) {
  quadZ = z
  try {
    return draw()
  } finally {
    quadZ = null
  }
}
/** `draw` (a quad over the rectangle x, y, w, h under the current transform, drawn otherwise than by quad()) at the
    depth `z`: kept out of what is nearer, and its depth written */
export function quadAtDepth<T>(z: number, x: number, y: number, w: number, h: number, draw: () => T) {
  const c = corners(x, y, w, h)
  const xs = c.map(p => p[0]),
    ys = c.map(p => p[1])
  g.save()
  try {
    depthClip(z, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
    depths.push({ z, c })
    return draw()
  } finally {
    g.restore()
  }
}
/** keeps the drawing out of the quads nearer than `z` that meet the canvas rectangle (x0, y0, x1, y1) */
function depthClip(z: number, x0: number, y0: number, x1: number, y1: number) {
  for (const d of depths) {
    if (d.z <= z) continue
    const xs = d.c.map(p => p[0]),
      ys = d.c.map(p => p[1])
    if (Math.max(...xs) <= x0 || Math.min(...xs) >= x1 || Math.max(...ys) <= y0 || Math.min(...ys) >= y1) continue
    const m = g.getTransform()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.beginPath()
    g.rect(0, 0, W, H)
    // the quad the other way round: with the canvas, all but it (nonzero)
    g.moveTo(d.c[0][0], d.c[0][1])
    for (let i = d.c.length - 1; i > 0; i--) g.lineTo(d.c[i][0], d.c[i][1])
    g.closePath()
    g.clip()
    g.setTransform(m)
  }
}
/** the canvas corners of the rectangle (x, y, w, h) under the current transform */
function corners(x: number, y: number, w: number, h: number): [number, number][] {
  const m = g.getTransform()
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ].map(([u, v]) => {
    const p = m.transformPoint(new DOMPoint(u, v))
    return [p.x, p.y] as [number, number]
  })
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
  depths = []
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

/** 'sub': D3D's reverse subtract with the alpha blend's factors (what is there times one less the alpha, less the
    texture times the alpha, none below black) */
export type Blend = 'normal' | 'add' | 'opaque' | 'sub'

/** a texture with its alpha ignored: drawn with alpha blending off (0x412320(0)), its pixels replace what is there.
    A texture with an alpha map has its colour image kept for it (colours); one with an alpha of its own (a PNG, a
    Targa file) has only the colour the canvas kept. */
const opaques = new Map<HTMLCanvasElement, HTMLCanvasElement>()
const colours = new Map<HTMLCanvasElement, HTMLCanvasElement>()
export function opaque(img: HTMLCanvasElement) {
  let c = opaques.get(img)
  if (!c) {
    c = canvas(img.width, img.height)
    const t = c.getContext('2d', { willReadFrequently: true })!
    t.drawImage(colours.get(img) ?? img, 0, 0)
    const px = t.getImageData(0, 0, c.width, c.height)
    for (let i = 3; i < px.data.length; i += 4) px.data[i] = 255
    t.putImageData(px, 0, 0)
    opaques.set(img, c)
  }
  return c
}

/** a region reaching past its texture's edges (drawn as the texture repeated: D3D's wrap addressing) */
export const outside = (t: Tex, sx: number, sy: number, sw: number, sh: number) =>
  sx < 0 || sy < 0 || sx + sw > t.w || sy + sh > t.h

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
  if (quadZ !== null) {
    const c = corners(-px, -py, dw, sh)
    const xs = c.map(p => p[0]),
      ys = c.map(p => p[1])
    depthClip(quadZ, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
    depths.push({ z: quadZ, c })
  }
  const base = blend === 'opaque' ? opaque(t.img) : t.img
  if (outside(t, sx, sy, sw, sh)) {
    // a region past the texture's edges: the texture repeats (D3D's wrap addressing, 0x470590's default)
    const src = rgb === 0xffffff ? base : tinted(base, 0, 0, t.w, t.h, rgb)
    const pat = g.createPattern(src, 'repeat')!
    pat.setTransform(
      new DOMMatrix()
        .translate(-px, -py)
        .scale(dw / sw, 1)
        .translate(-sx, -sy),
    )
    g.fillStyle = pat
    g.fillRect(-px, -py, dw, sh)
    g.restore()
    return
  }
  const src = rgb === 0xffffff ? base : tinted(base, sx, sy, sw, sh, rgb)
  if (blend === 'sub') {
    // what is there times one less the alpha (the texture black over it), then less the texture times the alpha:
    // inverted, the texture added, inverted again (1 - min(1, 1 - d + s) = max(0, d - s))
    const a = g.globalAlpha
    g.drawImage(tinted(base, sx, sy, sw, sh, 0), 0, 0, sw, sh, -px, -py, dw, sh)
    const invert = () => {
      g.globalAlpha = 1
      g.globalCompositeOperation = 'difference'
      g.fillStyle = '#fff'
      g.fillRect(-px, -py, dw, sh)
    }
    invert()
    g.globalAlpha = a
    g.globalCompositeOperation = 'lighter'
    if (src === base) g.drawImage(src, sx, sy, sw, sh, -px, -py, dw, sh)
    else g.drawImage(src, 0, 0, sw, sh, -px, -py, dw, sh)
    invert()
    g.restore()
    return
  }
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
