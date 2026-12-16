import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import App from './App.tsx'
import { App as Application } from './app.ts'
import { loadData, names, text, bytes } from './archive.ts'
import { addFont, familyOf, fontFiles, hasFont, makeFont } from './bitmapFonts.ts'
import { loadMenuArt, artCount } from './assetmap.ts'
import { LoadScreen } from './loadscreen.tsx'
import { watchFullscreen } from './settings.ts'
import { Game } from './game/game.ts'
import { node } from './db.ts'
import { installDevTools } from './devtools.ts'
import './style.css'

// no context menu anywhere on the page (right click, or a long tap)
document.addEventListener('contextmenu', e => e.preventDefault())

/* The loading screen is up first and counts the load steps: the game's data as it downloads, then each image the menus
   and the game's chrome use, so its bar fills at the end of the load. */
const screen = new LoadScreen()
/* a load step: counted on the loading screen; every ~16 ms of work the browser gets a turn to show it */
let slice = performance.now()
async function step() {
  screen.step()
  if (performance.now() - slice > 16) {
    await new Promise(r => setTimeout(r, 0))
    slice = performance.now()
  }
}
async function boot() {
  await screen.ready
  // the first half of the bar is the data as it downloads; the second half the fonts and the art
  const total = screen.total,
    half = total >> 1
  await loadData(async f => {
    while (screen.steps < Math.round(f * half)) await step()
  })
  const fonts = fontFiles(
    names()
      .filter(n => /^assets\/xml\/.*\.txt$/.test(n))
      .map(text),
  )
  watchFullscreen()
  const app = new Application()
  const game = new Game(app)
  app.init(game)
  await game.init(node('game')!)
  installDevTools(app)
  const n = fonts.length + artCount()
  let done = 0
  const advance = async () => {
    done++
    const want = half + Math.round((done / n) * (total - half))
    while (screen.steps < want) await step()
  }
  // the fonts' bitmaps as web fonts for the text (bitmapFonts.ts)
  for (const f of fonts) {
    const family = familyOf(f.bitmap)
    if (!hasFont(family)) await addFont(family, (await makeFont(family, bytes(f.bitmap), bytes(f.alpha), text(f.metrics))).ttf)
    await advance()
  }
  await app.menu.load()
  await loadMenuArt(advance)
  const root = createRoot(document.getElementById('root')!)
  flushSync(() => root.render(<App app={app} />))
  screen.close()
}
if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', () => {
    boot()
  })
else boot()
