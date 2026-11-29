/* The shop, from prog.exe.
   Profile data (0x420650 on a new game): for each /world_map/shops/<n>, stock[9] (1 for each item the shop lists) at
   app+0xb4ac + n*0x48 and price[9] at +0xb4d0, in the order of the name test there (SLOTS). The shop page's items are numbered
   1..9 by ui.txt (item1 Gate Key .. item9 Ride Ticket, as /shop/items/<n>); each number has its slot, its owned counter
   (DAT_004ef6d0..6f0, read by selhuditem / countitem) and its effect when bought ("buyitem", 0x434ad0). */
import { node, val } from './db.ts'
import type { Progress } from './types.ts'

/** 0x420650: the name test order = the slot order of a shop's stock and prices */
export const SLOTS = [
  'shield',
  'parkpass',
  'gatekey',
  'walking_stick',
  'jetpack',
  'kitty_suit',
  'monkey_off',
  'vip_pass',
  'ride_ticket',
]
/** item number (ui.txt itemN, /shop/items/N) -> slot: the buyitem switch on DAT_004ef638 = N - 1 (prices 0x4ef664 + slot*4) */
export const SLOT_OF = [-1, 2, 1, 5, 0, 6, 3, 4, 7, 8]

/** 0x420650: the shop tables of a new game */
export function newShops(): number[][] {
  const out: number[][] = []
  for (const s of node('world_map/shops')?.kids ?? []) {
    const t = new Array(18).fill(0)
    for (const k of s.kids) {
      const i = SLOTS.indexOf(k.tag)
      if (i < 0) throw new Error(`Unknown shop item: "${k.tag}"`)
      t[i] = 1
      t[9 + i] = parseInt(val(k, 'price') ?? '0', 10) || 0
    }
    out.push(t)
  }
  return out
}

/** /shop/items/<n>/<field> (the db's child by index n - 1) */
export const itemText = (n: number, field: 'name' | 'description' | 'bought_msg') =>
  val(node('shop/items')?.kids[n - 1], field) ?? ''
export const idleText = (field: 'name' | 'description' | 'cant_buy') => val(node('shop/idle'), field) ?? ''

export const stock = (p: Progress | null, shop: number, n: number) => p?.shops[shop]?.[SLOT_OF[n]] ?? 0
export const price = (p: Progress | null, shop: number, n: number) => p?.shops[shop]?.[9 + SLOT_OF[n]] ?? 0

/* The main loop's shop timers (0x439200..): all count down by the frame's ticks.
   buyFadeT: the purchase fade, 60 after a buy (money_fx counts up over it, outline_blink of the bought item = buyFadeT/60; below 0 the
   bought item is forgotten). The light flicker: each frame a 8/1000 chance (rand() % 1000 <= 7) starts a 20-tick burst (flickerCooldownT);
   during a burst, whenever flickerT runs out the light toggles (lightOff): on -> flickerT = rand()/32767*15 + 3, off -> 1.5. item_flick shows
   the dark art of item DAT_004ef800 while the light is off and flickerT > 0. */
export const fx = { buyFadeT: 0, flickerCooldownT: 0, flickerT: 0, lightOff: false }
export function tickShop(dt: number, rnd: () => number, onForget: () => void) {
  fx.flickerCooldownT = Math.fround(fx.flickerCooldownT - dt)
  fx.flickerT = Math.fround(fx.flickerT - dt)
  let burst = fx.flickerCooldownT > 0
  if (!(7 < rnd() % 1000 || 0 <= fx.flickerCooldownT)) {
    fx.flickerCooldownT = 20
    burst = true
  }
  if (burst && fx.flickerT < 0) {
    fx.lightOff = !fx.lightOff
    fx.flickerT = fx.lightOff ? Math.fround((rnd() / 32767) * 15 + 3) : 1.5
  }
  fx.buyFadeT = Math.fround(fx.buyFadeT - dt)
  if (fx.buyFadeT < 0) onForget()
}
