/* Developer helpers, installed only when the page is served from localhost or opened from a file:/// URL. */
import type { App } from './app.ts'

export function installDevTools(app: App) {
  const h = location.hostname
  if (location.protocol !== 'file:' && h !== 'localhost' && h !== '127.0.0.1' && h !== '[::1]') return
  const doc =
    "sg2PlayLevel(level): starts a game at a level, as the level selector's Play This Level does (5 lives, no points): " +
    `\`level\` is its place in the level list (0 = ${app.maps[0]?.name}, up to ${app.maps.length - 1}) or its map ` +
    "file ('12.map', 'bonus3.map'); like any level played, it becomes the highest reached if it is past it"
  const play = (level: number | string) => {
    const i =
      typeof level === 'number' ? Math.trunc(level) : app.maps.findIndex(m => m.file.toLowerCase() === level.toLowerCase())
    if (!app.maps[i]) throw new Error(`no level ${level} (0..${app.maps.length - 1}, or a map file of /mapset)`)
    app.game?.end()
    app.menu.open('none')
    app.game?.setLives(5)
    app.game?.start(i)
  }
  ;(globalThis as unknown as Record<string, unknown>).sg2PlayLevel = play
  console.log('[sg2] dev tools (localhost / file:/// only):\n  ' + doc)
}
