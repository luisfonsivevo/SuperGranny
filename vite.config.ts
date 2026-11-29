import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// the games, each a page (<game>/index.html) with its files in assets/<game>/ served beside it
const GAMES = ['sg1', 'sg2', 'sg3']

// The help pages are the games' own files, encoded as windows-1252. Static hosts such as GitHub Pages send html as
// utf-8 and can't be told otherwise, so their few non-ASCII characters (©, ®, ’, no-break space) would show as �.
// The files in assets/<game>/help/ stay as the games shipped them; what's served (dev) and written (build) has each
// non-ASCII character replaced by its numeric character reference, which leaves the pages pure ASCII.
const windows1252 = new TextDecoder('windows-1252')

function asciiHelpPage(bytes: Uint8Array) {
  return windows1252.decode(bytes).replace(/[\u0080-\u{10ffff}]/gu, c => `&#${c.codePointAt(0)};`)
}

function helpPages(): Plugin {
  let publicDir = ''
  let outDir = ''
  return {
    name: 'help-pages',
    configResolved(config) {
      publicDir = config.publicDir
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0])
        const m = /^\/([^/]+)\/help\/([^/]+\.htm)$/.exec(path)
        if (!m || !GAMES.includes(m[1])) return next()
        let bytes
        try {
          bytes = readFileSync(join(publicDir, m[1], 'help', m[2]))
        } catch {
          return next()
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(asciiHelpPage(bytes))
      })
    },
    writeBundle() {
      for (const game of GAMES) {
        const dir = join(outDir, game, 'help')
        for (const page of readdirSync(dir).filter(f => f.endsWith('.htm')))
          writeFileSync(join(dir, page), asciiHelpPage(readFileSync(join(dir, page))))
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), helpPages()],
  // relative URLs, so the built site works from any path
  base: './',
  // served as they are (apart from the help pages, see helpPages): each game's data (GrannyData00.data), icon, loading
  // screen files extracted from the data, and help pages
  publicDir: 'assets',
  build: {
    rollupOptions: {
      input: Object.fromEntries([
        ['index', resolve(import.meta.dirname, 'index.html')],
        ...GAMES.map(g => [g, resolve(import.meta.dirname, g, 'index.html')]),
      ]),
    },
  },
})
