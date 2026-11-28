import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// The help pages are the game's own files, encoded as windows-1252. Static hosts such as GitHub Pages send html as
// utf-8 and can't be told otherwise, so their few non-ASCII characters (©, ®, ’, no-break space) would show as �.
// The files in assets/help/ stay as the game shipped them; what's served (dev) and written (build) has each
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
        const page = /^\/help\/([^/]+\.htm)$/.exec(path)?.[1]
        if (!page) return next()
        let bytes
        try {
          bytes = readFileSync(join(publicDir, 'help', page))
        } catch {
          return next()
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(asciiHelpPage(bytes))
      })
    },
    writeBundle() {
      const dir = join(outDir, 'help')
      for (const page of readdirSync(dir).filter(f => f.endsWith('.htm')))
        writeFileSync(join(dir, page), asciiHelpPage(readFileSync(join(dir, page))))
    },
  }
}

export default defineConfig({
  plugins: [react(), helpPages()],
  // relative URLs, so the built site works from any path
  base: './',
  // served as they are (apart from the help pages, see helpPages): the game's data (GrannyData00.data), the icon, the
  // loading screen's files extracted from the data, and the game's help pages
  publicDir: 'assets',
})
