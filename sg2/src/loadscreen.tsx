/* The loading screen (vtable 0x48787c, ctor 0x42ae20, draw 0x42afc0), shown while the game's data loads. Each draw is one
   load step and counts it (+0x10): the background tiled, moving 2 px left per draw, the title centred at y 50, the bar
   (loadcount / 2 long, centred at y 250: a 50% black box, red, then yellow inside it, half as long as the steps so far),
   and the Sandlot logo centred at y 250 over it. (ww.ts: Winter Wonderland's background also scrolls down, its layout
   higher.) (SG1's WildTangent phase is not in this exe.)
   The data is not there yet, so these files are static ones extracted from it (sg2/assets/loadscreen: app.txt's
   <loadscreen> as app.xml, and the images it names).
   It is the page's elements, rendered by React into its own root until the game's app takes over: the background one
   element with the tile repeated from its place, the pictures images, the bar its boxes. */
import { createRoot } from 'react-dom/client'
import { parseXml, at, child, textOf, type XNode } from './xml.ts'
import { LOADSCREEN as L } from '../../sg2.5/src/ww.ts'

/** a file of sg2/assets/loadscreen, by the data path that names it */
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

type Pic = { src: string; w: number; h: number }
type Art = { bg: Pic; title: Pic; sandlot: Pic }
const pic = (c: HTMLCanvasElement | HTMLImageElement): Pic =>
  c instanceof HTMLCanvasElement ? { src: c.toDataURL(), w: c.width, h: c.height } : { src: c.src, w: c.width, h: c.height }
const box = (x: number, y: number, w: number, h: number, background: string) => (
  <div className="lsb" style={{ left: x, top: y, width: Math.max(0, w), height: h, background }} />
)

export class LoadScreen {
  private wrap = document.createElement('div')
  private stage = document.createElement('div')
  private root = createRoot(this.stage)
  private art: Art | null = null
  private count = 0 // +0x10
  private x = 0 // +0x1c
  private y = 0 // (ww.ts: Winter Wonderland's +0x18)
  private ro: ResizeObserver
  readonly ready: Promise<void>
  constructor() {
    this.wrap.id = 'wrap'
    this.stage.id = 'stage'
    this.wrap.appendChild(this.stage)
    document.body.prepend(this.wrap)
    this.ro = new ResizeObserver(([e]) => {
      this.stage.style.transform = `scale(${e.contentRect.width / 640})`
    })
    this.ro.observe(this.wrap)
    this.ready = this.load()
  }
  private loadcount = 0 // +0xc
  private ls: XNode | null = null
  private async load() {
    const app = parseXml(await (await fetch(url('app.xml'))).text())
    const ls = (this.ls = at(app, 'application/loadscreen'))
    const num = (k: string) => parseInt(textOf(child(ls, k)), 10)
    this.loadcount = num('loadcount')
    const [bg, title, sandlot] = await Promise.all([
      img(url(child(ls, 'background')!.attrs.bitmap)),
      withAlpha(child(ls, 'title')),
      withAlpha(child(ls, 'sandlot')),
    ])
    this.art = { bg: pic(bg), title: pic(title), sandlot: pic(sandlot) }
    this.draw()
    requestAnimationFrame(this.loop)
  }
  /** app.txt <loadscreen><loadcount>: the steps of the whole load (known once ready) */
  get total() {
    return this.loadcount
  }
  /** one load step (a draw of 0x42afc0, which counts itself) */
  step() {
    this.count++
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
      const w = this.art.bg.w,
        h = this.art.bg.h
      const n = this.last ? (now - this.last) / (1000 / 60) : 1
      this.x -= 2 * n
      if (w < this.x) this.x -= w
      while (this.x < 0) this.x += w
      this.y += L.dy * n
      while (h < this.y) this.y -= h
      while (this.y < 0) this.y += h
    }
    this.last = now
    this.draw()
    requestAnimationFrame(this.loop)
  }
  private draw() {
    const a = this.art
    if (!a) return
    const len = Math.trunc(this.loadcount / 2),
      x = (640 >> 1) - Math.trunc(len / 2),
      done = Math.trunc(Math.min(this.count, this.loadcount) / 2)
    // the background tiled from its place; the bar: 0x452c80's BltFast with flags 6 (colour fill, opacity) and fill
    // colour 0 at opacity 0x80, then red, then yellow inside it
    this.root.render(
      <>
        <div
          className="bg"
          style={{
            backgroundImage: `url(${a.bg.src})`,
            backgroundPosition: `${Math.trunc(this.x)}px ${Math.trunc(this.y)}px`,
          }}
        />
        <img className="lsb" src={a.title.src} alt="" style={{ left: (640 >> 1) - (a.title.w >> 1), top: L.title }} />
        {box(x - 2, L.bar, len + 4, 10, `rgba(0, 0, 0, ${0x80 / 255})`)}
        {box(x - 2, L.bar, done + 4, 10, '#f00')}
        {box(x, L.bar + 2, done, 6, '#ff0')}
        <img className="lsb" src={a.sandlot.src} alt="" style={{ left: (640 >> 1) - (a.sandlot.w >> 1), top: L.logo }} />
      </>,
    )
  }
  close() {
    this.ro.disconnect()
    this.root.unmount()
    this.wrap.remove()
    this.art = null
    this.ls = null
  }
}
