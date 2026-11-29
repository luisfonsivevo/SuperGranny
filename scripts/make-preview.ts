/* Makes <game>/assets/previews/1.png, the picture of Granny's Quest's first level that the level selector shows before a
   player has played it (sg1 and sg2 ship one; see sg2/src/menu.ts previewOf). It is the game's own preview: the game is
   run in headless Chrome from the dev server, its first level started with the dev tools (sg2PlayLevel(0)), and the
   picture the level's start saves in the browser's storage (sg2/src/game/game.ts) is written out.
   Run: npm run make-preview -- sg2|sg2.5 [path to chrome, default google-chrome] */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'

const [game, chrome = 'google-chrome'] = process.argv.slice(2)
const STORE: Record<string, string> = { sg2: 'sg2-preview-/1', 'sg2.5': 'sg2_5-preview-/1' }
if (!STORE[game]) {
  console.error('usage: npm run make-preview -- sg2|sg2.5 [chrome]')
  process.exit(1)
}
const root = path.resolve(import.meta.dirname, '..')
const server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { port: 0 }, logLevel: 'error' })
await server.listen()
const port = (server.httpServer!.address() as { port: number }).port
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-'))
const browser = spawn(chrome, [
  '--headless=new',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  '--autoplay-policy=no-user-gesture-required',
  'about:blank',
])

try {
  // Chrome prints its DevTools address on stderr once it listens
  const ws: string = await new Promise((resolve, reject) => {
    let err = ''
    browser.stderr.on('data', (d: Buffer) => {
      err += d
      const m = /DevTools listening on (ws:\S+)/.exec(err)
      if (m) resolve(m[1])
    })
    browser.on('exit', c => reject(new Error(`chrome exited (${c}): ${err}`)))
  })
  const sock = new WebSocket(ws)
  await new Promise(r => sock.addEventListener('open', r, { once: true }))
  let id = 0
  const waiting = new Map<number, (v: { result?: Record<string, unknown>; error?: { message: string } }) => void>()
  sock.addEventListener('message', e => {
    const m = JSON.parse(String(e.data))
    waiting.get(m.id)?.(m)
    waiting.delete(m.id)
  })
  const send = async (method: string, params: object = {}, sessionId?: string) => {
    const n = ++id
    const reply = await new Promise<{ result?: Record<string, unknown>; error?: { message: string } }>(r => {
      waiting.set(n, r)
      sock.send(JSON.stringify({ id: n, method, params, sessionId }))
    })
    if (reply.error) throw new Error(`${method}: ${reply.error.message}`)
    return reply.result!
  }
  const { targetId } = await send('Target.createTarget', { url: `http://localhost:${port}/${game}/` })
  const { sessionId } = (await send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
  /** runs `body` in the page as an async function and returns its value */
  const run = async (body: string) => {
    const r = (await send(
      'Runtime.evaluate',
      { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true },
      sessionId,
    )) as { result: { value?: unknown }; exceptionDetails?: { text: string } }
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
    return r.result.value
  }
  /* in the page: each frame until `test` holds (the game's own frames drive it; there is no fixed wait) */
  const until = (test: string) =>
    `await new Promise(done => { const f = () => (${test}) ? done() : requestAnimationFrame(f); f() })`
  await run(until(`typeof globalThis.sg2PlayLevel === 'function'`))
  const url = (await run(`localStorage.clear(); sg2PlayLevel(0); ${until(`localStorage.getItem('${STORE[game]}')`)};
    return localStorage.getItem('${STORE[game]}')`)) as string
  const out = path.join(root, game, 'assets', 'previews', '1.png')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, Buffer.from(url.replace(/^data:image\/png;base64,/, ''), 'base64'))
  console.log(`wrote ${path.relative(root, out)}`)
  sock.close()
} finally {
  browser.kill()
  await server.close()
  fs.rmSync(profile, { recursive: true, force: true })
}
