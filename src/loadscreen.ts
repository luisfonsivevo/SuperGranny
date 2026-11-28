/* MainLoadScreen (vtable MainLoadScreen, ctor 0x43abd0, draw 0x43ad50), shown while the game's data loads. Every load step
   redraws it: the background tile moves 2 px left (wrapping), the title at ((640 - w) / 2, 35), the bar cut to
   round(w * min(1, steps / loadcount) / 28) * 28 at (320 - loadcount / 6, 235), the Sandlot logo centred at y 265, and the
   build string right-aligned at (637, 460). Its files come inlined by the build (__LOADSCREEN__), as the data itself is not
   unpacked yet. The text is an HTML element in the font's web font, like the rest of the game's text. */
import { advance } from './cells.ts'
import { addFont, familyOf, makeFont } from './bitmapFonts.ts'

const unbase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

const L = __LOADSCREEN__

function img(src: string) { const i = new Image(); i.src = src; return i.decode().then(() => i) }
/** a jpg/png with its alphamap (luminance -> alpha), the way the archive images are built */
async function withAlpha([b, a]: [string, string]) {
  const [bi, ai] = await Promise.all([img(b), img(a)])
  const c = document.createElement('canvas'); c.width = bi.width; c.height = bi.height
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(ai, 0, 0); const al = g.getImageData(0, 0, c.width, c.height)
  g.clearRect(0, 0, c.width, c.height); g.drawImage(bi, 0, 0)
  const px = g.getImageData(0, 0, c.width, c.height), d = px.data, l = al.data
  for (let i = 0; i < d.length; i += 4) d[i + 3] = Math.round((l[i] * 299 + l[i + 1] * 587 + l[i + 2] * 114) / 1000)
  g.putImageData(px, 0, 0)
  return c
}

export class LoadScreen {
  private wrap = document.createElement('div')
  private stage = document.createElement('div')
  private canvas = document.createElement('canvas')
  private g = this.canvas.getContext('2d')!
  private art: { bg: HTMLImageElement; title: HTMLCanvasElement; sandlot: HTMLCanvasElement; bar: HTMLCanvasElement } | null = null
  private count = 0     // +0x10
  private x = 0         // +0x14
  private y = 0         // +0x18
  private ro: ResizeObserver
  readonly ready: Promise<void>
  constructor() {
    this.wrap.id = 'wrap'
    this.stage.id = 'stage'
    this.canvas.width = 640; this.canvas.height = 480
    this.canvas.className = 'bg'
    this.stage.append(this.canvas)
    this.wrap.appendChild(this.stage)
    document.body.prepend(this.wrap)
    this.ro = new ResizeObserver(([e]) => { this.stage.style.transform = `scale(${e.contentRect.width / 640})` })
    this.ro.observe(this.wrap)
    // the build string, in the <loadscreen><font> (made into a web font from its bitmap here), ending at x 637 (0x27d - its
    // width), y 460
    const font = makeFont(familyOf(L.font.bitmap), unbase64(L.font.png), unbase64(L.font.alpha), new TextDecoder('windows-1252').decode(unbase64(L.font.metrics)))
      .then(async f => {
        await addFont(f)
        const t = document.createElement('div')
        t.className = 'gt'
        Object.assign(t.style, { fontFamily: `"${f.family}"`, fontSize: f.h + 'px', lineHeight: f.h + 'px', transform: `translate(${637 - advance(f.w, L.build)}px, 460px)` })
        const span = document.createElement('span'); span.textContent = L.build; t.appendChild(span)
        this.stage.append(t)
      })
    this.ready = Promise.all([img(L.background), withAlpha(L.title), withAlpha(L.sandlot), withAlpha(L.bar), font])
      .then(([bg, title, sandlot, bar]) => { this.art = { bg, title, sandlot, bar }; requestAnimationFrame(this.loop) })
  }
  /** one load step (0x43ad50 runs once per loaded file): it counts toward the bar */
  step() { this.count++ }
  /** the count so far, to make up a fraction of the load */
  get steps() { return this.count }
  /* Each of those runs ends in a Flip (0x482290 -> CGapiDisplay::Flip), which waits for the display's vertical blank, so the
     background moved 2 px per refresh. Here it moves 2 px per 1/60 s on its own clock, and the bar shows the real count. */
  private last = 0
  private loop = (now: number) => {
    if (!this.art) return
    const a = this.art, w = a.bg.width, h = a.bg.height
    const n = this.last ? (now - this.last) / (1000 / 60) : 1
    this.last = now
    this.x -= 2 * n
    while (this.x < 0) this.x += w
    if (h < this.y) this.y -= h
    if (this.y < 0) this.y += h
    this.draw()
    requestAnimationFrame(this.loop)
  }
  private draw() {
    const a = this.art
    if (!a) return
    const g = this.g, w = a.bg.width, h = a.bg.height
    for (let i = -1, px = -w; i < Math.trunc(640 / w) + 1; i++, px += w)
      for (let j = -1, py = -h; j < Math.trunc(480 / h) + 1; j++, py += h)
        g.drawImage(a.bg, Math.trunc(this.x) + px, Math.trunc(this.y) + py)
    g.drawImage(a.title, (640 >> 1) - (a.title.width >> 1), 0x23)
    const p = Math.min(1, this.count / L.loadcount)
    const bw = Math.round((a.bar.width * p) / 28) * 28
    if (bw > 0) g.drawImage(a.bar, 0, 0, bw, a.bar.height, (640 >> 1) - Math.trunc(L.loadcount / 6), 0xeb, bw, a.bar.height)
    g.drawImage(a.sandlot, (640 >> 1) - (a.sandlot.width >> 1), 0x109)
  }
  close() { this.ro.disconnect(); this.wrap.remove(); this.art = null }
}
export const LOADCOUNT = L.loadcount
