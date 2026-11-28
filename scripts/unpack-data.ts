/* Unpacks assets/GrannyData00.data into a folder, every file at its path in the archive (assets/xml/ui.txt, ...), the
   scrambled XML files unscrambled, so the game's data can be read and searched. Uses the game's own archive reader
   (src/archive.ts). Run: npm run unpack-data -- OUT_DIR */
import fs from 'node:fs'
import path from 'node:path'
import { contents, names, openArchive } from '../src/archive.ts'

const out = process.argv[2]
if (!out) {
  console.error('usage: npm run unpack-data -- OUT_DIR')
  process.exit(1)
}
const raw = fs.readFileSync(new URL('../assets/GrannyData00.data', import.meta.url))
openArchive(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
const all = names()
for (const name of all) {
  const file = path.join(out, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents(name))
}
console.log(`${all.length} files unpacked into ${out}`)
