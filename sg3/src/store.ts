import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { pages } from './layout.ts'
import { curWorld, getWorld, WORLDS, recKey } from './worldmap.ts'
import type { Ctx, Item, Leaving, LevelRec, Progress, ShopState } from './types.ts'
import { newShops, SLOT_OF, price, itemText, idleText, fx } from './shop.ts'
import { uiSound } from './audio.ts'
import { rand } from './game/float.ts'
import { node as dbNode } from './db.ts'
import type { LevelResult } from './game/game.ts'
import { settingsTarget, setFullscreen } from './settings.ts'
import { changeSkin, prepareLevel } from './game/levels.ts'
let levelLoading = false
/** world_map.txt <world><unlocks><n>: completing level n opens these levels (0x422a80) */
const unlocksOf = (p: Progress | null, n: number) => (n < 1000 ? (curWorld(p).nodes.get(n)?.next ?? []) : [])
/** the current world's name and its record key for level n */
const wname = (p: Progress | null) => WORLDS[p?.world ?? 0]
const key = (p: Progress | null, n: number) => recKey(p?.world ?? 0, n)
/** a world opens (0x434xxx ride ticket / VIP, 0x4329xx): DAT_004ef7c0[w] = 1 and its first level's record (+0xfc) unlocked;
    it is the one just unlocked (app+0xd0d8) for the overworld's animation */
function unlockWorld(p: Progress, w: number) {
  p.unlocked = p.unlocked.slice()
  p.unlocked[w] = true
  const k = recKey(w, 1)
  p.levels[k] = { ...levelRec(p, k), unlocked: true }
  justUnlocked = w
}
export { rankingOf } from './layout.ts'
import { rankingOf } from './layout.ts'
import { ShopItem } from './game/codes.ts'
/** app+0xf2cc: the map's fade clock, in ticks. A level's first completion sets it to 60 (0x422aba); the map's path widget takes
    each frame's time off it while the map is shown (UIPath update 0x45ee40); while it is above 0 the mark of the selected level
    shows its current art with the completed art over it at alpha ftol((1 - t / 60) * 255) (0x46703c). The game's init sets it to
    0 (0x4287f4) and it is not saved. The store's mapFade is whether it is above 0. */
export const mapFadeClock = { t: 0 }
/** app+0xd0d8: the world unlocked last (-1 none) */
export let justUnlocked = -1
export const clearJustUnlocked = () => {
  justUnlocked = -1
}

/* Constants taken from prog.exe (see notes in the reply):
   slide speed 50 px/tick, start offset = -dir * text width (UIText enter/update),
   a leaving page lingers 30 ticks (menu switch), 30 ticks = 1 s. No game loop: these only set CSS durations. */
export const TICKS_PER_SEC = 30
export const SPEED = 50
export const LINGER_TICKS = 30
export const LINGER_MS = (LINGER_TICKS / TICKS_PER_SEC) * 1000

const storage = createJSONStorage(() => ({
  getItem: k => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v)
    } catch {}
  },
  removeItem: k => {
    try {
      localStorage.removeItem(k)
    } catch {}
  },
}))

const snap = (s: State): Ctx => ({
  profiles: s.profiles,
  started: s.started,
  unlocked: s.prog?.unlocked ?? s.unlocked,
  active: s.active,
  fullscreen: s.fullscreen,
  prog: s.prog,
  extra: s.extra,
  scores: s.scores,
  hsPage: s.hsPage,
  shop: s.shop,
  mapDot: s.mapDot,
})

const rec = (unlocked = false): LevelRec => ({ unlocked, completed: false, best: 0, bestFlowers: 0, totalFlowers: 0, coins: 0 })
/** A new game (DAT_004ef6c4 = 0, DAT_004ef6c0 = 5, records cleared): only level 1 is open. */
export const newProgress = (): Progress => ({
  lives: 5,
  coins: 0,
  pos: 1,
  levels: { 1: rec(true) },
  owned: new Array(10).fill(0),
  shops: newShops(),
  world: 0,
  posW: [1, 1, 1, 1, 1],
  unlocked: [true, false, false, false, false],
})
/** a profile saved by an earlier build of the port: the fields it lacks, as a new game has them */
export const fixProgress = (p: Progress | null): Progress | null =>
  p && {
    ...p,
    owned: p.owned ?? new Array(10).fill(0),
    shops: p.shops ?? newShops(),
    gates: (p.gates ?? []).filter(g => typeof g === 'number'),
    world: p.world ?? 0,
    posW: p.posW ?? [p.pos ?? 1, 1, 1, 1, 1],
    unlocked: p.unlocked ?? [true, false, false, false, false],
  }
export const levelRec = (p: Progress | null, n: number): LevelRec => p?.levels[n] ?? rec(n === 1 && !p)
/** 0x4241e0: the profile totals are recomputed as sums of every level's best score and best flower count. */
export function totals(p: Progress | null) {
  let score = 0,
    flowers = 0
  if (p)
    for (const r of Object.values(p.levels)) {
      score += r.best
      flowers += r.bestFlowers
    }
  return { score, flowers }
}
const target = (t: string | null | undefined) => (t || '').replace(/^\//, '')
/** the profile slot's name (0x421ca0) */
const nameOf = (s: { profiles: string[]; active: number }) => s.profiles[s.active] ?? ''

type State = Ctx & {
  scores: [string, number][]
  hsPage: number
  shop: ShopState | null
  last: number
  progress: (Progress | null)[]
  page: string
  pageId: number
  nextId: number
  leaving: Leaving[]
  draft: string
  settingsRev: number
  open: (name: string) => void
  go: (it: Pick<Item, 'target'>) => void
  setDraft: (draft: string) => void
  completeLevel: (n: number, r: LevelResult) => void
  /** app+0xf2cc > 0 (mapFadeClock): the map's fade of the level just completed for the first time is pending. Not saved. */
  mapFade: boolean
  /** a page is up inside the level (its own menus, the loadscreen): the game's cursor never hides then (0x45a200). Not saved. */
  levelPage: boolean
  clearFade: () => void
  setPos: (n: number) => void
  loseLife: () => void
  markTip: (slot: number) => void
  walkTo: number | null
  mapDot: number | null
  takeCoin: (level: number, num: number) => void
  /* the shop and the items (0x434xxx) */
  flags: { stick: boolean; jet: boolean } // DAT_004ef700 / 704: one bought since the last level load (0x425730 clears them)
  powerups: boolean[] // by item number: 1 gate key held (DAT_004ef6fc), 3 bone (708), 4 shield (6f4), 5 monkey off (70c)
  enterShop: (n: number) => void
  selItem: (n: number) => void
  buyItem: () => void
  exitShop: () => void
  selHudItem: (n: number) => void
  openGate: (level: number) => boolean
  useTipSlot: (slot: number) => boolean
  menuTip: string | null
  showMenuTip: (name: string, slot: number) => void
  addScore: (score: number) => void
  dev: (f: (p: Progress) => void) => void
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      /* persisted: the profiles and the last used one (the game's profileN.dat / lastprofile.dat) */
      profiles: ['', '', '', '', ''],
      last: -1,
      unlocked: [true, false, false, false, false], // the world array at 0x4ef7c0; a new game opens only the first world
      started: [false, false, false, false, false], // prog.exe's global at 0x4ef7d4: 'a game is in progress' (can_continue)
      progress: [null, null, null, null, null], // each profile's lives, coins, map position and level records
      prog: null,
      extra: {},
      walkTo: null,
      mapDot: null,
      scores: [],
      hsPage: 0,
      shop: null,
      flags: { stick: false, jet: false },
      powerups: new Array(10).fill(false),
      menuTip: null,
      /* session */
      active: -1,
      fullscreen: false,
      settingsRev: 0,
      page: 'mainmenu',
      pageId: 1,
      nextId: 2,
      leaving: [], // [{id, name, ctx}] pages that are flying out
      draft: '',
      mapFade: false,
      levelPage: true,

      open: name => {
        if (!pages[name]) return
        const s = get()
        const id = s.nextId
        set({
          leaving: [...s.leaving, { id: s.pageId, name: s.page, ctx: snap(s) }],
          page: name,
          pageId: id,
          nextId: id + 1,
          draft: '',
        })
        const gone = s.pageId
        setTimeout(() => set(x => ({ leaving: x.leaving.filter(l => l.id !== gone) })), LINGER_MS)
      },

      /* button handling: destinations from the click dispatcher (0x433520) and ui.txt */
      go: it => {
        const s = get()
        let t = target(it.target),
          m: RegExpExecArray | null
        const begin = () => {
          const a = s.started.slice()
          a[s.active] = true
          const progress = s.progress.slice(),
            p = newProgress()
          progress[s.active] = p
          set({ started: a, progress, prog: p })
        }
        // 0x4350a3: no game yet -> skip the erase prompt, start the intro
        if (t === 'confirm_new_game' && !s.started[s.active]) {
          begin()
          t = 'intro'
        } else if (t === 'intro') {
          // "Yes!" on the erase prompt: the game being erased goes into the high scores first (0x429e10)
          const sc = totals(s.prog).score
          if (0 < sc) get().addScore(sc)
          begin()
        } else if (t === 'next10') {
          set({ hsPage: s.hsPage + 1 })
          return
        } // app+0xf0f0, no bounds (the links' visibility has them)
        else if (t === 'prev10') {
          set({ hsPage: s.hsPage - 1 })
          return
        } else if (/^highscore_frm\d$/.test(t))
          return // the online tables (sdk_avail) do not exist here; frm 0 stays selected
        else if ((m = /^selitem(\d)$/.exec(t))) {
          get().selItem(+m[1])
          return
        } else if (t === 'buyitem') {
          get().buyItem()
          return
        } else if (t === 'exit_shop') {
          get().exitShop()
          return
        } else if ((m = /^selhuditem(\d)$/.exec(t))) {
          get().selHudItem(+m[1])
          return
        } else if (t === 'gameover') t = 'mainmenu'
        else if (t === 'gameover_post') {
          /* 0x432fcb: the totals go into the high scores; then lives = 5 and every level's best score (+0x108) is zeroed, all
             else kept (unlocks, completions, coins, items, tips); the game counts as started; the high scores open */
          const sc = totals(s.prog).score
          if (0 < sc) get().addScore(sc)
          const p: Progress = structuredClone(fixProgress(s.prog) ?? newProgress())
          p.lives = 5
          for (const r of Object.values(p.levels)) r.best = 0
          const started = s.started.slice()
          started[s.active] = true
          const progress = s.progress.slice()
          progress[s.active] = p
          set({ started, progress, prog: p })
          t = 'highscores'
        } else if (t === 'show_highscores')
          t = 'highscores' // 0x42b180 loads the local table; the page index is kept
        else if ((m = /^select_profile(\d)$/.exec(t))) {
          const i = +m[1]
          if (s.profiles[i]) {
            set({ active: i, last: i, prog: fixProgress(s.progress[i]) })
            t = 'mainmenu'
          } else t = 'create_user' + i
        } else if ((m = /^confirm_user(\d)$/.exec(t))) {
          const name = s.draft.trim().toUpperCase()
          if (!name) return
          const profiles = s.profiles.slice()
          profiles[+m[1]] = name
          const progress = s.progress.slice()
          progress[+m[1]] = null
          set({ profiles, progress, prog: null, active: +m[1], last: +m[1] })
          t = 'mainmenu'
        } else if ((m = /^delete_user(\d)$/.exec(t))) {
          const i = +m[1],
            profiles = s.profiles.slice()
          profiles[i] = ''
          const started = s.started.slice()
          started[i] = false
          const progress = s.progress.slice()
          progress[i] = null
          set({
            profiles,
            started,
            progress,
            prog: s.active === i ? null : s.prog,
            active: s.active === i ? -1 : s.active,
            last: s.last === i ? -1 : s.last,
          })
          t = 'profile_select'
        } else if (settingsTarget(t)) return
        else if (t === 'show_help') {
          // 0x432xxx: windowed (0x482510(0)), then (0x4389xx) help/introduction.htm opened in the browser (ShellExecute
          // "open"); the help pages are sg3/assets/help, as the game shipped them
          setFullscreen(false)
          window.open('help/introduction.htm', '_blank')
          return
        } else if (t === 'quit') {
          // the game closes; here the page goes back to the site's front page (what it keeps is already saved)
          location.href = '../'
          return
        } else if (t === 'current_levsel') {
          // Play: Granny's dot
          if ((s.mapDot ?? s.prog?.pos ?? 1) >= 1000) {
            get().enterShop(s.mapDot ?? s.prog?.pos ?? 1001)
            return
          } // the Shop button
          const n = s.prog?.pos ?? 1,
            w = wname(s.prog)
          if (!changeSkin(w, n)) {
            // same skin: loaded before the page changes (the original loads it within the frame)
            if (levelLoading) return
            levelLoading = true
            prepareLevel(w, n).finally(() => {
              levelLoading = false
              get().open('level')
            })
            return
          }
          t = 'level'
        } else if (t === 'nextlevel') {
          /* levelsummary (0x4327f5): the world's map; Granny walks to the level's first unlock. The world's last level (no or one
             unlock and it is the map's last_level): its "<world>_outro" cutscene if there is one, else the overworld; then a Ride
             Ticket bought earlier opens the next world (worlds 0-2), a VIP Pass Transylfangia (from world 3) */
          const p = s.prog,
            n = p?.pos ?? 1,
            w = curWorld(p),
            u = unlocksOf(p, n).filter(x => x !== -1)
          if (p && u.length <= 1 && n === w.last) {
            const q: Progress = structuredClone(p)
            if (w.index < 3 && 0 < q.owned[ShopItem.RideTicket] && !q.unlocked[w.index + 1]) {
              q.owned[ShopItem.RideTicket] -= 1
              unlockWorld(q, w.index + 1)
            }
            if (0 < q.owned[ShopItem.VipPass] && w.index === 3) {
              q.owned[ShopItem.VipPass] -= 1
              unlockWorld(q, 4)
            }
            const progress = s.progress.slice()
            progress[s.active] = q
            set({ progress, prog: q })
            t = pages[w.name + '_outro'] ? w.name + '_outro' : 'overworld_map'
          } else {
            if (u.length) set({ walkTo: u[0] })
            t = w.name + '_map'
          }
        } else if ((m = /^(\w+)_map$/.exec(t)) && WORLDS.includes(m[1])) {
          /* 0x4357xx: the world becomes current (app+0xf2c8, its theme app+0xd0cc = index + 1) with Granny at her dot there;
             its "<world>_intro" cutscene first when it has one, which then sends after_scene_intro */
          const wi = WORLDS.indexOf(m[1])
          if (s.prog) {
            const q: Progress = { ...s.prog, posW: s.prog.posW.slice() }
            q.posW[q.world] = q.pos
            q.world = wi
            q.pos = q.posW[wi] ?? 1
            const progress = s.progress.slice()
            progress[s.active] = q
            set({ progress, prog: q, mapDot: q.pos })
          }
          if (pages[m[1] + '_intro']) t = m[1] + '_intro'
          else {
            get().showMenuTip(m[1] + '_scene', wi + 3)
            t = m[1] + '_map'
          }
        } else if (t === 'after_scene_intro') {
          // 0x435743: the world's map and its one-time scene tip (slot theme + 2)
          const w = wname(s.prog)
          get().showMenuTip(w + '_scene', (s.prog?.world ?? 0) + 3)
          t = w + '_map'
        } else if (t === 'overworld_map') get().showMenuTip('overworld', 2)
        else if (t === 'finished_main_game') set({ extra: { ...s.extra, points: String(totals(s.prog).score) } })
        get().open(t)
      },
      setDraft: draft => set({ draft: draft.slice(0, 10) }),

      /* Game::levelComplete 0x414aa0 + 0x4241e0 + 0x422a80, then the "levelsummary" page */
      completeLevel: (n, r) => {
        const s = get()
        const p: Progress = structuredClone(s.prog ?? newProgress())
        const k = key(p, n)
        const lv = { ...levelRec(p, k) }
        lv.best = Math.max(lv.best, r.score)
        lv.bestFlowers = Math.max(lv.bestFlowers, r.picked)
        lv.totalFlowers = r.total
        lv.coins = r.coins // +0x154 = the map's MapCoin count (0x4483b0), written on every completion
        const first = !lv.completed
        if (first) mapFadeClock.t = 60 // app+0xf2cc (0x422aba)
        lv.completed = true
        p.levels[k] = lv
        for (const u of unlocksOf(p, n)) if (u !== -1) p.levels[key(p, u)] = { ...levelRec(p, key(p, u)), unlocked: true }
        p.pos = n
        const progress = s.progress.slice()
        progress[s.active] = p
        // strings.txt's texts as the file has them
        const str = (name: string) => dbNode('strings/' + name)?.text ?? ''
        const extra = {
          flowers_found: r.total ? str('flowers_found') + Math.trunc((r.picked * 100) / r.total) + '%' : str('no_bonus_flowers'),
          label_points: '', // strings/all_hearts only in a level with hearts
          completion_time: 'Time: ' + Math.trunc(r.time / 30),
          next_level: str('next_level'),
          ranking: rankingOf(r.score), // 0x413950, for the end of the game's page
        }
        set({ progress, prog: p, extra, ...(first ? { mapFade: true } : {}) })
        get().open('levelsummary')
      },
      /** Granny reached a dot on the map: it becomes the selected level (app+0xd19c) */
      setPos: n => {
        const s = get(),
          p = { ...(s.prog ?? newProgress()), pos: n },
          progress = s.progress.slice()
        progress[s.active] = p
        set({ progress, prog: p })
      },
      /** MapCoin touched (0x4547d0): the coin's slot is marked taken and DAT_004ef6cc += 10, straight away */
      takeCoin: (level, num) => {
        const s = get(),
          p: Progress = structuredClone(s.prog ?? newProgress())
        const k = key(p, level)
        const lv = { ...levelRec(p, k) }
        if (num >= 0 && !(lv.taken ?? []).includes(num)) lv.taken = [...(lv.taken ?? []), num]
        p.levels[k] = lv
        p.coins += 10
        const progress = s.progress.slice()
        progress[s.active] = p
        set({ progress, prog: p })
      },
      /** DAT_004ef6c0 -= 1 (retry / abandon outside tutorials) */
      markTip: slot => {
        const s = get(),
          p = { ...(s.prog ?? newProgress()) }
        p.tipsShown = [...(p.tipsShown ?? []), slot]
        const progress = s.progress.slice()
        progress[s.active] = p
        set({ progress, prog: p })
      },
      loseLife: () => {
        const s = get(),
          p = { ...(s.prog ?? newProgress()) }
        p.lives -= 1
        const progress = s.progress.slice()
        progress[s.active] = p
        set({ progress, prog: p })
      },
      /** levsel100N on the shop's dot (0x4348xx): its stock and prices (app+0xb4ac + idx*0x48) are the shop's, nothing is
          selected, and the dark item of the flicker is rand() % 8 (DAT_004ef800) */
      enterShop: n => {
        const r = rand() % 8 // C: (r & 0x80000007), negative fixed -> r % 8
        set({ shop: { idx: n - 1001, sel: -1, bought: -1, msg: '', moneyBefore: get().prog?.coins ?? 0, flickItem: r } })
        get().open('shop')
      },
      /** selitemN: DAT_004ef638 = N - 1, the message cleared, item_select */
      selItem: n => {
        const sh = get().shop
        if (!sh) return
        set({ shop: { ...sh, sel: n - 1, msg: '' } })
        uiSound('/sfx/shop/item_select')
      },
      /** buyitem (0x434ad0) */
      buyItem: () => {
        const s = get(),
          sh = s.shop
        if (!sh || !s.prog) return
        const p: Progress = structuredClone(s.prog),
          n = sh.sel + 1,
          moneyBefore = p.coins
        const cost = price(p, sh.idx, n)
        const cant = () => {
          set({ shop: { ...sh, sel: -1, msg: idleText('cant_buy'), moneyBefore } })
          uiSound('/sfx/shop/cannot_buy')
        }
        if (n < ShopItem.GateKey || n > ShopItem.RideTicket) return // the switch's default: nothing
        const flags = { ...s.flags }
        if (n === ShopItem.WalkingStick && flags.stick) return cant()
        if (n === ShopItem.Jetpack && flags.jet) return cant()
        if (p.coins < cost) return cant()
        p.shops[sh.idx][SLOT_OF[n]] -= 1
        p.coins -= cost
        if (n === ShopItem.ParkPass)
          p.lives += 1 // Park Pass: an extra life, not an item
        else p.owned[n] += 1
        if (n === ShopItem.WalkingStick) flags.stick = true
        if (n === ShopItem.Jetpack) flags.jet = true
        // 0x434xxx: a Ride Ticket opens the next world at once when this world's last level is done; a VIP Pass (first use only)
        // Transylfangia when The American FUNtier's last level is done
        if (n === ShopItem.RideTicket) {
          const w = curWorld(p)
          if (w.index + 1 < 5 && !p.unlocked[w.index + 1] && p.levels[recKey(w.index, w.last)]?.completed) {
            p.owned[ShopItem.RideTicket] -= 1
            unlockWorld(p, w.index + 1)
          }
        }
        if (n === ShopItem.VipPass && !p.vipUsed && p.levels[recKey(3, getWorld(WORLDS[3]).last)]?.completed) {
          p.owned[ShopItem.VipPass] -= 1
          p.vipUsed = true
          unlockWorld(p, 4)
        } // the pass is used up (the exe takes a Ride Ticket here instead: a bug, deliberately not ported)
        const progress = s.progress.slice()
        progress[s.active] = p
        fx.buyFadeT = 60
        set({ progress, prog: p, flags, shop: { ...sh, sel: -1, bought: sh.sel, msg: itemText(n, 'bought_msg'), moneyBefore } })
        uiSound('/sfx/shop/item_buy')
      },
      /** exit_shop: the profile is saved and the world's map opens; nothing stays selected */
      exitShop: () => {
        const sh = get().shop
        set({ shop: sh && { ...sh, sel: -1 } })
        get().open(wname(get().prog) + '_map')
      },
      /** selhuditemN (0x435axx): the map's / level start's item buttons */
      selHudItem: n => {
        const s = get()
        if (!s.prog) return
        const p: Progress = structuredClone(s.prog)
        if (n === ShopItem.ParkPass) {
          p.owned[ShopItem.ParkPass] -= 1
          p.lives += 1
        } // never visible: DAT_004ef6d4 is never raised
        else if (n === ShopItem.GateKey || n === ShopItem.DogBone || n === ShopItem.Shield || n === ShopItem.MonkeyOff) {
          if (s.powerups[n]) return
          p.owned[n] -= 1
          if (n === ShopItem.DogBone) uiSound('/sfx/shop/dogbone_use')
          if (n === ShopItem.MonkeyOff) uiSound('/sfx/shop/monkeyoff_use')
        } else return
        const progress = s.progress.slice()
        progress[s.active] = p
        const powerups = s.powerups.slice()
        powerups[n] = true
        set({ progress, prog: p, powerups })
      },
      /** UIGate slot 10 (0x45e300): with a Gate Key, one is used and the gate's level record gets +0x100 */
      openGate: level => {
        const s = get()
        if (!s.prog || s.prog.owned[ShopItem.GateKey] <= 0) return false
        const p: Progress = structuredClone(s.prog)
        p.owned[ShopItem.GateKey] -= 1
        p.gates = [...(p.gates ?? []), level]
        const progress = s.progress.slice()
        progress[s.active] = p
        const powerups = s.powerups.slice()
        powerups[ShopItem.GateKey] = false // DAT_004ef6fc = 0
        set({ progress, prog: p, powerups })
        return true
      },
      /** 0x422940's slot test: unused -> used */
      useTipSlot: slot => {
        const p = get().prog
        if (!p || p.tipsShown?.includes(slot)) return false
        get().markTip(slot)
        return true
      },
      /** 0x422940 for the menus: no tip up, the slot unused (then used even when the tip is disabled) */
      showMenuTip: (name, slot) => {
        const s = get()
        if (s.menuTip || !s.useTipSlot(slot)) return
        const n = dbNode('tips/tips/' + name)
        if (!n || (parseInt(n.attrs.disabled ?? '0', 10) || 0) !== 0) return
        set({ menuTip: name })
      },
      /** 0x429cf0: the profile's name and the score into scores.dat, sorted by score (qsort, highest first), 100 kept */
      addScore: score => {
        const s = get()
        const scores = [...s.scores, [nameOf(s), score] as [string, number]].sort((a, b) => b[1] - a[1]).slice(0, 100)
        set({ scores })
      },
      dev: f => {
        const s = get(),
          p: Progress = structuredClone(fixProgress(s.prog) ?? newProgress())
        f(p)
        const progress = s.progress.slice()
        progress[s.active] = p
        const started = s.started.slice()
        if (s.active >= 0) started[s.active] = true
        set({ progress, prog: p, started })
      },
      clearFade: () => {
        const s = get()
        if (s.mapFade) set({ mapFade: false })
      },
    }),
    {
      name: 'sg3-menu',
      storage,
      partialize: s => ({ profiles: s.profiles, started: s.started, last: s.last, progress: s.progress, scores: s.scores }),
    },
  ),
)

/* Start-up (0x4284xx): mainmenu with the last used profile, else the profile list, else a new profile. (The game's first run
   asks windowed or fullscreen before create_user0; the port has no such page, ui.ts buildPages.) */
export function start() {
  const s = useStore.getState()
  const hasAny = s.profiles.some(Boolean)
  if (s.last >= 0 && s.profiles[s.last])
    useStore.setState({ active: s.last, prog: fixProgress(s.progress[s.last] ?? null), page: 'mainmenu' })
  else useStore.setState({ active: -1, page: hasAny ? 'profile_select' : 'create_user0' })
}
