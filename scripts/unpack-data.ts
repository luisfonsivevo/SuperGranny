/* Unpacks a game's data (<game>/assets/GrannyData00.data) into a folder, every file at its path in the archive
   (assets/xml/ui.txt, ...), the scrambled XML files unscrambled, so the game's data can be read and searched. Both games'
   archives have the same format, read by the game's own reader (sg3/src/archive.ts).
   Run: npm run unpack-data -- sg1|sg2|sg2.5|sg3 OUT_DIR */
import fs from 'node:fs'
import path from 'node:path'
import { contents, names, openArchive } from '../sg3/src/archive.ts'

const [game, out] = process.argv.slice(2)
if (!out || !['sg1', 'sg2', 'sg2.5', 'sg3'].includes(game)) {
  console.error('usage: npm run unpack-data -- sg1|sg2|sg2.5|sg3 OUT_DIR')
  process.exit(1)
}
const raw = fs.readFileSync(new URL(`../${game}/assets/GrannyData00.data`, import.meta.url))
openArchive(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
const all = names()
for (const name of all) {
  const file = path.join(out, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents(name))
}
console.log(`${all.length} files unpacked into ${out}`)
