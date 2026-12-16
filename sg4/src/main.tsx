/* The start (0x4043d0): the window and the data (0x403070: pack.boo), then 0x458b50: the global sounds of sounds.txt,
   the four fonts, the mouse cursor, and the menu process run until it ends. The game's 800x600 back buffer is the
   React app's stage (App.tsx), scaled to fit the page; until the data is in, it is black, as the game's window is while
   it reads its data. The game closing (its menu's Quit) is the page going back to the site's front page. */
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import App from './App.tsx'
import { frameStore, show } from './store.ts'
import { loadData } from './archive.ts'
import { listen } from './engine/input.ts'
import { loadFonts } from './engine/font.ts'
import { loadSet, resume } from './engine/sound.ts'
import { loadStrings } from './engine/strings.ts'
import { loadCursor } from './ui.ts'
import { MenuProc } from './menu.ts'
import { run } from './process.ts'
import { loadPause } from './scene.ts'

// no context menu anywhere on the page (right click, or a long tap)
document.addEventListener('contextmenu', e => e.preventDefault())

async function boot() {
  let stage: HTMLDivElement | null = null
  // each frame the game draws is on the page before the next update reads the mouse
  show.now = layers => flushSync(() => frameStore.setState({ layers }))
  flushSync(() =>
    createRoot(document.getElementById('root')!).render(
      <App
        stage={el => {
          stage = el
        }}
      />,
    ),
  )
  listen(stage!, resume)
  await loadData(async () => {})
  loadStrings()
  await loadSet('sounds.txt', 'global')
  await loadFonts()
  await loadCursor()
  await loadPause()
  await run(new MenuProc())
  location.href = '../'
}

boot()

/* the developer's way into a level until the level select is in: sg4PlayLevel('levels/warsaw/1.txt') */
;(window as unknown as { sg4PlayLevel: (f: string, n?: number) => Promise<number> }).sg4PlayLevel = async (f, n = 1) => {
  const { playLevel } = await import('./game/level.ts')
  return playLevel(f, n)
}
