/* The frame as the page shows it (View.tsx), built where the game draws its frame (process.ts: the process's
   before-frame, frame and after-frame drawing, 0x402300).
   - The level (its background and the level, game/level.ts) is drawn into canvases (toCanvas).
   - A menu's, a modal screen's or the HUD's objects are the page's own elements: each sprite and text of theirs is an
     element that stays from frame to frame, its picture or its text the game's state as it draws. Their order is the
     order the game draws them in (ObjectsManager's drawing, engine/objects.ts): before the frame the sprites sorted by
     zOrder and those marked preRender, then the objects' own before-frame drawing; in the frame the objects drawn first,
     then the systems' (the sprites, then the texts sorted by zOrder), then the other objects'. The sprites marked
     postRender are drawn after EndScene, never seen.
   - A button or slider is an element over its collision box, which the mouse is over or not (hit, engine/systems.ts).
   - The view transform (UIMapZoomFX's zoom) is the sprites' only: the sprite system's drawing uses it and then sets
     it back (0x470440).
   - The cursor and the texts the game draws by itself (a bonus level's clock) are the page's elements too.
   Layers that are the page's own and canvases lie one over another in the order drawn. */
import { type GameObject, type ObjectsManager } from './engine/objects.ts'
import {
  SpriteRenderChunk,
  SpriteRenderSystem,
  TextRenderChunk,
  TextRenderSystem,
  sortZ,
  type SpriteQuad,
} from './engine/systems.ts'
import { frameCanvas, setContext, texture, view, type Tex } from './engine/gfx.ts'
import type { Font } from './engine/font.ts'

export type Item =
  | { k: 'spr'; c: SpriteRenderChunk }
  | { k: 'txt'; c: TextRenderChunk }
  /** an object's own drawing: before the frame (pre) or in it (own) */
  | { k: 'pre' | 'own'; o: GameObject }
/** a manager's drawing before the frame or in it */
export type Segment = {
  man: ObjectsManager
  phase: 'pre' | 'draw'
  items: Item[]
  /** the view transform its sprites were drawn with */
  view: number[]
  /** its objects (the frame's: their buttons and sliders) */
  objects: GameObject[]
}
/** a text the game draws itself (DrawTextEx, 0x40bae0), at its top left */
export type TextDraw = { font: Font; s: string; x: number; y: number; scale: number; rgb: number; alpha: number }
export type Layer =
  | { kind: 'canvas'; el: HTMLCanvasElement }
  | { kind: 'ui'; seg: Segment }
  | { kind: 'text'; t: TextDraw }
  | { kind: 'quad'; q: SpriteQuad }
  | { kind: 'cursor' }

let layers: Layer[] = []
let canvases = 0

/** the frame starts: nothing in it yet */
export function beginFrame() {
  layers = []
  canvases = 0
}
/** a sprite that covers the whole stage with opaque texels: nothing drawn under it shows */
function covers(q: SpriteQuad | null, v: number[]) {
  if (!q || q.rot !== 0 || v.some((x, i) => x !== ID[i])) return false
  if (q.blend !== 'opaque' && (q.blend !== 'normal' || q.alpha < 1 || !q.tex.opaque)) return false
  const x0 = q.x - q.px * q.scale,
    y0 = q.y - q.py * q.scale
  return x0 <= 0 && y0 <= 0 && x0 + q.dw * q.scale >= 800 && y0 + q.sh * q.scale >= 600
}
/** the frame's layers, bottom first. The level's canvases under a page that covers the whole stage are left out: only
    while the level shows does the page have a canvas under it. */
export function endFrame(): Layer[] {
  const f = layers
  layers = []
  let top = -1
  f.forEach((l, i) => {
    if (l.kind === 'ui' && l.seg.items.some(it => it.k === 'spr' && covers(it.c.quad(), l.seg.view))) top = i
  })
  return top < 0 ? f : f.filter((l, i) => i >= top || l.kind !== 'canvas')
}

/** the level's drawing goes on from here: in the canvas on top, else in a new one over what there is (the first is
    the back buffer, cleared to black) */
export function toCanvas() {
  const top = layers[layers.length - 1]
  if (top?.kind === 'canvas') {
    setContext(top.el.getContext('2d')!)
    return
  }
  layers.push({ kind: 'canvas', el: frameCanvas(canvases++, layers.length === 0) })
}

/** gfx/interface/pause.jpg (loaded at the start, 0x403070, into the app's +0x20) */
let pauseTex: Tex | null = null
export async function loadPause() {
  pauseTex = await texture('gfx/interface/pause.jpg')
}
/** the pause panel ("Game paused"): the image at (272, 236), 256 x 128, over all drawn (GameProc 0x457dd0 while paused;
    the main loop 0x402300 while the window is not active) */
export function showPause() {
  if (!pauseTex) return
  layers.push({
    kind: 'quad',
    q: {
      tex: pauseTex,
      sx: 0,
      sy: 0,
      sw: pauseTex.w,
      sh: pauseTex.h,
      x: 272,
      y: 236,
      px: 0,
      py: 0,
      scale: 1,
      rot: 0,
      alpha: 1,
      rgb: 0xffffff,
      blend: 'normal',
      dw: 256,
    },
  })
}

/** the cursor at the mouse (0x45af10) */
export function showCursor() {
  layers.push({ kind: 'cursor' })
}

/** a text drawn over what there is */
export function showText(t: TextDraw) {
  layers.push({ kind: 'text', t })
}

const ID = [1, 0, 0, 1, 0, 0]

/** ObjectsManager.preDraw for a manager shown on the page */
export function uiPreDraw(m: ObjectsManager) {
  const items: Item[] = []
  const v = [...view.m]
  for (const s of m.systems.values()) {
    if (!(s instanceof SpriteRenderSystem)) continue
    sortZ(s.chunks as SpriteRenderChunk[], c => c.z)
    for (const c of s.chunks as SpriteRenderChunk[]) if (c.visible && c.preRender) items.push({ k: 'spr', c })
  }
  for (const o of m.objects) {
    o.preDraw()
    if (o.drawsPre) items.push({ k: 'pre', o })
  }
  if (items.length) layers.push({ kind: 'ui', seg: { man: m, phase: 'pre', items, view: v, objects: [] } })
}

/** ObjectsManager.draw for a manager shown on the page */
export function uiDraw(m: ObjectsManager) {
  const items: Item[] = []
  let v = ID
  const own = (o: GameObject) => {
    o.draw()
    if (o.drawsOwn) items.push({ k: 'own', o })
  }
  for (const o of m.objects) if (o.drawFirst) own(o)
  for (const s of m.systems.values()) {
    if (s instanceof SpriteRenderSystem) {
      v = [...view.m]
      for (const c of s.chunks as SpriteRenderChunk[]) if (c.visible && !c.preRender && !c.postRender) items.push({ k: 'spr', c })
      view.m = [...ID]
    } else if (s instanceof TextRenderSystem) {
      sortZ(s.chunks as TextRenderChunk[], c => c.z)
      for (const c of s.chunks as TextRenderChunk[]) if (c.visible) items.push({ k: 'txt', c })
    }
  }
  for (const o of m.objects) if (!o.drawFirst) own(o)
  const objects = m.objects.filter(o => o.hitBox)
  if (items.length || objects.length) layers.push({ kind: 'ui', seg: { man: m, phase: 'draw', items, view: v, objects } })
}
