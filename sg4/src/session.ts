/* The one Game of the app (0x4131f0 runs once, at start-up); every level is loaded into it. */
import { Game } from './game/game.ts'
import { useStore } from './store.ts'
import { live } from './layout.ts'

let game: Game | null = null
/** made at start-up, after the profiles are read: the HUD draws the profile's lives (DAT_004ef6c0) */
export function initGame() {
  game = new Game(() => useStore.getState().prog?.lives ?? 0)
  const g = game
  live.hudScore = () => Math.trunc(g.hud.score / 10)
}
export function theGame(): Game {
  if (!game) throw new Error('the game has not been made')
  return game
}
