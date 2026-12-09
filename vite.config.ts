import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// the games, each a folder: <game>/index.html (its page), <game>/src (its code) and <game>/assets (its files: the game's
// data GrannyData00.data, icon, loading screen files extracted from the data, help pages), the assets served beside the
// page (<game>/GrannyData00.data, <game>/help/..., as the game's code fetches them)
const GAMES = ['sg1', 'sg2', 'sg2.5', 'sg3', 'sg4']
const ROOT = import.meta.dirname

// The help pages are the games' own files, each in its own encoding: SG1 to SG3's windows-1252 (most saying so in a
// <meta>, the rest saying nothing, which a browser reads as windows-1252 too), SG4's utf-8 (saying so, one with a byte
// order mark as well). Static hosts such as GitHub Pages send html as utf-8 and can't be told otherwise, and that
// header outranks a page's <meta>, so a windows-1252 page's few non-ASCII characters (©, ®, ’, no-break space) would
// show as �. The files in <game>/assets/help/ stay as the games shipped them; what's served (dev) and written (build)
// is each page read in its own encoding (a byte order mark's, else its <meta>'s, else windows-1252) with every
// non-ASCII character replaced by its numeric character reference, which leaves the pages pure ASCII, the same read
// in any encoding.
function helpPageEncoding(bytes: Uint8Array) {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8'
  // as a browser looks for a <meta> declaration: in the first 1024 bytes
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  const m = /<meta\b[^>]*\bcharset\s*=\s*["']?([\w.:-]+)/i.exec(head)
  return m?.[1].toLowerCase() ?? 'windows-1252'
}
function asciiHelpPage(bytes: Uint8Array) {
  return new TextDecoder(helpPageEncoding(bytes)).decode(bytes).replace(/[\u0080-\u{10ffff}]/gu, c => `&#${c.codePointAt(0)};`)
}
const isHelpPage = (rel: string) => /^help\/[^/]+\.htm$/.test(rel)

const TYPES: Record<string, string> = {
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.woff2': 'font/woff2',
  '.css': 'text/css',
}

// the dev and preview servers' responses are never cached, so a change to a game's code or files shows on reload
const NO_CACHE = { 'Cache-Control': 'no-store, no-cache, must-revalidate', Pragma: 'no-cache', Expires: '0' }

function gameAssets(): Plugin {
  let outDir = ''
  return {
    name: 'game-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    // dev: /<game>/<path> from <game>/assets/<path> when that file exists
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0])
        const m = /^\/([^/]+)\/(.+)$/.exec(path)
        if (!m || !GAMES.includes(m[1])) return next()
        const rel = normalize(m[2]).replace(/\\/g, '/')
        if (rel.startsWith('..')) return next()
        const file = join(ROOT, m[1], 'assets', rel)
        if (!existsSync(file) || !statSync(file).isFile()) return next()
        res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream')
        for (const [k, v] of Object.entries(NO_CACHE)) res.setHeader(k, v)
        const bytes = readFileSync(file)
        res.end(isHelpPage(rel) ? asciiHelpPage(bytes) : bytes)
      })
    },
    // build: <game>/assets copied into the built <game>/, the help pages made ASCII
    writeBundle() {
      for (const game of GAMES) {
        cpSync(join(ROOT, game, 'assets'), join(outDir, game), { recursive: true })
        const help = join(outDir, game, 'help')
        if (!existsSync(help)) continue
        for (const page of readdirSync(help).filter(f => f.endsWith('.htm')))
          writeFileSync(join(help, page), asciiHelpPage(readFileSync(join(help, page))))
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), gameAssets()],
  // relative URLs, so the built site works from any path
  base: './',
  // each game's assets are served by gameAssets, not a shared public folder
  publicDir: false,
  server: { headers: NO_CACHE },
  preview: { headers: NO_CACHE },
  build: {
    rollupOptions: {
      input: Object.fromEntries([['index', resolve(ROOT, 'index.html')], ...GAMES.map(g => [g, resolve(ROOT, g, 'index.html')])]),
    },
  },
})
