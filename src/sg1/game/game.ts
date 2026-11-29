/* Game (DAT_0043fa54; ctor 0x407d10, init 0x407e10, update 0x408bd0): the level being played, its HUD and its flow. */
import type { App } from '../app.ts'
import type { Text } from '../menu.ts'

export class Game {
  score = 0
  lives = 0
  timer = 0 // +0x3c
  tutorial = false // +0x41
  bonus = false // +0x40
  tournament = false // +0x36
  restart = false // +0xc6
  private next = false // +0xc5
  constructor(private app: App) {}
  /** 0x4085e0: a level is up */
  get active() {
    return false
  }
  setLives(n: number) {
    this.lives = n
  }
  /** 0x408760 */
  start(_index: number) {}
  /** 0x4087c0 */
  end() {}
  /** 0x409180 */
  nextLevel() {}
  /** 0x408bc0 */
  requestNext() {
    this.next = true
  }
  bonusResult(_i: number) {
    return ' '
  }
  flowersText() {
    return ''
  }
  ranking() {
    return ''
  }
  update(_g: CanvasRenderingContext2D, _dt: number) {
    if (this.next) this.next = false
  }
  texts(): Text[] {
    return []
  }
  key(_code: string, _down: boolean) {}
  blur() {}
  get appRef() {
    return this.app
  }
}
