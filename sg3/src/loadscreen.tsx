/* MainLoadScreen (vtable MainLoadScreen, ctor 0x43abd0, draw 0x43ad50), shown while the game's data loads. Every load step
   redraws it: the background tile moves 2 px left (wrapping), the title at ((640 - w) / 2, 35), the bar cut to
   round(w * min(1, steps / loadcount) / 28) * 28 at (320 - loadcount / 6, 235), the Sandlot logo centred at y 265, and the
   build string right-aligned at (637, 460). The data is not there yet, so its own files are static ones extracted from it
   (sg3/assets/loadscreen: app.txt's <loadscreen> and <version> as app.xml, and the images they name). The text is an HTML
   element in the font's web font, like the rest of the game's text; that font is made in advance from the data
   (scripts/loadscreen-font.ts: <family>.woff2, and <family>.json with its cell height and advances).
   It is the page's elements, rendered by React into its own root until the game's app takes over: the background one
   element with the tile repeated from its place, the pictures images, the bar its picture cut to its length. */
import { createRoot } from 'react-dom/client'
import { advance } from './cells.ts'
import { addFont, familyOf } from './bitmapFonts.ts'
import { parseXml, at, child, textOf, type XNode } from './xml.ts'

/** a file of sg3/assets/loadscreen, by the data path that names it */
const url = (path: string) => 'loadscreen/' + path.replace(/^.*\//, '')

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
type Pic = { src: string; w: number; h: number }
const pic = (c: HTMLCanvasElement | HTMLImageElement): Pic =>
  c instanceof HTMLCanvasElement ? { src: c.toDataURL(), w: c.width, h: c.height } : { src: c.src, w: c.width, h: c.height }
type Build = { family: string; h: number; x: number; text: string }

function View({ a, x, y, bw, barX, build }: { a: Art; x: number; y: number; bw: number; barX: number; build: Build | null }) {
  return (
    <>
      <div
        className="bg"
        style={{ backgroundImage: `url(${a.bg.src})`, backgroundPosition: `${Math.trunc(x)}px ${Math.trunc(y)}px` }}
      />
      <img className="bm" src={a.title.src} alt="" style={{ left: (640 >> 1) - (a.title.w >> 1), top: 0x23 }} />
      {bw > 0 && (
        <div
          className="bm"
          style={{
            left: barX,
            top: 0xeb,
            width: bw,
            height: a.bar.h,
            backgroundImage: `url(${a.bar.src})`,
            backgroundRepeat: 'no-repeat',
          }}
        />
      )}
      <img className="bm" src={a.sandlot.src} alt="" style={{ left: (640 >> 1) - (a.sandlot.w >> 1), top: 0x109 }} />
      {build && (
        <div
          className="gt"
          style={{
            fontFamily: `"${build.family}"`,
            fontSize: build.h + 'px',
            lineHeight: build.h + 'px',
            transform: `translate(${build.x}px, 460px)`,
          }}
        >
          <span>{build.text}</span>
        </div>
      )}
    </>
  )
}
type Art = { bg: Pic; title: Pic; sandlot: Pic; bar: Pic }

export class LoadScreen {
  private wrap = document.createElement('div')
  private stage = document.createElement('div')
  private root = createRoot(this.stage)
  private art: Art | null = null
  private build: Build | null = null
  private count = 0 // +0x10
  private x = 0 // +0x14
  private y = 0 // +0x18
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
  private loadcount = 0
  private async load() {
    const app = parseXml(await (await fetch(url('app.xml'))).text())
    const ls = at(app, 'application/loadscreen'),
      build = buildNumber(at(app, 'application/version'))
    this.loadcount = parseInt(textOf(child(ls, 'loadcount')), 10)
    // the build string, in the <loadscreen><font> (its web font, made in advance and named after its bitmap), ending at x 637
    // (0x27d - its width), y 460
    const family = familyOf(child(child(ls, 'font'), 'bitmap')!.attrs.bitmap.toLowerCase())
    const font = fetch(url(family + '.json'))
      .then(r => r.json() as Promise<{ family: string; h: number; w: number[] }>)
      .then(async f => {
        await addFont(f.family, `url("${url(f.family + '.woff2')}")`)
        this.build = { family: f.family, h: f.h, x: 637 - advance(f.w, build), text: build }
      })
    const [bg, title, sandlot, bar] = await Promise.all([
      img(url(child(ls, 'background')!.attrs.bitmap)),
      withAlpha(child(ls, 'title')),
      withAlpha(child(ls, 'sandlot')),
      withAlpha(child(ls, 'loading_bar')),
      font,
    ])
    this.art = { bg: pic(bg), title: pic(title), sandlot: pic(sandlot), bar: pic(bar) }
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
      w = a.bg.w,
      h = a.bg.h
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
    const p = Math.min(1, this.count / this.loadcount)
    const bw = Math.round((a.bar.w * p) / 28) * 28
    this.root.render(
      <View a={a} x={this.x} y={this.y} bw={bw} barX={(640 >> 1) - Math.trunc(this.loadcount / 6)} build={this.build} />,
    )
  }
  close() {
    this.ro.disconnect()
    this.root.unmount()
    this.wrap.remove()
    this.art = null
  }
}
