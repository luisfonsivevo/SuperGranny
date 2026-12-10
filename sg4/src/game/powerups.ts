/* The powerups: a Powerup in the level (collided-by 0x46bb10: a granny's v21, 0x42cb10, picks it up) makes its effect
   on her (its vtable +0x98; its kind +0x9c) and hides itself till the effect ends (0x46bb40). An effect (GrandmaPowerup
   and its kinds, 0x10..0x1c bytes) lasts 30 seconds, its countdown over her head (0x46d8d0: her TEXT the seconds
   left, rounded up, 40 above her, or 20 below near the top), and sets her sprite's variant (its animations' prefix);
   ending (its destructor) puts the variant back and shows the powerup again. Its vtable: +4 update, +0xc protects her
   (from enemies' kicks), +0x10 a cat met (the kitty carrier's), +0x14 its kind. Her ACTV (+0xa0) is the effect's to
   use first: the purse swings, the bag throws, the jackhammer digs, the bomb is placed. */
import { GameObject } from '../engine/objects.ts'
import type { Chunk } from '../engine/objects.ts'
import { CollisionsSystem, SpriteRenderChunk, TextRenderChunk, PositionChunk, MessageSystem, inRect } from '../engine/systems.ts'
import type { Vec, Receiver } from '../engine/systems.ts'
import { loadedSet } from '../engine/anim.ts'
import { play as playSound, isPlaying, rand } from '../engine/sound.ts'
import { GameObj } from './objects.ts'
import type { NewtonChunk } from './physics.ts'
import type { LevelSystem } from './levelsystem.ts'
import { Facing } from './codes.ts'

const f = Math.fround

/** what an effect needs of its granny (character.ts's Grandma) */
export type Granny = GameObj & {
  powerupKind: string
  powerup: Effect | null
  act: boolean
  busy: boolean
  dying: boolean
  airControl: boolean
  moveSpeed: number
  dropping: boolean
  landed: boolean
  ladder: GameObj | null
  top: GameObj | null
  play(name: string, a: boolean, once: boolean): boolean
  sprite(): SpriteRenderChunk
}

/** an object made in the level by its template (0x467bb0 CreateObject, 0x4629e0 its dependencies, vtable +8 added) */
export function spawn<T extends GameObject>(man: GameObject['man'], name: string): T {
  const o = man.create(name)
  man.resolve(o)
  man.add(o)
  void man.ready(o)
  return o as T
}

/** an FxAnim showing `anim` of the animation file `file` (already read) at (x, y) */
function fxAnim(man: GameObject['man'], x: number, y: number, file: string, anim: string) {
  const fx = spawn<GameObj>(man, 'FxAnim')
  const p = fx.pos()!
  p.x = x
  p.y = y
  const s = fx.chunk<SpriteRenderChunk>('SPRT')!
  const set = loadedSet(file)
  if (set) s.anim.setFile(set)
  s.anim.play(anim, false, false)
  return fx
}

/** GrandmaPowerup (0x46bba0) */
export abstract class Effect {
  powerup: Powerup // +4
  granny: Granny // +8
  timer = 30 // +0xc
  constructor(g: Granny, p: Powerup) {
    this.granny = g
    this.powerup = p
  }
  abstract kind(): string
  /** 0x46d8d0 */
  update(dt: number): boolean {
    this.timer = f(this.timer - dt)
    const t = this.granny.chunk<TextRenderChunk>('TEXT')
    if (t) {
      t.text = String(Math.trunc(Math.ceil(this.timer)))
      t.shiftY = 0 <= this.granny.pos()!.y - 40 ? -40 : 20
    }
    return 0 < this.timer
  }
  protects() {
    return false
  }
  onCat(_cat: GameObj) {}
  /** the destructor: the variant back, the powerup shown again */
  end() {
    this.variant('')
    this.powerup.show(true)
  }
  variant(v: string) {
    this.granny.sprite().variant = v
  }
  levs() {
    return this.granny.man.system<LevelSystem>('LEVS')!
  }
}

/** GrandmaWatercanPowerup (0x46d170): her kind WATR (vines grow where she waters, her v14); PWAT's tutorial */
class WatercanEffect extends Effect {
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.variant('watercan')
    g.powerupKind = 'WATR'
    const levs = this.levs()
    if (levs.showOnPwat !== 0) {
      levs.showTutorial(levs.showOnPwat)
      levs.showOnPwat = 0
    }
  }
  kind() {
    return 'WCAN'
  }
  override end() {
    this.granny.powerupKind = ''
    super.end()
  }
}

/** GrandmaUmbrellaPowerup (0x46bf10, update 0x46da40): she steers in the air and falls slowly (air friction 9), but not
    stunned on the ground or falling fast (dropping: the umbrella shut, her variant cleared) */
class UmbrellaEffect extends Effect {
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    g.airControl = true
    this.variant('umbrella')
  }
  kind() {
    return 'UMBR'
  }
  override update(dt: number) {
    const g = this.granny
    const s = g.sprite(),
      n = g.newt()!
    this.variant('umbrella')
    g.airControl = true
    n.airFriction = 9
    let shut = false
    if (!g.landed && g.ladder === null && g.top === null) {
      const cur = s.anim.anim()?.name ?? ''
      shut = cur === 'stunned_l' || cur === 'stunned_r'
    } else shut = true
    if (shut) {
      n.airFriction = 3
      g.airControl = false
    }
    if (!g.dropping || 0 < n.vy) {
      if (g.dropping && 0 < n.vy) g.dropping = false
    } else {
      n.airFriction = 3
      g.airControl = false
      this.variant('')
    }
    return super.update(dt)
  }
  override end() {
    const g = this.granny
    g.airControl = false
    g.newt()!.airFriction = 3
    super.end()
  }
}

/** GrandmaPanPowerup (0x46c810, update 0x46e410): the purse; ACTV swings it ("purse_swing", busy), which protects her */
class PanEffect extends Effect {
  swinging = false // +0x10
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.variant('purse')
  }
  kind() {
    return 'PAN\0'
  }
  override update(dt: number) {
    const g = this.granny
    if (!g.act) {
      if (this.swinging) g.busy = false
      this.swinging = false
    } else {
      g.busy = true
      this.swinging = true
      g.act = false
      g.play('purse_swing', true, true)
    }
    return super.update(dt)
  }
  override protects() {
    return this.swinging
  }
}

/** GrandmaKittyCarierPowerup (0x46cda0, update 0x46e540, a cat 0x46d6a0): cats she meets are carried (their AI off,
    unseen, kept at her place; an FxAnim of her "carrier_catch_l"); at its end they are let out where she is
    ("carrier_end_l") */
class KittyCarierEffect extends Effect {
  cats: GameObj[] = [] // +0x14
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.variant('carrier')
  }
  kind() {
    return 'KITY'
  }
  override update(dt: number) {
    const p = this.granny.pos()!
    for (const c of this.cats) {
      const cp = c.pos()!
      cp.x = p.x
      cp.y = p.y
    }
    return super.update(dt)
  }
  override onCat(cat: GameObj) {
    const ai = cat.chunk<Chunk & { active: boolean; carrier: unknown }>('AISY')
    if (!ai || !ai.active) return
    const cp = cat.pos()!
    ai.carrier = this
    ai.active = false
    cat.newt()!.useGravity = false
    cat.chunk<SpriteRenderChunk>('SPRT')!.visible = false
    this.cats.push(cat)
    const file = this.granny.sprite().anim.set?.file ?? ''
    fxAnim(this.granny.man, cp.x, cp.y, file, 'carrier_catch_l')
  }
  override end() {
    for (const c of this.cats) {
      const ai = c.chunk<Chunk & { active: boolean; carrier: unknown }>('AISY')!
      ai.active = true
      ai.carrier = null
      c.newt()!.useGravity = true
      c.chunk<SpriteRenderChunk>('SPRT')!.visible = true
    }
    const file = this.granny.sprite().anim.set?.file ?? ''
    this.variant('')
    const p = this.granny.pos()!
    fxAnim(this.granny.man, p.x, p.y, file, 'carrier_end_l')
    this.powerup.show(true)
    this.cats = []
  }
}

/** GrandmaSneakersPowerup (0x46c9d0): twice her move speed */
class SneakersEffect extends Effect {
  speed: number // +0x10
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.speed = g.moveSpeed
    g.moveSpeed = f(g.moveSpeed + g.moveSpeed)
    this.variant('walker')
  }
  kind() {
    return 'SNKR'
  }
  override end() {
    this.granny.moveSpeed = this.speed
    super.end()
  }
}

/** GrandmaAtomicPowerup (0x46cbb0, update 0x46e500): 1.5 times her move speed, "atom_use" kept playing, she is
    protected */
class AtomicEffect extends Effect {
  speed: number // +0x10
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.speed = g.moveSpeed
    g.moveSpeed = f(g.moveSpeed * 1.5)
    this.variant('atom')
  }
  kind() {
    return 'ATOM'
  }
  override update(dt: number) {
    if (!isPlaying('atom_use')) playSound('atom_use')
    return super.update(dt)
  }
  override protects() {
    return true
  }
  override end() {
    this.granny.moveSpeed = this.speed
    super.end()
  }
}

/** GrandmaKeyPowerup (0x46c2c0): her kind DOOR (a door with no switch opens for her, her v19, using it up) */
class KeyEffect extends Effect {
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    g.powerupKind = 'DOOR'
    this.variant('key')
  }
  kind() {
    return 'KEY\0'
  }
  override end() {
    this.granny.powerupKind = ''
    super.end()
  }
}

/** GrandmaShoppingBagPowerup (0x46c650, update 0x46e140): ACTV, a second apart, throws a BagThrowable ("p1".."p4",
    20 ahead, 900 a second, 100 up; "bag_throw") */
class ShoppingBagEffect extends Effect {
  wait = -1 // +0x10
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.variant('bag')
  }
  kind() {
    return 'BAG\0'
  }
  override update(dt: number) {
    const g = this.granny
    this.wait = f(this.wait - dt)
    if (g.act && this.wait < 0) {
      const b = spawn<GameObj & { hostile: boolean }>(g.man, 'BagThrowable')
      b.hostile = false
      const n = b.newt()!,
        bp = b.pos()!,
        p = g.pos()!
      const s = b.chunk<SpriteRenderChunk>('SPRT')!
      const name = 'p' + String.fromCharCode(0x31 + (rand() & 3))
      s.when(() => s.anim.play(name, true, false))
      bp.x = p.facing === Facing.Left ? f(p.x - 20) : f(p.x + 20)
      bp.y = p.y
      n.vx = p.facing === Facing.Left ? -900 : 900
      n.vy = -100
      g.busy = true
      g.play('bag_throw', true, true)
      this.wait = 1
    }
    g.act = false
    return super.update(dt)
  }
}

/** GrandmaJackhammerPowerup (0x46c0f0, update 0x46dc20): ACTV digs down (DIG2 to what is under her feet, which, unless
    it is a Bridge, pulls her towards its middle), "jackhammer_dig", busy while held */
class JackhammerEffect extends Effect {
  digging = false // +0x10
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.variant('jackhammer')
  }
  kind() {
    return 'JACK'
  }
  override update(dt: number) {
    const g = this.granny
    if (!g.act || g.dying) {
      if (this.digging) g.busy = false
      this.digging = false
      return super.update(dt)
    }
    const c = g.coli()!,
      p = g.pos()!,
      n = g.newt()!
    const coli = g.man.system<CollisionsSystem>('COLI')!
    const found = coli.at(p.x, f(f(c.pos.y + c.y1) + 5), false)
    if (found.length) {
      const o = found[0].obj as GameObj & { digger: GameObject | null }
      const msgs = g.man.system<MessageSystem>('MSGS')!
      if (o.creator === 'Land' || o.creator === 'WaterLand') o.digger = g
      msgs.post(o as unknown as Receiver, 'DIG2', 0)
      // 0x42acd0 is a not-equal test: what is not a Bridge pulls her towards its middle
      if (o.creator !== 'Bridge') {
        const op = o.pos()!
        const k = f((op.x - p.x) * 0.03125)
        n.ax = f(12900 * k)
        n.vx = f(n.vx * Math.abs(k))
      }
    }
    g.act = false
    this.digging = true
    g.play('jackhammer_dig', true, false)
    g.busy = true
    return super.update(dt)
  }
  override end() {
    this.variant('')
    if (this.digging) this.granny.busy = false
    this.powerup.show(true)
  }
}

/** GrandmaBombPowerup (0x46c490, update 0x46df40): ACTV places a bomb ("bomb_placing"); placed, a Bomb in her cell's
    middle, and the effect is over */
class BombEffect extends Effect {
  placing = false // +0x10
  showBack = true // +0x11
  constructor(g: Granny, p: Powerup) {
    super(g, p)
    this.variant('bomb')
  }
  kind() {
    return 'BOMB'
  }
  override update(dt: number) {
    const g = this.granny
    if (g.act && !this.placing) {
      g.busy = true
      g.play('bomb_placing', true, true)
      this.placing = true
    }
    const s = g.sprite()
    g.act = false
    if (this.placing && s.anim.ended()) {
      const b = spawn<Bomb>(g.man, 'Bomb')
      b.powerup = this.powerup
      this.showBack = false
      const p = g.pos()!,
        bp = b.pos()!
      bp.x = f((Math.trunc(p.x / 32) + 0.5) * 32)
      bp.y = f((Math.trunc(p.y / 32) + 0.5) * 32)
      this.timer = -1
    }
    return super.update(dt)
  }
  override end() {
    this.variant('')
    if (this.showBack) this.powerup.show(true)
  }
}

/** Powerup (0x46ef70) and its kinds: what a granny picks up */
export class Powerup extends GameObj {
  override readonly cls: string = 'Powerup'
  override collidedBy(o: GameObject, v: Vec, t: Chunk, m: Chunk) {
    ;(o as GameObj).v21?.(this, v, m as never, t as never)
  }
  /** vtable +0x98: the effect on the granny, if any */
  effect(_g: Granny): Effect | null {
    return null
  }
  /** 0x46bb40: shown (and collided with) or not */
  show(b: boolean) {
    this.chunk<SpriteRenderChunk>('SPRT')!.visible = b
    this.coli()!.othersCollide = b
  }
}
export class WatercanPowerup extends Powerup {
  override readonly cls: string = 'WatercanPowerup'
  override effect(g: Granny) {
    return new WatercanEffect(g, this)
  }
}
export class UmbrellaPowerup extends Powerup {
  override readonly cls: string = 'UmbrellaPowerup'
  override effect(g: Granny) {
    return new UmbrellaEffect(g, this)
  }
}
export class PanPowerup extends Powerup {
  override readonly cls: string = 'PanPowerup'
  override effect(g: Granny) {
    return new PanEffect(g, this)
  }
}
export class KittyCarierPowerup extends Powerup {
  override readonly cls: string = 'KittyCarierPowerup'
  override effect(g: Granny) {
    return new KittyCarierEffect(g, this)
  }
}
export class SneakersPowerup extends Powerup {
  override readonly cls: string = 'SneakersPowerup'
  override effect(g: Granny) {
    return new SneakersEffect(g, this)
  }
}
export class AtomicPowerup extends Powerup {
  override readonly cls: string = 'AtomicPowerup'
  override effect(g: Granny) {
    return new AtomicEffect(g, this)
  }
}
export class KeyPowerup extends Powerup {
  override readonly cls: string = 'KeyPowerup'
  override effect(g: Granny) {
    return new KeyEffect(g, this)
  }
}
export class ShoppingBagPowerup extends Powerup {
  override readonly cls: string = 'ShoppingBagPowerup'
  override effect(g: Granny) {
    return new ShoppingBagEffect(g, this)
  }
}
export class JackhammerPowerup extends Powerup {
  override readonly cls: string = 'JackhammerPowerup'
  override effect(g: Granny) {
    return new JackhammerEffect(g, this)
  }
}
export class BombPowerup extends Powerup {
  override readonly cls: string = 'BombPowerup'
  override effect(g: Granny) {
    return new BombEffect(g, this)
  }
}
/** WhistlePowerup (update 0x46bb70, its "effect" 0x46be40): no effect; picked up, every enemy is kicked (0x4511f0) and
    she whistles ("whistle", busy); used, it is gone */
export class WhistlePowerup extends Powerup {
  override readonly cls: string = 'WhistlePowerup'
  wait = -1 // +0x44
  override effect(g: Granny) {
    if (this.wait < 0) {
      this.man.system<LevelSystem>('LEVS')!.kickAll('KICK', g)
      this.wait = 30
      g.busy = true
      g.play('whistle', true, true)
    }
    return null
  }
  override update() {
    if (0 < this.wait) return false
    return !this.dead
  }
}

/** Bomb (ctor 0x46eb40, update 0x46d4a0): after 5 seconds everything within a tile of it is sent BLOW, "bomb_use", its
    powerup is shown again, and it is gone */
export class Bomb extends GameObj {
  override readonly cls: string = 'Bomb'
  timer = 5 // +0x44
  powerup: Powerup | null = null // +0x48
  override update(dt: number) {
    this.timer = f(this.timer - dt)
    if (0 <= this.timer) return true
    const p = this.pos()!
    const coli = this.man.system<CollisionsSystem>('COLI')!
    const msgs = this.man.system<MessageSystem>('MSGS')!
    for (const c of inRect(coli, f(p.x - 32), f(p.y - 32), 64, 64)) msgs.post(c.obj as unknown as Receiver, 'BLOW', 0)
    playSound('bomb_use')
    this.powerup?.show(true)
    return false
  }
}

/** FxAnim (update 0x462b80): its animation once, then gone */
export class FxAnim extends GameObj {
  override readonly cls: string = 'FxAnim'
  override update() {
    if (!this.chunk<SpriteRenderChunk>('SPRT')!.anim.ended()) return true
    this.dead = true
    return false
  }
}
/** FxPulseScale (ctor 0x404910, update 0x462bb0): its object's sprite swells and back over 0.6 seconds */
export class FxPulseScale extends GameObj {
  override readonly cls: string = 'FxPulseScale'
  timer = 0.6000000238418579 // +0x44
  time = 0.6000000238418579 // +0x48
  target: GameObject | null = null // +0x4c
  override update(dt: number) {
    this.timer = f(this.timer - dt)
    const s = this.target?.chunk<SpriteRenderChunk>('SPRT')
    if (0 < this.timer) {
      const k = f((this.time - this.timer) / this.time)
      if (s) s.scale = f(f(k + k) * f(1 - k) + 1)
      return true
    }
    if (s) s.scale = 1
    return false
  }
}

/** a granny's pickup (0x42cb10, her v21): the effect she has ends, the powerup's starts, it hides, and
    "<name>_<variant>_pickup" sounds */
export function pickup(g: Granny, p: Powerup) {
  if (g.powerup) {
    g.powerup.end()
    g.powerup = null
  }
  const e = p.effect(g)
  g.powerup = e
  if (!e) return
  p.show(false)
  const name = g.name.charAt(0).toLowerCase() + g.name.slice(1)
  playSound(name + '_' + g.sprite().variant + '_pickup')
}

export type { NewtonChunk, PositionChunk }
