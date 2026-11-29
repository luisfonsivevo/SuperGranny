/* Developer helpers, installed only when the page is served from localhost or opened from a file:/// URL. */
import type { App } from './app.ts'
import { GAME } from '../../sg2.5/src/ww.ts'

type Tool = { fn: (...a: never[]) => void; doc: string }

export function installDevTools(app: App) {
  const h = location.hostname
  if (location.protocol !== 'file:' && h !== 'localhost' && h !== '127.0.0.1' && h !== '[::1]') return
  /** a level by its place in the level list or its map file */
  const levelOf = (level: number | string) => {
    const i =
      typeof level === 'number' ? Math.trunc(level) : app.maps.findIndex(m => m.file.toLowerCase() === level.toLowerCase())
    if (!app.maps[i]) throw new Error(`no level ${level} (0..${app.maps.length - 1}, or a map file 1.map..)`)
    return i
  }
  const which = `\`level\` is its place in the level list (0 = ${app.maps[0]?.name}, up to ${app.maps.length - 1}) or its map file`
  const tools: Record<string, Tool> = {
    sg2PlayLevel: {
      doc: `sg2PlayLevel(level): starts Granny's Quest at a level, as the level selector's Play This Level does (5 lives, no points): ${which} ('12.map'); like any level played, it becomes the highest reached if it is past it`,
      fn: ((level: number | string) => {
        const i = levelOf(level)
        app.game?.end()
        app.startQuest(i)
      }) as Tool['fn'],
    },
    sg2CompleteLevel: {
      doc: `sg2CompleteLevel(level): marks a level of Granny's Quest done for the current player: the next one becomes reachable in the level selector, as finishing it would make it; ${which}`,
      fn: ((level: number | string) => app.completeLevel(levelOf(level))) as Tool['fn'],
    },
  }
  const g = globalThis as unknown as Record<string, unknown>
  for (const [k, t] of Object.entries(tools)) g[k] = t.fn
  console.log(`[${GAME}] dev tools (localhost / file:/// only):`)
  for (const t of Object.values(tools)) console.log(t.doc)
}
