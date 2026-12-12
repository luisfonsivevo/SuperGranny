/* The in-game HUD (IngameHud, Game+0x98; init 0x410e20, draw 0x4115c0): a strip at the bottom with the level's name, the
   lives, the flower power and the score, and a menu button. It keeps the lives (+0x54), flower power (+0x58) and score
   (+0x5c), each with a scrambled copy (+0x68, +0x64, +0x60) against a random salt (+0x6c) that every read checks; the
   copies always agree here, so they are left out. The score is kept in tenths: the HUD and the pages show it / 10. */
import type { Img } from '../archive.ts'
import type { XNode } from '../xml.ts'
import { child } from '../xml.ts'
import { fontOf, type Font } from '../ui.ts'
import { cursor, overBox, pointer, type Text } from '../menu.ts'
import { SoundList } from './anim.ts'
import { pic } from './skin.ts'
import { randUnit } from './float.ts'

type Box = { x: number; y: number; w: number; h: number }
const num = (n: XNode | null, k: string) => parseInt(n?.attrs[k] ?? '0', 10) | 0
const box = (n: XNode | null): Box => ({ x: num(n, 'x'), y: num(n, 'y'), w: num(n, 'w'), h: num(n, 'h') })

/** a string's width in a font (0x428f00) */
export function widthOf(f: Font, s: string) {
  let w = 0
  for (const ch of s) {
    const c = ch.charCodeAt(0) - 32
    w += 0 <= c && c < 96 ? f.w[c] : f.w[0]
  }
  return w
}

export class Hud {
  private bitmap!: Img // +0x14
  private button!: Img // +0x18
  private font!: Font // +0xc
  bigFont!: Font // +0x10: the timers
  private mapname!: Box // +0x1c
  private bx = 0 // +0x24
  private by = 0
  private lives!: Box // +0x2c
  private score!: Box // +0x34
  private flower!: Box // +0x3c
  private extraLife!: SoundList // +0x44
  private over!: SoundList // +0x48
  private click!: SoundList // +0x4c
  private hover = false // +0x50
  livesN = 0 // +0x54
  flowerPower = 0 // +0x58
  scoreN = 0 // +0x5c
  mapName = 'test' // +0x70

  static async make(n: XNode) {
    const h = new Hud()
    h.bitmap = (await pic(child(n, 'bitmap')))!
    h.button = (await pic(child(n, 'button')))!
    h.font = fontOf(child(n, 'font'))!
    h.bigFont = fontOf(child(n, 'factory_font'))!
    h.mapname = box(child(n, 'mapname'))
    h.lives = box(child(n, 'lives'))
    h.flower = box(child(n, 'flowerpower'))
    h.bx = num(child(n, 'button'), 'x')
    h.by = num(child(n, 'button'), 'y')
    h.score = box(child(n, 'score'))
    const sfx = child(n, 'sfx')
    h.extraLife = new SoundList(child(sfx, 'extralife')!)
    h.over = new SoundList(child(sfx, 'ingamemouseover')!)
    h.click = new SoundList(child(sfx, 'ingamemouseclick')!)
    // the salt of the scrambled copies (+0x6c): unused here, but the rand() it draws is kept
    randUnit()
    h.hover = false
    return h
  }
  /** 0x411a30 / 0x411a50 */
  setLives(n: number) {
    this.livesN = n
  }
  /** 0x411a80 */
  setScore(n: number) {
    this.scoreN = n
  }
  /** 0x411aa0 */
  addScore(n: number) {
    this.scoreN += n
  }
  /** 0x411b30: the score shown */
  get points() {
    return Math.trunc(this.scoreN / 10)
  }
  /** 0x411950 */
  setFlowerPower(n: number) {
    this.flowerPower = n
  }
  /** 0x411970: flower power, 10 points each; at 100, an extra life */
  addFlowerPower(n: number) {
    this.scoreN += n * 10
    this.flowerPower += n
    if (99 < this.flowerPower) {
      this.flowerPower -= 100
      this.extraLife.play()
      this.livesN++
    }
  }

  /** 0x4115c0: true when its menu button is clicked; `live`: no menu is up */
  draw(g: CanvasRenderingContext2D, texts: Text[], live: boolean): boolean {
    const top = 480 - this.bitmap.h
    g.drawImage(this.bitmap.el, 0, top)
    let clicked = false
    if (live) {
      // the button's box: 1 <= mx < its width, 1 <= my < its height
      if (!overBox(this, this.bx, this.by + top, this.button.w, this.button.h)) this.hover = false
      else {
        if (!this.hover) this.over.play()
        this.hover = true
        cursor.hand = true
        g.drawImage(this.button.el, this.bx, this.by + top)
        if (pointer.pressed === this) {
          this.click.play()
          clicked = true
        }
      }
    }
    const f = this.font,
      fh = f.h
    const mid = (b: Box) => b.y + top + Math.trunc((b.h - fh) / 2)
    texts.push({ font: f, text: this.mapName, x: this.mapname.x, y: mid(this.mapname) })
    const centred = (b: Box, s: string) =>
      texts.push({ font: f, text: s, x: Math.trunc((b.w - widthOf(f, s)) / 2) + b.x, y: mid(b) })
    centred(this.lives, String(this.livesN))
    centred(this.flower, String(this.flowerPower))
    centred(this.score, String(this.points))
    return clicked
  }
  /** 0x411ae0: a timer's number, in the middle at the top */
  timer(texts: Text[], s: string) {
    texts.push({ font: this.bigFont, text: s, x: 320 - Math.trunc(widthOf(this.bigFont, s) / 2), y: 0 })
  }
}
