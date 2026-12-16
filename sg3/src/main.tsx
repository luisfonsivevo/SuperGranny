import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import App from './App.tsx'
import { start } from './store.ts'
import { loadData, names, text, bytes } from './archive.ts'
import { addFont, familyOf, fontFiles, hasFont, makeFont } from './bitmapFonts.ts'
import { loadMenuArt, artCount } from './assetmap.ts'
import { buildPages, buildChrome } from './ui.ts'
import { LoadScreen } from './loadscreen.tsx'
import { loadSettings } from './settings.ts'
import { installDevTools } from './devtools.ts'
import { initGame } from './session.ts'
import './style.css'

// no context menu anywhere on the page (right click, or a long tap)
document.addEventListener('contextmenu', e => e.preventDefault())

/* The loading screen is up first and counts the load steps: the game's data as it downloads, then each menu image, so its
   bar fills at the end of the load. */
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
  // the first half of the bar is the data as it downloads; the second half the menu art (how much there is is only known
  // once the pages have been read from the data)
  const total = screen.total,
    half = total >> 1
  await loadData(async f => {
    while (screen.steps < Math.round(f * half)) await step()
  })
  // the fonts' bitmaps as web fonts for the text (bitmapFonts.ts), each one a load step
  for (const f of fontFiles(
    names()
      .filter(n => /^assets\/xml\/.*\.txt$/.test(n))
      .map(text),
  )) {
    const family = familyOf(f.bitmap)
    if (!hasFont(family)) await addFont(family, (await makeFont(family, bytes(f.bitmap), bytes(f.alpha), text(f.metrics))).ttf)
    await step()
  }
  buildPages()
  buildChrome()
  const n = artCount()
  let done = 0
  await loadMenuArt(async () => {
    done++
    const want = half + Math.round((done / n) * (total - half))
    while (screen.steps < want) await step()
  })
  loadSettings()
  start()
  initGame()
  installDevTools()
  // the menu is rendered (and scaled, in its layout effect) before the loading screen goes, so no unscaled frame shows
  const root = createRoot(document.getElementById('root')!)
  flushSync(() => root.render(<App />))
  screen.close()
}
if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', () => {
    boot()
  })
else boot()
