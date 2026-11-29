/* Developer helpers, installed only when the page is served from localhost or opened from a file:/// URL. The level/coin ones change the active profile and
   reload the page; sg3EnterShop opens the shop, sg3PlayLevel starts a level. */
import { useStore, levelRec } from './store.ts'
import { getWorld, WORLDS, recKey } from './worldmap.ts'

/** every world's shop marks (world_map/<world>/shops/<n>/mark level_number), e.g. "1001 pirates" */
function shopList() {
  const out: string[] = []
  for (const w of WORLDS) for (const n of getWorld(w).nodes.keys()) if (n >= 1000) out.push(`${n} ${w}`)
  return out.join(', ')
}

type Tool = { fn: (...a: never[]) => void; doc: string }

export function installDevTools() {
  const h = location.hostname
  if (location.protocol !== 'file:' && h !== 'localhost' && h !== '127.0.0.1' && h !== '[::1]') return
  const needProfile = () => {
    if (useStore.getState().active < 0) throw new Error('no profile is loaded')
  }
  const tools: Record<string, Tool> = {
    sg3SetCoins: {
      doc: "sg3SetCoins(n): sets the active profile's coins (DAT_004ef6cc) to n, then reloads the page",
      fn: ((n: number) => {
        needProfile()
        useStore.getState().dev(p => {
          p.coins = Math.trunc(n)
        })
        location.reload()
      }) as Tool['fn'],
    },
    sg3CompleteLevel: {
      doc: `sg3CompleteLevel(map, level): marks level \`level\` of world \`map\` (${WORLDS.join(', ')}) unlocked and completed, opens the levels it unlocks and the world itself, then reloads the page`,
      fn: ((map: string, n: number) => {
        needProfile()
        const w = WORLDS.indexOf(map)
        if (w < 0) throw new Error(`unknown map "${map}" (${WORLDS.join(', ')})`)
        useStore.getState().dev(p => {
          p.unlocked = p.unlocked.slice()
          p.unlocked[w] = true
          const k = recKey(w, n)
          p.levels[k] = { ...levelRec(p, k), unlocked: true, completed: true }
          for (const u of getWorld(map).nodes.get(n)?.next ?? [])
            if (u !== -1) p.levels[recKey(w, u)] = { ...levelRec(p, recKey(w, u)), unlocked: true }
        })
        location.reload()
      }) as Tool['fn'],
    },
    sg3CompleteWorld: {
      doc: `sg3CompleteWorld(map): marks every level of world \`map\` (${WORLDS.join(', ')}) unlocked and completed and opens the world, then reloads the page (items, tickets and coins are not touched)`,
      fn: ((map: string) => {
        needProfile()
        const w = WORLDS.indexOf(map)
        if (w < 0) throw new Error(`unknown map "${map}" (${WORLDS.join(', ')})`)
        useStore.getState().dev(p => {
          p.unlocked = p.unlocked.slice()
          p.unlocked[w] = true
          for (const n of getWorld(map).nodes.keys())
            if (n < 1000) {
              const k = recKey(w, n)
              p.levels[k] = { ...levelRec(p, k), unlocked: true, completed: true }
            }
        })
        location.reload()
      }) as Tool['fn'],
    },
    sg3PlayLevel: {
      doc: `sg3PlayLevel(map, level): starts level \`level\` of world \`map\` (${WORLDS.join(', ')}) for the active profile, as the world map's Play would (Granny's place on the map moves there; nothing is unlocked)`,
      fn: ((map: string, n: number) => {
        needProfile()
        const w = WORLDS.indexOf(map)
        if (w < 0) throw new Error(`unknown map "${map}" (${WORLDS.join(', ')})`)
        if (!getWorld(map).nodes.has(n) || n >= 1000) throw new Error(`world "${map}" has no level ${n}`)
        useStore.getState().dev(p => {
          p.world = w
          p.pos = n
        })
        useStore.setState({ mapDot: null })
        useStore.getState().go({ target: 'current_levsel' })
      }) as Tool['fn'],
    },
    sg3EnterShop: {
      doc: `sg3EnterShop(shop = 1001): opens that shop for the active profile (${shopList()})`,
      fn: ((n = 1001) => {
        needProfile()
        useStore.getState().enterShop(n)
      }) as Tool['fn'],
    },
  }
  const g = globalThis as unknown as Record<string, unknown>
  for (const [k, t] of Object.entries(tools)) g[k] = t.fn
  console.log(
    '[sg3] dev tools (localhost / file:/// only):\n' +
      Object.values(tools)
        .map(t => '  ' + t.doc)
        .join('\n'),
  )
}
