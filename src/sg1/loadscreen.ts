/* The loading screen (vtable 0x435550, ctor 0x412540, draw 0x4127c0), shown while the game's data loads. Each draw is one
   load step and counts it (+0x10):
   - up to <wtloadcount> steps, WildTangent's logo on black: wtlogo.png is two pictures stacked, the plain logo over a
     glowing one; the top half is centred, and the bottom half is drawn over it from the left, its width
     w * steps / (wtloadcount - wtpausecount), up to the full width (so it stays lit for the last wtpausecount steps);
   - then the WildTangent art is freed and the background, title and Sandlot logo are loaded: the background tiled,
     moving 2 px left per draw, the title centred at y 50, the bar (loadcount - wtloadcount long, centred at y 250: a
     50% black box, red, then yellow inside it, as long as the steps past wtloadcount), and the Sandlot logo centred at
     y 250 over it.
   (<batarang> is loaded by the ctor but never drawn.) The data is not there yet, so these files are static ones
   extracted from it (assets/sg1/loadscreen: app.txt's <loadscreen> as app.xml, and the images it names). */
import { parseXml, at, child, textOf, type XNode } from './xml.ts'

/** a file of assets/sg1/loadscreen, by the data path that names it */
const url = (path: string) => 'loadscreen/' + path.replace(/^.*\//, '')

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
  private wt: HTMLImageElement | null = null // +0x28
  private art: { bg: HTMLImageElement; title: HTMLCanvasElement; sandlot: HTMLCanvasElement } | null = null
  private count = 0 // +0x10
  private x = 0 // +0x1c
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
  private loadcount = 0 // +0xc
  private wtload = 0 // +0x14
  private wtpause = 0 // +0x18
  private ls: XNode | null = null
  private async load() {
    const app = parseXml(await (await fetch(url('app.xml'))).text())
    const ls = (this.ls = at(app, 'application/loadscreen'))
    const num = (k: string) => parseInt(textOf(child(ls, k)), 10)
    this.loadcount = num('loadcount')
    this.wtload = num('wtloadcount')
    this.wtpause = num('wtpausecount')
    this.wt = await img(url(child(ls, 'wtlogo')!.attrs.bitmap))
    // the next screen's art is fetched now too, so it is there the moment the WildTangent part ends
    this.next = Promise.all([
      img(url(child(ls, 'background')!.attrs.bitmap)),
      withAlpha(child(ls, 'title')),
      withAlpha(child(ls, 'sandlot')),
    ]).then(([bg, title, sandlot]) => ({ bg, title, sandlot }))
    this.draw()
    requestAnimationFrame(this.loop)
  }
  private next: Promise<{ bg: HTMLImageElement; title: HTMLCanvasElement; sandlot: HTMLCanvasElement }> | null = null
  /** app.txt <loadscreen><loadcount>: the steps of the whole load (known once ready) */
  get total() {
    return this.loadcount
  }
  /** one load step (a draw of 0x4127c0, which counts itself) */
  step() {
    this.count++
    if (this.count > this.wtload && !this.art && this.next) {
      this.next.then(a => {
        this.wt = null
        this.art = a
      })
      this.next = null
    }
  }
  /** the count so far, to make up a fraction of the load */
  get steps() {
    return this.count
  }
  /* Each draw ends in a Flip, which waits for the display's vertical blank, so the background moved 2 px per refresh. Here
     it moves 2 px per 1/60 s on its own clock, and the logo and bar show the real count. */
  private last = 0
  private loop = (now: number) => {
    if (!this.ls) return
    if (this.art) {
      const w = this.art.bg.width
      const n = this.last ? (now - this.last) / (1000 / 60) : 1
      this.x -= 2 * n
      if (w < this.x) this.x -= w
      while (this.x < 0) this.x += w
    }
    this.last = now
    this.draw()
    requestAnimationFrame(this.loop)
  }
  private draw() {
    const g = this.g
    if (!this.art) {
      const wt = this.wt
      if (!wt) return
      g.fillStyle = '#000'
      g.fillRect(0, 0, 640, 480)
      const hh = wt.height >> 1,
        x = (640 >> 1) - (wt.width >> 1),
        y = (480 >> 1) - (wt.height >> 2)
      g.drawImage(wt, 0, 0, wt.width, hh, x, y, wt.width, hh)
      const lit = Math.min(wt.width, Math.trunc((wt.width * this.count) / (this.wtload - this.wtpause)))
      if (lit > 0) g.drawImage(wt, 0, hh, lit, hh, x, y, lit, hh)
      return
    }
    const a = this.art,
      w = a.bg.width,
      h = a.bg.height
    for (let i = -1; i < Math.trunc(640 / w) + 1; i++)
      for (let j = -1; j < Math.trunc(480 / h) + 1; j++) g.drawImage(a.bg, Math.trunc(this.x) + w * i, h * j)
    g.drawImage(a.title, (640 >> 1) - (a.title.width >> 1), 50)
    const len = this.loadcount - this.wtload,
      x = (640 >> 1) - Math.trunc(len / 2),
      done = Math.min(this.count, this.loadcount) - this.wtload
    // 0x4253e0: BltFast with flags 6 (colour fill, opacity) and fill colour 0 at opacity 0x80
    g.fillStyle = `rgba(0, 0, 0, ${0x80 / 255})`
    g.fillRect(x - 2, 250, len + 4, 10)
    g.fillStyle = '#f00'
    g.fillRect(x - 2, 250, done + 4, 10)
    g.fillStyle = '#ff0'
    g.fillRect(x, 252, done, 6)
    g.drawImage(a.sandlot, (640 >> 1) - (a.sandlot.width >> 1), 250)
  }
  close() {
    this.ro.disconnect()
    this.wrap.remove()
    this.art = null
    this.ls = null
  }
}
