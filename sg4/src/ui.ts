/* The menus' object classes (the UI* OCreators) that the boot, the splash screens and the main menu use. Offsets are
   the C++ objects'. A UI object's receiver (a button's +200, a label's +0x48, a slider's +0x4c, a time trigger's +0x54)
   is set by the manager that adds it (0x45bc00, 0x4895e0): the manager, which answers its value queries (+4) and takes
   its events. */
import { GameObject } from './engine/objects.ts'
import { Cur, type SList } from './sexp.ts'
import { CollisionChunk, MessageSystem, PositionChunk, SpriteRenderChunk, TextRenderChunk } from './engine/systems.ts'
import { showCursor } from './scene.ts'
import { Player, animSet, roundEven } from './engine/anim.ts'
import { pressed, down } from './engine/input.ts'
import { addSample, music, ownEvent, play, playEvent, stopEvent } from './engine/sound.ts'
import { tr } from './engine/strings.ts'
import { TextAlign } from './game/codes.ts'

/** what a UI object's receiver is: the manager's MessageReceiver */
export type UIReceiver = {
  message(code: string, param: unknown, from?: unknown): void | Promise<void>
  /** vtable +4 (Menu 0x45d4b0, UserInterface 0x48a2e0): a value by its code, as text */
  value(code: string): string
  /** vtable +8 (Menu 0x45afa0): a slider's value set */
  setValue?(code: string, v: number): void
}

/** the mouse cursor (DAT_0053a120): gfx/interface/mouse.ani; a menu sets it to its arrow each update (0x45baf0), a
    button the mouse is over to its hand; drawn at the mouse (0x45af10): the page's element at the pointer (View.tsx) */
export const cursor = new Player()
export async function loadCursor() {
  cursor.setFile(await animSet('gfx/interface/mouse.ani'))
}
export function drawCursor() {
  showCursor()
}

/** DAT_0053a55c: a button with a tooltip has the mouse this update (the menu clears it before its objects update) */
export const hover = { claimed: false }

/** 0x476430: an animation's first frame's rectangle about its pivot, as whole numbers (each truncated: the left
    and top its pivot negated, the right and bottom its size added to them) */
export function frameRect(fr: { w: number; h: number; px: number; py: number }) {
  const x0 = Math.trunc(-fr.px),
    y0 = Math.trunc(-fr.py)
  return { x0, y0, x1: Math.trunc(fr.w + x0), y1: Math.trunc(fr.h + y0) }
}

/** each (key ...) list of a Data list */
export function* data(l: SList | null): Generator<[string, Cur]> {
  if (!l) return
  for (let i = 1; i < l.length; i++) {
    const e = l[i]
    if (Array.isArray(e) && e.length && typeof e[0] === 'string') yield [e[0], new Cur(e)]
  }
}
export const int = (c: Cur) => Math.trunc(c.num())
export const code4 = (s: string) => s.slice(0, 4)

/** the fades of UIStatic (0x47cea0) and UIBitmapButton (0x483b70): the alpha from 1 (times the base) */
function fade(t: number, fis: number, fit: number, fos: number, fot: number, base: number, mul: boolean) {
  let a = base,
    force = false
  if (fis >= 0) {
    if (fis <= t && t <= fis + fit) a = mul ? ((t - fis) / fit) * base : (t - fis) / fit
    else if (t < fis) a = 0
  }
  if (fos >= 0) {
    if (fos <= t && t <= fos + fot) a = mul ? (1 - (t - fos) / fot) * base : 1 - (t - fos) / fot
    else if (t > fos) {
      a = 0
      force = true
    }
  }
  a = Math.fround(a)
  return { a, set: force || a !== 1 }
}

export class UIObject extends GameObject {
  override readonly cls: string = 'UIObject'
  animate = false // +0x41
  /** 0x47d520 */
  override loadData(l: SList | null) {
    this.animate = false
    for (const [k, c] of data(l)) if (k === 'animate') this.animate = int(c) !== 0
  }
  sprite(id = '') {
    return this.chunk<SpriteRenderChunk>('SPRT', id)
  }
  text() {
    return this.chunk<TextRenderChunk>('TEXT')
  }
  pos() {
    return this.chunk<PositionChunk>('POSI')
  }
  coli() {
    return this.chunk<CollisionChunk>('COLI')
  }
  /** the manager's message system: events are posted to it and sent at its update */
  post(to: UIReceiver | null, code: string, param: unknown = 0) {
    if (!to || !code) return
    this.man.system<MessageSystem>('MSGS')?.post(to, code, param)
  }
}

/** UIStatic (ctor 0x421d90, LoadData 0x47d650, update 0x47cea0) */
export class UIStatic extends UIObject {
  override readonly cls: string = 'UIStatic'
  fadeInStart = -1 // +0x48
  fadeInTime = -1 // +0x4c
  fadeOutStart = -1 // +0x50
  fadeOutTime = -1 // +0x54
  t = 0 // +0x58
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) {
      if (k === 'fadeInStart') this.fadeInStart = c.num()
      else if (k === 'fadeInTime') this.fadeInTime = c.num()
      else if (k === 'fadeOutStart') this.fadeOutStart = c.num()
      else if (k === 'fadeOutTime') this.fadeOutTime = c.num()
    }
  }
  override update(dt: number) {
    this.t = Math.fround(this.t + dt)
    const s = this.sprite()!
    const f = fade(this.t, this.fadeInStart, this.fadeInTime, this.fadeOutStart, this.fadeOutTime, s.alpha0, true)
    if (f.set) s.alpha = f.a
    return true
  }
}

/** UIButton (ctor 0x4222e0, LoadData 0x480590, update 0x483990, message 0x4840c0) */
export class UIButton extends UIObject {
  override readonly cls: string = 'UIButton'
  override hitBox = true
  receiver: UIReceiver | null = null // +200
  clickEvent = '' // +0xcc
  rightClickEvent = '' // +0xd0
  hovered = false // +0xd4
  enabledSource = '' // +0xd8
  enabled = false // +0xdc
  wasEnabled = true // +0xdd
  defaultButton = false // +0xde
  hoverSound = 'ui_hover' // +0xe0
  clickSound = 'ui_click' // +0xfc
  toolTip = '' // +0x11c
  toolTip2 = '' // +0x138
  toolTip3 = '' // +0x154
  toolTip4 = '' // +0x170
  useSpecialTooltip = false // +0x18c
  spriteHilight = true // +0x118
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) {
      if (k === 'clickEvent') this.clickEvent = code4(c.str())
      else if (k === 'rightClickEvent') this.rightClickEvent = code4(c.str())
      else if (k === 'toolTip') this.toolTip = tr(c.str())
      else if (k === 'toolTip2') this.toolTip2 = tr(c.str())
      else if (k === 'toolTip3') this.toolTip3 = tr(c.str())
      else if (k === 'toolTip4') this.toolTip4 = tr(c.str())
      else if (k === 'useSpecialTooltip') this.useSpecialTooltip = int(c) !== 0
      else if (k === 'enabled') this.enabledSource = code4(c.str())
      else if (k === 'hover_sound') this.hoverSound = c.str()
      else if (k === 'click_sound') this.clickSound = c.str()
      else if (k === 'defaultButton') this.defaultButton = int(c) !== 0
    }
  }
  /** 0x483990 */
  buttonUpdate() {
    const coli = this.coli()
    this.wasEnabled = this.enabled
    this.enabled = true
    if (this.enabledSource) {
      const s = this.receiver?.value(this.enabledSource) ?? ''
      this.enabled = s !== '0' && s !== ''
    }
    if (this.enabled) {
      if (!coli || hover.claimed) this.hovered = false
      else {
        this.hovered = coli.hit()
        if (this.hovered && this.toolTip) hover.claimed = true
      }
      if (this.enabled && this.defaultButton && pressed(0x0d) && this.clickEvent) {
        this.post(this.receiver, this.clickEvent)
        play(this.clickSound)
      }
    }
    return true
  }
  override update(_dt: number) {
    return this.buttonUpdate()
  }
  /** 0x4840c0: a click in its box sends its event (the left button) or its right-click event */
  override message(code: string, param: unknown) {
    if (!this.receiver || !this.enabled) return
    const coli = this.coli()!
    if (!this.clickEvent) return
    if (code === 'LMBD' && param === 'PRES' && coli.hit()) {
      this.post(this.receiver, this.clickEvent)
      play(this.clickSound)
    }
    if (this.clickEvent && code === 'RMBD' && param === 'PRES' && coli.hit()) {
      this.post(this.receiver, this.rightClickEvent)
      play(this.clickSound)
    }
  }
}

/** UITextButton (ctor 0x4225d0, LoadData 0x4810b0, update 0x483e60) */
export class UITextButton extends UIButton {
  override readonly cls: string = 'UITextButton'
  textSource = '' // +0x194
  saved = 0 // +0x198: its colour while hilighted
  hilight = 0 // +0x19c
  hilightSet = false // +0x1a0
  updateRegion = true // +0x1a1
  hoverPlayed = false // +0x1a2
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) {
      if (k === 'regionFromText') this.regionFromText()
      else if (k === 'textSource') this.textSource = code4(c.str())
      else if (k === 'hilightColor') {
        const r = int(c),
          g = int(c),
          b = int(c)
        this.hilight = ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)
        this.hilightSet = true
      } else if (k === 'updateRegion') this.updateRegion = int(c) !== 0
    }
  }
  /** 0x47e920: its box is its text's */
  regionFromText() {
    const t = this.text()!
    const w = t.font.width(t.text, t.scale),
      h = Math.fround(t.scale * t.font.height)
    let left = 0
    if (t.align === TextAlign.Centre) left = -Math.floor(Math.fround(w * 0.5))
    else if (t.align === TextAlign.Right) left = -w
    const c = this.coli()!
    c.x0 = left
    c.y0 = 0
    c.x1 = Math.fround(left + w)
    c.y1 = h
  }
  override update(_dt: number) {
    const t = this.text()!
    if (!this.hilightSet) {
      this.hilight = t.color
      this.hilightSet = true
    }
    const c = this.coli()!
    let hovering = false
    if (this.enabled && c.hit()) {
      hovering = true
      if (t.color !== this.hilight) this.saved = t.color
      t.color = this.hilight
      if (!this.hoverPlayed) {
        play(this.hoverSound)
        this.hoverPlayed = true
      }
      cursor.play('hand', true, false)
    }
    if (!hovering) {
      this.hoverPlayed = false
      if (t.color === this.hilight) t.color = this.saved
    }
    if (this.textSource) {
      const s = this.receiver?.value(this.textSource) ?? ''
      if (s !== t.text) {
        t.text = s
        if (this.updateRegion) this.regionFromText()
      }
    }
    this.buttonUpdate()
    if (this.enabledSource) t.visible = this.enabled
    return true
  }
}

/** UIBitmapButton (LoadData 0x480cc0, update 0x483b70) */
export class UIBitmapButton extends UIButton {
  override readonly cls: string = 'UIBitmapButton'
  fadeInStart = -1 // +0x198
  fadeInTime = -1 // +0x19c
  fadeOutStart = -1 // +0x1a0
  fadeOutTime = -1 // +0x1a4
  t = 0 // +0x1a8
  highSprite = '' // +0x1ac
  idleSprite = '' // +0x1c8
  highlighted = false // +0x1e4
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) {
      if (k === 'regionFromSprite') {
        const name = c.str()
        const s = this.sprite()!
        const a = s.anim.set?.anims.get(name)
        const f = a?.frames[0]
        const co = this.coli()!
        if (f) {
          const r = frameRect(f)
          co.x0 = r.x0
          co.y0 = r.y0
          co.x1 = r.x1
          co.y1 = r.y1
        }
      } else if (k === 'fadeInStart') this.fadeInStart = c.num()
      else if (k === 'fadeInTime') this.fadeInTime = c.num()
      else if (k === 'fadeOutStart') this.fadeOutStart = c.num()
      else if (k === 'fadeOutTime') this.fadeOutTime = c.num()
      else if (k === 'idleSprite') this.idleSprite = c.str()
      else if (k === 'highSprite') this.highSprite = c.str()
    }
  }
  override update(dt: number) {
    this.t = Math.fround(this.t + dt)
    const c = this.coli()!
    const s = this.sprite()!
    const s1 = this.sprite('   1')
    if (s.visible) {
      if (!c.hit()) {
        this.highlighted = false
        if (this.spriteHilight) s.anim.play(this.idleSprite, true, true)
      } else {
        if (this.spriteHilight) s.anim.play(this.highSprite, true, true)
        if (!this.highlighted) play(this.hoverSound)
        this.highlighted = true
        cursor.play('hand', true, false)
      }
    }
    if (!this.enabled) {
      if (this.enabledSource) {
        s.visible = false
        if (s1) s1.visible = false
      }
    } else if (this.enabledSource) {
      s.visible = true
      if (s1) s1.visible = true
    }
    const f = fade(this.t, this.fadeInStart, this.fadeInTime, this.fadeOutStart, this.fadeOutTime, 1, false)
    if (f.set) s.alpha = f.a
    return this.buttonUpdate()
  }
}

/** UILabel (ctor 0x422050, LoadData 0x4813c0, update 0x47f750) */
export class UILabel extends UIObject {
  override readonly cls: string = 'UILabel'
  receiver: UIReceiver | null = null // +0x48
  textSource = '' // +0x4c
  fadeInStart = -1 // +0x50
  fadeInTime = -1 // +0x54
  fadeOutStart = -1 // +0x58
  fadeOutTime = -1 // +0x5c
  t = 0 // +0x60
  override loadData(l: SList | null) {
    super.loadData(l)
    for (const [k, c] of data(l)) {
      if (k === 'textSource') this.textSource = code4(c.str())
      else if (k === 'fadeInStart') this.fadeInStart = c.num()
      else if (k === 'fadeInTime') this.fadeInTime = c.num()
      else if (k === 'fadeOutStart') this.fadeOutStart = c.num()
      else if (k === 'fadeOutTime') this.fadeOutTime = c.num()
    }
    this.t = 0
  }
  override update(dt: number) {
    this.t = Math.fround(this.t + dt)
    const tx = this.text()!
    if (this.textSource) tx.text = this.receiver?.value(this.textSource) ?? ''
    let a = 1
    const t = this.t
    if (this.fadeInStart >= 0) {
      if (this.fadeInStart <= t && t <= this.fadeInStart + this.fadeInTime) a = (t - this.fadeInStart) / this.fadeInTime
      else if (t <= this.fadeInStart) a = 0
    }
    if (this.fadeOutStart >= 0) {
      if (this.fadeOutStart <= t && t <= this.fadeOutStart + this.fadeOutTime) a = 1 - (t - this.fadeOutStart) / this.fadeOutTime
      else if (this.fadeOutStart <= t) a = 0
    }
    if (this.fadeInStart >= 0 || this.fadeOutStart >= 0) tx.alpha = Math.fround(a)
    return true
  }
}

/** UIMenuFX (ctor 0x423260, LoadData 0x482c00, update 0x47f1d0): the menu's change. Made first in a menu file, it
    removes the objects there are that do not animate and keeps those that do, to slide them out; then it brings each
    new animating object in, one every timeGap seconds: from initShift below its place, initialScale times its size and
    unseen, each update closer by zoomSpeed times the time. The old ones move right by (650 - their y) times slideOutSpeed
    times the time. After 15 seconds the old are removed and the new are at their size, wholly seen, and it is done. */
export class UIMenuFX extends UIObject {
  override readonly cls: string = 'UIMenuFX'
  t = 0 // +0x48
  duration = 15 // +0x4c
  first = true // +0x50
  scanned = false // +0x51
  zoomSpeed = 4 // +0x54
  slideOutSpeed = 4 // +0x58
  initShift = -30 // +0x5c
  initialScale = 5 // +0x60
  timeGap = 0.2 // +0x64
  shown = -1 // +0x68
  old = new Set<GameObject>() // +0x6c
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'zoomSpeed') this.zoomSpeed = c.num()
      else if (k === 'slideOutSpeed') this.slideOutSpeed = c.num()
      else if (k === 'initShift') this.initShift = c.num()
      else if (k === 'timeGap') this.timeGap = c.num()
      else if (k === 'initialScale') this.initialScale = c.num()
    }
    if (!this.scanned) {
      for (const o of this.man.objects) {
        if (o === this) continue
        if (!(o as UIObject).animate) o.dead = true
        else this.old.add(o)
      }
      this.scanned = true
      this.shown = -1
      play('menu_item_sound')
    }
  }
  override update(dt: number) {
    this.t = Math.fround(this.t + dt)
    if (0 <= this.t && this.t < this.duration) {
      const n = Math.trunc(Math.floor(Math.fround(this.t / this.timeGap)))
      let k = 0,
        any = false
      for (const o of this.man.objects) {
        const p = o.chunk<PositionChunk>('POSI'),
          tx = o.chunk<TextRenderChunk>('TEXT')
        if (!tx || !(o as UIObject).animate || this.old.has(o) || !p) continue
        if (this.first) {
          any = true
          p.y = Math.fround(p.y0 + this.initShift)
          tx.scale = this.initialScale
          tx.alpha = 0
        }
        if ((o as UIObject).animate) {
          if (k <= n) {
            p.y = Math.fround((p.y0 - p.y) * this.zoomSpeed * dt + p.y)
            tx.scale = Math.fround((tx.scale0 - tx.scale) * this.zoomSpeed * dt + tx.scale)
            tx.alpha = Math.fround((1 - tx.alpha) * this.zoomSpeed * dt + tx.alpha)
          }
          k++
        }
      }
      if (any) this.first = false
      this.shown = n
    }
    if (0 <= this.t && this.t < this.duration) {
      for (const o of this.old) {
        const p = o.chunk<PositionChunk>('POSI'),
          tx = o.chunk<TextRenderChunk>('TEXT')
        if (p && tx) p.x = Math.fround((650 - p.y) * this.slideOutSpeed * dt + p.x)
      }
      return true
    }
    for (const o of this.old) o.dead = true
    for (const o of this.man.objects) {
      const tx = o.chunk<TextRenderChunk>('TEXT')
      if (tx && (o as UIObject).animate && !this.old.has(o)) {
        tx.scale = tx.scale0
        tx.alpha = 1
      }
    }
    return false
  }
}

/** UIMusic (LoadData 0x481fa0, update 0x47ed20): its file as the music */
export class UIMusic extends UIObject {
  override readonly cls: string = 'UIMusic'
  file = '' // +0x48
  override loadData(l: SList | null) {
    for (const [k, c] of data(l))
      if (k === 'file') {
        this.file = c.str()
        music(this.file)
      }
  }
  override update() {
    music(this.file)
    return true
  }
}

/** UISlider (LoadData 0x4818f0, update 0x487300, message 0x47d220): a value 0..1 from its source, shown by its
    three sprites: "   1" the bar right of the value (cut from 0.125 + 0.75 v), "   2" the knob (shifted (width) v - 192
    from the centre) and "   3" the filled bar left of it (cut to 0.125 + 0.75 v). While the left button is down in
    its box, the value is where the mouse is across the box, set at its receiver; let go there, with playSound it plays
    "slider_event". On the page the box is a range input (View.tsx), which sets the value (set). */
export class UISlider extends UIObject {
  override readonly cls: string = 'UISlider'
  override hitBox = true
  receiver: UIReceiver | null = null // +0x4c
  v = 0 // +0x48
  source = '' // +0x50
  playSound = false // +0x54
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'regionFromSprite') {
        const a = this.sprite()?.anim.set?.anims.get(c.str())
        const f = a?.frames[0]
        const co = this.coli()!
        if (f) {
          const r = frameRect(f)
          co.x0 = r.x0
          co.y0 = r.y0
          co.x1 = r.x1
          co.y1 = r.y1
        }
      } else if (k === 'dataSource') this.source = code4(c.str())
      else if (k === 'playSound') this.playSound = int(c) !== 0
    }
  }
  override update() {
    if (this.source) {
      this.v = Math.fround(parseFloat(this.receiver?.value(this.source) ?? '') || 0)
      const co = this.coli()!
      const p = co.pos
      this.sprite('   1')!.cropStart = Math.fround(this.v * 0.75 + 0.125)
      const left = Math.fround(co.x0 + p.x)
      this.sprite('   2')!.shiftX = Math.fround((Math.fround(co.x1 + p.x) - left) * this.v - 192)
      this.sprite('   3')!.cropScale = Math.fround(this.v * 0.75 + 0.125)
    }
    return true
  }
  /** its value from the page's range input over its box (View.tsx): the game takes (mouse x - left) / width on each
      LMBD while the mouse is over the box (0x47d220), the input the pixel across the box the pointer drags it to */
  set(v: number) {
    this.v = v
    this.receiver?.setValue?.(this.source, this.v)
  }
  override message(code: string) {
    const co = this.coli()!
    if (code === 'LMBU') {
      if (co.hit() && this.playSound) play('slider_event')
    }
  }
}

/** UISound (LoadData 0x482110, update 0x47d3e0): its own sound, played once its start time has passed */
export class UISound extends UIObject {
  override readonly cls: string = 'UISound'
  sound = ownEvent() // +0x48
  startTime = 0 // +0x60
  t = 0 // +0x64
  pending: Promise<unknown>[] = []
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'file') this.pending.push(addSample(this.sound, c.str(), 1))
      else if (k === 'startTime') this.startTime = c.num()
    }
    this.t = 0
  }
  override update(dt: number) {
    if (!(this.startTime < this.t)) {
      this.t = Math.fround(this.t + dt)
      if (this.startTime < this.t) playEvent(this.sound)
    }
    return true
  }
  /** 0x47d360: its sound stopped when it goes */
  override destroyed() {
    stopEvent(this.sound)
  }
}

/** UITimeTrigger (LoadData 0x482360, update 0x4844c0): its event, once its time has passed */
export class UITimeTrigger extends UIObject {
  override readonly cls: string = 'UITimeTrigger'
  receiver: UIReceiver | null = null // +0x54
  t = 0 // +0x48
  time = 0 // +0x4c
  event = '' // +0x50
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'time') this.time = c.num()
      else if (k === 'event') this.event = code4(c.str())
    }
  }
  override update(dt: number) {
    if (!(this.time < this.t)) {
      this.t = Math.fround(this.t + dt)
      if (this.time < this.t) {
        this.post(this.receiver, this.event)
        return false
      }
    }
    return true
  }
}

/** the text being typed (DAT_005266bc: the last UIInput's) and the most it may get (DAT_005266b0) */
export const input = { text: '', max: 12, current: null as UIInput | null }

/** UIInput (update 0x47f910): what is typed. Each update, while it is shorter than the most allowed: the letters
    pressed (capitals with Shift), the digits (without Shift), "@" and "_" (Shift with 2 and -), space, "-", "," and
    "."; Backspace takes the last off. Its text shows with a "_" half of each second, kept centred on the text. */
export class UIInput extends UIObject {
  override readonly cls: string = 'UIInput'
  value = '' // +0x48
  t = 0 // +0x64
  override loadData() {}
  /** 0x47ee90: it is no longer the text being typed when it goes */
  override destroyed() {
    if (input.current === this) input.current = null
  }
  override update(dt: number) {
    let typed = false
    this.t = Math.fround(this.t + dt)
    if (this.value.length < input.max) {
      const shift = down(0x10)
      for (let k = 0x41; k <= 0x5a; k++)
        if (pressed(k)) {
          this.value += shift ? String.fromCharCode(k) : String.fromCharCode(k).toLowerCase()
          typed = true
        }
      if (!down(0x10))
        for (let k = 0x30; k <= 0x39; k++)
          if (pressed(k)) {
            this.value += String.fromCharCode(k)
            typed = true
          }
      if (down(0x10)) {
        if (pressed(0x32)) {
          this.value += '@'
          typed = true
        }
        if (pressed(0xbd)) {
          this.value += '_'
          typed = true
        }
      }
      if (pressed(0x20)) {
        this.value += ' '
        typed = true
      }
      if (!down(0x10) && pressed(0xbd)) {
        this.value += '-'
        typed = true
      }
      if (pressed(0xbc)) {
        this.value += ','
        typed = true
      }
      if (pressed(0xbe)) {
        this.value += '.'
        typed = true
      }
    }
    if (pressed(8) && this.value.length) {
      this.value = this.value.slice(0, -1)
      play('type_sound')
    } else if (typed) play('type_sound')
    const tx = this.text()!
    let shown = this.value,
      extra = 0
    if (this.t % 1 < 0.5) {
      shown += '_'
      extra = -(tx.font.width(shown, tx.scale) - tx.font.width(this.value, tx.scale))
    }
    tx.extra = extra
    tx.text = shown
    input.current = this
    input.text = this.value
    return true
  }
}

/** UICloudsFX (LoadData 0x4862a0, update 0x47fca0): its objects (by their names) move right by moveSpeed a second;
    past 800 one starts again its sprite's right edge (its first frame's width less its pivot) left of 0 */
export class UICloudsFX extends UIObject {
  override readonly cls: string = 'UICloudsFX'
  t = 0 // +0x48
  moveSpeed = 0 // +0x4c
  objs: GameObject[] = [] // +0x50
  override loadData(l: SList | null) {
    for (const [k, c] of data(l)) {
      if (k === 'object') {
        const o = this.man.byId(code4(c.str()))
        if (o) this.objs.push(o)
      } else if (k === 'moveSpeed') this.moveSpeed = c.num()
    }
  }
  override update(dt: number) {
    for (const o of this.objs) {
      const p = o.chunk<PositionChunk>('POSI')!
      const s = o.chunk<SpriteRenderChunk>('SPRT')!
      const f = s.anim.anim()?.frames[0]
      const right = f ? frameRect(f).x1 : 0
      p.x = Math.fround(this.moveSpeed * dt + p.x)
      if (800 < p.x) p.x = -right
      else if (p.x < -right) p.x = 800
    }
    this.t = Math.fround(this.t + dt)
    return true
  }
}

const f = Math.fround
/* the backgrounds' other effects: their named objects' sprites (alpha +0x28, scale +0x38, colour +0x100) over time
   (+0x48) */
abstract class UIBackFX extends UIObject {
  t = 0 // +0x48
  override loadData() {}
  sprite(name: string) {
    return this.man.byId(name)?.chunk<SpriteRenderChunk>('SPRT')
  }
  override update(dt: number) {
    this.t = f(dt + this.t)
    this.fx()
    return true
  }
  abstract fx(): void
}
const sinf = (x: number) => f(Math.sin(f(x)))
/** UIShadowsFX (update 0x4855e0): SHD1 and SHD2 at sin t, SHD3 and SHD4 at sin (t + 3.14), as alphas (none below
    0) times 0.05 */
export class UIShadowsFX extends UIBackFX {
  fx() {
    const a = (v: number) => f((0 <= v ? v : 0) * 0.05000000074505806)
    const s1 = this.sprite('SHD1'),
      s3 = this.sprite('SHD3'),
      s2 = this.sprite('SHD2'),
      s4 = this.sprite('SHD4')
    if (s1) s1.alpha = a(sinf(this.t))
    if (s3) s3.alpha = a(sinf(this.t + 3.140000104904175))
    if (s2) s2.alpha = a(sinf(this.t))
    if (s4) s4.alpha = a(sinf(this.t + 3.140000104904175))
  }
}
/** UIEyesFX (update 0x485530): LEYE and REYE at |sin t| */
export class UIEyesFX extends UIBackFX {
  fx() {
    const l = this.sprite('LEYE'),
      r = this.sprite('REYE')
    if (l) l.alpha = Math.abs(sinf(this.t))
    if (r) r.alpha = Math.abs(sinf(this.t))
  }
}
/** UILightsFX (update 0x485c30): LIG1..LIG5's colours through three phases of a second (t mod 3) */
export class UILightsFX extends UIBackFX {
  /** the colours' parts (the game's locals keep what they last were between phases) */
  c = new Array<number>(15).fill(0)
  fx() {
    const r0 = f(this.t % 3)
    const h = 0.5
    // [R1 R2 R3 R4 R5, G1 .. G5, B1 .. B5]
    const c = this.c
    if (0 < r0 && r0 < 1) {
      const r = r0
      const a = r,
        b = f(1 - r * h),
        d = f(1 - r),
        e = f(h - h * r)
      c.splice(0, 15, a, a, b, d, a, b, a, e, 0, a, 0, d, a, a, d)
    }
    if (1 < r0 && r0 < 2) {
      const r = f(r0 - 1)
      const b = f(h * r + h),
        g = f(1 - r),
        d = f(h * r)
      c.splice(0, 15, 1, g, b, d, g, b, 1, 0, 0, 1, 0, 0, g, 1, 0)
    }
    if (2 < r0 && r0 < 3) {
      const r = f(r0 - 2)
      const a = f(1 - r),
        e = f(h * r),
        d = f(h * r + h)
      c.splice(0, 15, a, 0, 1, d, 0, 1, a, e, 0, a, 0, r, 0, a, r)
    }
    const byte = (v: number) => roundEven(v * 255) & 0xff
    for (let i = 0; i < 5; i++) {
      const s = this.sprite('LIG' + (i + 1))
      if (s) s.color = (byte(c[i]) << 16) | (byte(c[5 + i]) << 8) | byte(c[10 + i])
    }
  }
}
/** UIFogFX (update 0x486560): FOG1 at 0.5 + 0.3 sin 0.8t, FOG2 at 0.5 + 0.3 sin (0.9t + 0.4); SMOK puffs every 10
    seconds: for 3 of them (k of 1) at 4k(1 - k), growing from 1 to 1.5 times */
export class UIFogFX extends UIBackFX {
  fx() {
    const f1 = this.sprite('FOG1'),
      f2 = this.sprite('FOG2'),
      sm = this.sprite('SMOK')
    if (f1) f1.alpha = f(sinf(this.t * 0.800000011920929) * 0.30000001192092896 + 0.5)
    if (f2) f2.alpha = f(sinf(this.t * 0.8999999761581421 + 0.4000000059604645) * 0.30000001192092896 + 0.5)
    const r = f(this.t % 10)
    const k = f(r / 3)
    if (sm) {
      sm.alpha = r < 3 ? f(k * 4 * (1 - k)) : 0
      sm.scale = f(k * 0.5 + 1)
    }
  }
}
/** UITablesFX (update 0x4857c0): TAB1..TAB3 and CEL1..CEL3 on (alpha 1) while sin of t times 5, 10, 2, 3, 1, 2 is
    above 0 */
export class UITablesFX extends UIBackFX {
  fx() {
    const on = (name: string, k: number) => {
      const s = this.sprite(name)
      if (s) s.alpha = 0 < sinf(this.t * k) ? 1 : 0
    }
    on('TAB1', 5)
    on('TAB2', 10)
    on('TAB3', 2)
    on('CEL1', 3)
    on('CEL2', 1)
    on('CEL3', 2)
  }
}
/** UICardsFX (update 0x485a60): CAR1..CAR4 shown in turn over 4 seconds (t mod 4): CAR1 below 2, CAR2 from 1 to 3,
    CAR3 from 2 (to 4), CAR4 but between 1 and 3 */
export class UICardsFX extends UIBackFX {
  fx() {
    const r = f(this.t % 4)
    const set = (name: string, v: number) => {
      const s = this.sprite(name)
      if (s) s.alpha = v
    }
    set('CAR1', 2 <= r ? 0 : 1)
    set('CAR2', r < 1 || 3 < r ? 0 : 1)
    set('CAR3', r < 2 || 4 < r ? 0 : 1)
    set('CAR4', 1 < r && r < 3 ? 0 : 1)
  }
}

/** the classes the menus make (their OCreators) */
export const UI_CLASSES: Record<string, new () => GameObject> = {
  UIStatic,
  UIButton,
  UITextButton,
  UIBitmapButton,
  UILabel,
  UIMenuFX,
  UIMusic,
  UITimeTrigger,
  UISound,
  UISlider,
  UIInput,
  UICloudsFX,
  UIShadowsFX,
  UIEyesFX,
  UILightsFX,
  UIFogFX,
  UITablesFX,
  UICardsFX,
}
