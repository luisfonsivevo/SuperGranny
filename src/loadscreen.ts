/* MainLoadScreen (vtable MainLoadScreen, ctor 0x43abd0, draw 0x43ad50), shown while the game's data loads. Every load step
   redraws it: the background tile moves 2 px left (wrapping), the title at ((640 - w) / 2, 35), the bar cut to
   round(w * min(1, steps / loadcount) / 28) * 28 at (320 - loadcount / 6, 235), the Sandlot logo centred at y 265, and the
   build string right-aligned at (637, 460). The data is not there yet, so its own files are static ones extracted from it
   (assets/loadscreen: app.txt's <loadscreen> and <version> as app.xml, and the files they name). The text is an HTML
   element in the font's web font, like the rest of the game's text. */
import { advance } from './cells.ts'
import { addFont, familyOf, makeFont } from './bitmapFonts.ts'
import { parseXml, at, child, textOf, type XNode } from './xml.ts'

/** a file of assets/loadscreen, by the data path that names it */
const url = (path: string) => import.meta.env.BASE_URL + 'loadscreen/' + path.replace(/^.*\//, '')
const fetchBytes = async (path: string) => new Uint8Array(await (await fetch(url(path))).arrayBuffer())

/** build_number (0x435c9x): version/pre, then the number 75, then version/post */
export const buildNumber = (version: XNode | null) => (version?.attrs.pre ?? '') + '75' + (version?.attrs.post ?? '')

function img(src: string) {
  const i = new Image()
  i.src = src
  return i.decode().then(() => i)
}
/** a jpg/png with its alphamap (luminance -> alpha), the way the archive images are built */
async function withAlpha(n: XNode | null) {
  const [bi, ai] = await Promise.all([img(url(n!.attrs.bitmap)), img(url(n!.attrs.alphamap))])
  const c = document.createElement('canvas')
  c.width = bi.width
  c.height = bi.height
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(ai, 0, 0)
  const al = g.getImageData(0, 0, c.width, c.height)
  g.clearRect(0, 0, c.width, c.height)
  g.drawImage(bi, 0, 0)
  const px = g.getImageData(0, 0, c.width, c.height),
    d = px.data,
    l = al.data
  for (let i = 0; i < d.length; i += 4) d[i + 3] = Math.round((l[i] * 299 + l[i + 1] * 587 + l[i + 2] * 114) / 1000)
  g.putImageData(px, 0, 0)
  return c
}

export class LoadScreen {
  private wrap = document.createElement('div')
  private stage = document.createElement('div')
  private canvas = document.createElement('canvas')
  private g = this.canvas.getContext('2d')!
  private art: { bg: HTMLImageElement; title: HTMLCanvasElement; sandlot: HTMLCanvasElement; bar: HTMLCanvasElement } | null =
    null
  private count = 0 // +0x10
  private x = 0 // +0x14
  private y = 0 // +0x18
  private ro: ResizeObserver
  readonly ready: Promise<void>
  constructor() {
    this.wrap.id = 'wrap'
    this.stage.id = 'stage'
    this.canvas.width = 640
    this.canvas.height = 480
    this.canvas.className = 'bg'
    this.stage.append(this.canvas)
    this.wrap.appendChild(this.stage)
    document.body.prepend(this.wrap)
    this.ro = new ResizeObserver(([e]) => {
      this.stage.style.transform = `scale(${e.contentRect.width / 640})`
    })
    this.ro.observe(this.wrap)
    this.ready = this.load()
  }
  private loadcount = 0
  private async load() {
    const app = parseXml(await (await fetch(url('app.xml'))).text())
    const ls = at(app, 'application/loadscreen'),
      build = buildNumber(at(app, 'application/version'))
    this.loadcount = parseInt(textOf(child(ls, 'loadcount')), 10)
    // the build string, in the <loadscreen><font> (made into a web font from its bitmap here), ending at x 637 (0x27d - its
    // width), y 460
    const fn = child(child(ls, 'font'), 'bitmap')!,
      fm = textOf(child(child(ls, 'font'), 'metrics'))
    const font = Promise.all([fetchBytes(fn.attrs.bitmap), fetchBytes(fn.attrs.alphamap), fetchBytes(fm)])
      .then(([b, a, m]) => makeFont(familyOf(fn.attrs.bitmap.toLowerCase()), b, a, new TextDecoder('windows-1252').decode(m)))
      .then(async f => {
        await addFont(f)
        const t = document.createElement('div')
        t.className = 'gt'
        Object.assign(t.style, {
          fontFamily: `"${f.family}"`,
          fontSize: f.h + 'px',
          lineHeight: f.h + 'px',
          transform: `translate(${637 - advance(f.w, build)}px, 460px)`,
        })
        const span = document.createElement('span')
        span.textContent = build
        t.appendChild(span)
        this.stage.append(t)
      })
    const [bg, title, sandlot, bar] = await Promise.all([
      img(url(child(ls, 'background')!.attrs.bitmap)),
      withAlpha(child(ls, 'title')),
      withAlpha(child(ls, 'sandlot')),
      withAlpha(child(ls, 'loading_bar')),
      font,
    ])
    this.art = { bg, title, sandlot, bar }
    requestAnimationFrame(this.loop)
  }
  /** app.txt <loadscreen><loadcount>: the steps that fill the bar (known once ready) */
  get total() {
    return this.loadcount
  }
  /** one load step (0x43ad50 runs once per loaded file): it counts toward the bar */
  step() {
    this.count++
  }
  /** the count so far, to make up a fraction of the load */
  get steps() {
    return this.count
  }
  /* Each of those runs ends in a Flip (0x482290 -> CGapiDisplay::Flip), which waits for the display's vertical blank, so the
     background moved 2 px per refresh. Here it moves 2 px per 1/60 s on its own clock, and the bar shows the real count. */
  private last = 0
  private loop = (now: number) => {
    if (!this.art) return
    const a = this.art,
      w = a.bg.width,
      h = a.bg.height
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
    const g = this.g,
      w = a.bg.width,
      h = a.bg.height
    for (let i = -1, px = -w; i < Math.trunc(640 / w) + 1; i++, px += w)
      for (let j = -1, py = -h; j < Math.trunc(480 / h) + 1; j++, py += h)
        g.drawImage(a.bg, Math.trunc(this.x) + px, Math.trunc(this.y) + py)
    g.drawImage(a.title, (640 >> 1) - (a.title.width >> 1), 0x23)
    const p = Math.min(1, this.count / this.loadcount)
    const bw = Math.round((a.bar.width * p) / 28) * 28
    if (bw > 0) g.drawImage(a.bar, 0, 0, bw, a.bar.height, (640 >> 1) - Math.trunc(this.loadcount / 6), 0xeb, bw, a.bar.height)
    g.drawImage(a.sandlot, (640 >> 1) - (a.sandlot.width >> 1), 0x109)
  }
  close() {
    this.ro.disconnect()
    this.wrap.remove()
    this.art = null
  }
}
