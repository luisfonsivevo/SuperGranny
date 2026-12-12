/* Map objects for tutorial 1, ported from prog.exe. Drawing happens inside update, as in the original. */
import { single, ftol, rand } from './float.ts'
import type { Rect } from './geom.ts'
import { AnimSet } from './anim.ts'
import { MapObject, type GameMap, type GameObject } from './world.ts'
import { Cat, Grandma } from './actors.ts'
import { StringEffect, vector } from './fx.ts'
import { TextLayer } from './text.ts'
import { playTable } from '../audio.ts'
import { CharState, ExitState, FlowerState, GrannySub, SuperFlowerState, TileType } from './codes.ts'

/** The objects draw their animation at (col*32+16, (row+1)*32). */
export abstract class AnimObject extends MapObject {
  anim!: AnimSet
  build(name: string) {
    const s = this.game.data.sets[name]
    this.anim = new AnimSet(
      s.anims,
      s.art.map(k => this.game.img(k)),
      false,
      s.sound,
    )
  }
  drawAnim(g: CanvasRenderingContext2D) {
    this.anim.draw(g, this.col * 32 + 16, (this.row + 1) * 32)
  }
}

/** BonusFlower (type 18) 0x450a40.. */
export class BonusFlower extends AnimObject {
  st = FlowerState.Seed // +0x68
  first = true // +0x59 (first bloom gives points)
  visible = true // +0x58
  picked = false // +0x60
  color = 0 // +0x6c
  timer = 0 // +0x70
  constructor() {
    super()
    this.reportsTouches = true
    this.lateUpdate = true
    this.type = TileType.BonusFlower
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? '')
    this.anim.play('seed')
    this.st = FlowerState.Seed
    this.first = true
    this.visible = true
    this.picked = false
  }
  /** 0x4509d0 */
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    if (this.st === FlowerState.Seed || this.st === FlowerState.TrampledSeed) {
      this.anim.play('seed')
      this.st = FlowerState.Seed
      this.first = true
      this.visible = true
      this.picked = false
    }
    if (!map.flowers.includes(this)) map.flowers.push(this)
  }
  /** 0x450b60 (a picked flower after a retry): its colour shown again without its sound, picked */
  regrow() {
    this.anim.play(['blue', 'pink', 'yellow'][this.color] ?? 'blue', false)
    this.st = FlowerState.Flower
  }
  /** 0x450f40 */
  getRect(): Rect {
    const r = super.getRect()
    return { x: single(r.x + 8.0), y: single(r.y + 16.0), w: single(r.w - 16.0), h: single(r.h * 0.5) }
  }
  /** slot 29 0x456430 */
  touchedByGranny(_g: GameObject) {
    if (this.st !== FlowerState.Seed) return
    const m = this.map!
    const total = m.flowers.length
    this.st = FlowerState.Growing
    m.picked++
    if (m.picked === total) this.game.activateSuperFlowers()
    this.picked = true
    // a StringEffect "<picked*100/total>%" centred on the tile's bottom edge for 100 ticks (font /skin/text/font)
    const label = total ? (((m.picked * 100) / total) | 0) + '%' : ''
    const t = this.game.text
    this.game.addParticle(
      new StringEffect(
        t,
        label,
        single(single(32.0 * this.col + 16.0) - Math.trunc(t.width(label) / 2)),
        single(this.row * 32.0 + 32.0),
        100,
      ),
    )
    this.anim.play('grow')
    this.game.showTipOnce('/tips/tips/flower')
  }
  /** 0x450ea0 trampled by a dig next to it */
  trample(t: number) {
    if (t === -1) this.visible = false
    this.timer = t
    if (!this.picked) {
      this.st = FlowerState.TrampledSeed
      return
    }
    this.anim.play(['blue_die', 'pink_die', 'yellow_die'][this.color] ?? 'blue_die')
    this.st = FlowerState.Trampled
  }
  /** 0x450bd0 */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    switch (this.st) {
      case FlowerState.Seed:
        this.anim.advance(dt, true)
        break
      case FlowerState.Growing:
        if (!this.anim.advance(dt, false)) {
          this.color = rand() % 3
          this.anim.play(['blue', 'pink', 'yellow'][this.color], this.first) // 0x450cd1: its sound only on the first bloom
          this.st = FlowerState.Flower
          if (this.first) {
            this.first = false
            // a "heart" rising from the bottom of the tile (acceleration -0.04 px/tick^2), then the flower counts
            this.game.animEffect('heart', vector(32.0 * this.col + 16.0, this.row * 32.0 + 32.0), vector(), vector(0, -0.04, 0))
            this.game.hud.addFlower(1)
          }
        }
        break
      case FlowerState.Flower:
        this.anim.advance(dt, true)
        break
      case FlowerState.Trampled:
        this.timer = single(this.timer - dt)
        if (this.timer < 0) {
          this.st = FlowerState.Growing
          this.anim.play('grow')
        } else if (!this.anim.advance(dt, false)) return this.visible
        break
      case FlowerState.TrampledSeed:
        this.timer = single(this.timer - dt)
        if (this.timer < 0) this.st = FlowerState.Seed
        return true
    }
    this.drawAnim(g)
    return this.visible
  }
}

/** SuperBonusFlower (type 21) */
export class SuperFlower extends AnimObject {
  active = false // +0x58
  st = SuperFlowerState.Seed // +0x64
  t = 0 // +0x5c
  heartT = 0 // +0x6c
  bursts = 0 // +0x68
  constructor() {
    super()
    this.reportsTouches = true
    this.type = TileType.SuperBonusFlower
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? '')
    this.anim.play('seed')
    this.st = SuperFlowerState.Seed
    this.anim.advance(single((rand() / 32767) * this.anim.length()), true)
    this.active = false
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.anim.play('seed')
    this.active = false
    this.st = SuperFlowerState.Seed
  }
  /** 0x451e30 */
  activate() {
    if (this.active) return
    this.game.trigger('/tips/tutorial/1_6')
    this.game.sfxFrom(this.anim.sound, 'alert') // 0x451e30: FUN_004038b0("alert"), a sound only
    this.t = 0
    this.active = true
  }
  /** slot 29 0x451fe0 */
  touchedByGranny(_g: GameObject) {
    if (this.active && this.st === SuperFlowerState.Seed) {
      this.st = SuperFlowerState.Growing
      this.anim.play('grow')
    }
  }
  /** 0x452020 */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    if (this.st === SuperFlowerState.Seed) {
      this.t = single(this.t - dt)
      if (this.active && this.t < 0) {
        // every 30 ticks while it can be picked: a "bonus_point" sparkle drifting down from (x+16, y+24)
        this.t = single(30)
        this.game.animEffect('bonus_point', vector(32.0 * this.col + 16.0, this.row * 32.0 + 24.0), vector(), vector(0, 0.02, 0))
      }
      this.anim.advance(dt, true)
    } else if (this.st === SuperFlowerState.Growing) {
      if (!this.anim.advance(dt, false)) {
        this.anim.play('idle')
        this.st = SuperFlowerState.Flower
        this.game.hud.addScore(1000)
        this.heartT = 0
        this.bursts = 0
      }
      this.drawAnim(g)
      return true
    } else if (this.st === SuperFlowerState.Flower) {
      // three bursts of five hearts; the counter drops by 1 per frame (not per tick), and the last heart's 30 + rand*30 wins
      this.heartT = single(this.heartT - 1.0)
      if (this.heartT < 0 && this.bursts < 3) {
        this.heartT = single(20)
        this.bursts++
        for (let i = 0; i < 5; i++) {
          const ry = rand(),
            rx = rand()
          let dx = single(rx / 32767 - 0.5),
            dy = single(ry / 32767 - 1.0),
            dz = 0
          const len = single(Math.sqrt(dx * dx + dy * dy + dz * dz))
          if (len !== 0) {
            dx = single(dx / len)
            dy = single(dy / len)
            dz = single(dz / len)
          }
          const sp = single(single((rand() / 32767) * 4.0) + 2.0)
          dx = single(sp * dx)
          dy = single(dy * sp)
          dz = single(sp * dz)
          const px = single(single(this.col * 32.0 + 8.0) + single(single(single(rand() / 32767) * 32.0) * 0.5))
          this.game.animEffect('heart', vector(px, this.row * 32.0 + 16.0), vector(dx, dy, dz), vector(0, 0.3, 0))
          this.game.sfxFrom(this.anim.sound, 'hearts') // FUN_004038b0("hearts") per heart (its rand() pick comes here)
          this.heartT = single(30.0 + single((rand() / 32767) * 30.0))
        }
      }
      this.anim.advance(dt, true)
    } else {
      this.drawAnim(g)
      return true
    }
    this.drawAnim(g)
    return true
  }
}

/** CatDoor (type 16) */
export class CatDoor extends AnimObject {
  timer = 0 // +0x5c
  n = 0 // +0x60
  constructor() {
    super()
    this.reportsTouches = true
    this.type = TileType.CatDoor
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? '')
    this.anim.play('idle')
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.timer = 0
    this.n = 0
  }
  /** 0x450670 */
  getRect(): Rect {
    const r = super.getRect()
    return { x: single(r.x + 2.0), y: single(r.y + 3.0), w: single(r.w - 4.0), h: single(r.h - 6.0) }
  }
  /** slot 27 0x450620 */
  touchedByCat(cat: GameObject) {
    const cx = single(this.x + 16.0)
    if (Math.abs(cx - cat.x) < 2) (cat as Cat).enterDoor(this)
    else (cat as Cat).doorX = cx
  }
  /** slot 54 0x450300 */
  scoreCat() {
    this.n++
    this.timer = single(60)
    // 0x4038b0 on its set: the sound named (n + 1) * 100, 700 at most (the first cat plays "200")
    if (this.anim.sound) playTable(this.anim.sound, String(Math.min((this.n + 1) * 100, 700)), rand)
    this.game.hud.addScore(this.n * 100)
    this.map!.rescuedCount++
  }
  /** 0x450470: the stacked "100 200 ..." popups while the timer runs */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    this.anim.advance(dt, true)
    this.drawAnim(g)
    this.timer = single(this.timer - dt)
    if (0 < this.timer) {
      // "10", "20", ... stacked upward, alpha = min(trunc(timer*255/60), 255) (0x450575)
      let a = Math.trunc((this.timer * 255.0) / 60.0)
      if (255 < a) a = 255
      const fh = TextLayer.H,
        t = this.game.text
      let y = this.row * 32 - (fh - 10) * this.n
      for (let i = 0, v = 10; i < this.n; i++, v += 10) {
        const s = String(v)
        t.draw(s, this.col * 32 + 16 - Math.trunc(t.width(s) / 2), y, a / 255)
        y += fh - 10
      }
    } else this.n = 0
    return true
  }
}

/** Exit flower (type 15) */
export class ExitFlower extends AnimObject {
  st = ExitState.Seed
  arrowT = 0 // +0x5c
  constructor() {
    super()
    this.type = TileType.Exit
    this.lateUpdate = true
  }
  init() {
    this.build(this.game.data.types[this.tile]?.set ?? '')
    this.anim.play('seed')
    this.st = ExitState.Seed
  }
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    this.anim.play('seed')
    this.st = ExitState.Seed
    this.reportsTouches = false
  }
  /** 0x4502a0 */
  getRect(): Rect {
    const r = super.getRect()
    return { x: single(r.x + 4.0), y: r.y, w: single(r.w - 8.0), h: r.h }
  }
  /** slot 54 0x4449d0: open at once ("idle", touchable) */
  open() {
    this.st = ExitState.Open
    this.anim.play('idle')
    this.reportsTouches = true
  }
  /** slot 29 0x4501b0 */
  touchedByGranny(gr: GameObject) {
    const g = gr as Grandma
    if (this.st === ExitState.Open && g.sub !== GrannySub.Inside) {
      g.state = CharState.Action
      g.sub = GrannySub.Inside
      this.st = ExitState.Entered
      this.anim.play('exit')
    }
  }
  /** 0x450210: the exit's <arrow> (tiles.txt) at ((col+1)*32, row*32-32), shown while ftol(timer / 10) is odd; the timer is held
      at 90 while the flower grows and then runs down, so it blinks every tick for 90 ticks and stops */
  arrow(g: CanvasRenderingContext2D, dt: number) {
    this.arrowT = single(this.arrowT - dt)
    if (!(0 < this.arrowT)) return
    if ((ftol(this.arrowT / 10.0) & 1) === 0) return // fdiv qword [0x4c5df0] = 10.0: on/off every 10 ticks
    g.drawImage(this.game.img('tile15_arrow').el, (this.col + 1) * 32, this.row * 32 - 32)
  }
  /** 0x4552f0 */
  update(g: CanvasRenderingContext2D, dt: number): boolean {
    super.update(g, dt)
    switch (this.st) {
      case ExitState.Seed:
        this.anim.advance(dt, true)
        if (this.game.rescued) {
          this.anim.play('grow')
          this.st = ExitState.Grow
        }
        break
      case ExitState.Grow:
        this.arrowT = single(90)
        this.arrow(g, dt)
        if (!this.anim.advance(dt, false)) {
          this.anim.play('idle')
          this.reportsTouches = true
          this.st = ExitState.Open
        }
        break
      case ExitState.Open:
        this.arrow(g, dt)
        this.anim.advance(dt, true)
        break
      case ExitState.Entered:
        if (!this.anim.advance(dt, false)) {
          this.game.levelComplete()
          this.anim.play('idle')
          this.st = ExitState.Open
        }
        break
    }
    this.drawAnim(g)
    return true
  }
}

export class GrannySpawn extends MapObject {
  constructor() {
    super()
    this.type = TileType.GrannySpawn
  }
  /** 0x44f400 */
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    const gr = new Grandma()
    gr.game = this.game
    gr.init(this, map)
    this.game.addObject(gr)
    this.game.granny = gr
  }
}

export class CatSpawn extends MapObject {
  cat: Cat | null = null
  pending = true // +0x5c: its cat is still to be rescued (cleared when the cat is home)
  constructor() {
    super()
    this.type = TileType.CatSpawn
  }
  /** 0x44f4d0: registered with the map; a cat only while it has not been rescued */
  place(map: GameMap, c: number, r: number) {
    super.place(map, c, r)
    if (!map.catSpawns.includes(this)) map.catSpawns.push(this)
    if (!this.pending) {
      this.cat = null
      return
    }
    // one of its tile's <cats>, each its <animator> (tiles.txt <9>), at random
    const extra = this.game.data.types[this.tile]?.extra ?? {}
    const sets = Object.keys(extra)
      .filter(k => /^cats\/[^/]+\/animator$/.test(k))
      .map(k => extra[k])
    const which = rand() % sets.length
    const cat = new Cat(this)
    cat.game = this.game
    cat.init(sets[which], map)
    this.cat = cat
    this.game.addObject(cat)
  }
}
