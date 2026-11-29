/* The screen mode. (SG2 has no settings.dat: the volumes are each player's, in profile<n>.dat, see app.ts.)
   Fullscreen is the browser's: the page (document element) goes fullscreen, and (as in SG3) the Keyboard Lock API holds
   Escape so a short press reaches the game (the in-game menu, as in the original's 0x41a780) while holding it leaves
   fullscreen. */

/** the keyboard let go once fullscreen ends */
export function watchFullscreen() {
  document.addEventListener('fullscreenchange', () => {
    if (!isFullscreen()) (navigator as Navigator & { keyboard?: { unlock(): void } }).keyboard?.unlock()
  })
}

/* ---- screen mode (0x456b90 is it fullscreen, 0x456b30 set it) ---- */
export const fsAvailable = () => !!document.fullscreenEnabled
export const isFullscreen = () => !!document.fullscreenElement
export async function setFullscreen(on: boolean) {
  try {
    if (on && !isFullscreen()) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      // Escape stays with the page: a short press is a key press, holding it leaves fullscreen
      await (navigator as Navigator & { keyboard?: { lock(keys?: string[]): Promise<void> } }).keyboard?.lock(['Escape'])
    } else if (!on && isFullscreen()) await document.exitFullscreen()
  } catch {
    /* refused (no permission in this frame) */
  }
}
