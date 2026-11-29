/** The font cell of a char (0x457420, 0x457190, 0x4572f0, 0x457570): the game's chars are signed bytes, ch - 32, below 0 cell 0, past 0x5f
    cell 0x5f; so the control chars and every byte from 0x80 up (here: past U+007F) are cell 0. */
export const cellOf = (ch: string) => {
  const c = ch.charCodeAt(0)
  return c < 32 || c > 127 ? 0 : c - 32
}

/** the width of a string in a font with these advances: the sum of its cells' (0x457570) */
export function advance(w: number[], s: string): number {
  let t = 0
  for (const ch of s) t += w[cellOf(ch)]
  return t
}
