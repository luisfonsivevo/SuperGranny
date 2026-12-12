import { settingsTarget } from './settings.ts'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Game, LevelData } from './game/game.ts'
import { theGame } from './session.ts'
import type { Img } from './archive.ts'
import { imageUrl } from './archive.ts'
import { loadLevel, takePrepared, prepareLevel, upsellScreen, hudButtonArt, type Loaded } from './game/levels.ts'
import { ASSETS } from './assetmap.ts'
import { upsellArt } from './ui.ts'
import { levelMusic, escapeTarget, playTable } from './audio.ts'
import { rand } from './game/float.ts'
import { TextLayer } from './game/text.ts'
import { useStore, totals, rankingOf } from './store.ts'

import { Page } from './App.tsx'
import { pages } from './ui.ts'
import { face } from './layout.ts'
import { WORLDS, recKey } from './worldmap.ts'

const wName = () => WORLDS[useStore.getState().prog?.world ?? 0]
/** set by a tutorial / bonus retry: the next start only loads the map again (0x415290), not the level (0x415ff0) */
let reloadNext = false
const wIdx = () => useStore.getState().prog?.world ?? 0
import type { Item } from './types.ts'
import { isRepeat } from './keyRepeat.ts'
import { ShopItem } from './game/codes.ts'

type Menu = { name: string; extra: Record<string, string>; prev?: Menu } | null

/** Tutorial 1, run by the ported game logic in ./game. One requestAnimationFrame per displayed frame, with the elapsed
    milliseconds fed to the game's averaged frame step. While a menu page is up the game is not updated (its last frame stays),
    as in the original, where Game::update does not run while the UI has a page open. */
export default function Level() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const textRoot = useRef<HTMLDivElement>(null)
  const hudCanvas = useRef<HTMLCanvasElement>(null)
  const hudRoot = useRef<HTMLDivElement>(null)
  const tipCanvas = useRef<HTMLCanvasElement>(null)
  const tipRoot = useRef<HTMLDivElement>(null)
  const go = useStore(s => s.go)
  const completeLevel = useStore(s => s.completeLevel)
  const st = useStore()
  const [menu, setMenu] = useState<Menu>(null)
  const [run, setRun] = useState(0) // bumped by "retry": a fresh map (0x415290 reloads the level)
  const menuRef = useRef<Menu>(null)
  const gameRef = useRef<Game | null>(null)
  const bonusRef = useRef(false) // game+0x4cc
  const open = (m: Menu) => {
    menuRef.current = m
    setMenu(m)
  }

  /* a level of a new skin loads behind the upsell loadscreen, which then stays for its autocontinue ticks (0x43a980) */
  const [loading, setLoading] = useState(false)
  // the cursor may hide only while no page is up (App)
  useEffect(() => {
    useStore.setState({ levelPage: !!menu || loading })
    return () => {
      useStore.setState({ levelPage: true })
    }
  }, [menu, loading])

  useEffect(() => {
    let stopped = false,
      cleanup = () => {
        stopped = true
      }
    // the level's map, sets, skin and images come from the archive; the loop starts once they are decoded
    const levelNo = useStore.getState().prog?.pos ?? 1 // the dot Granny stands on
    const ready = takePrepared(wName(), levelNo)
    const begin = ({ data, imgs, music, bonus }: Loaded) => {
      if (stopped) return
      levelMusic(music, bonus)
      cleanup = startLevel(data, imgs, levelNo, bonus)
    }
    if (ready) ready.then(begin)
    else {
      setLoading(true)
      loadLevel(wName(), levelNo).then(async r => {
        await upsellWait(() => stopped)
        // the level's canvases are there again (none while the loadscreen covers the window) before it begins in them
        if (!stopped) flushSync(() => setLoading(false))
        begin(r)
      })
    }
    return () => cleanup()
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- startLevel is rebuilt each render; the level starts once per run
  }, [go, completeLevel, run])

  function startLevel(data: LevelData, imgs: Map<string, Img>, levelNo: number, bonus: boolean) {
    bonusRef.current = bonus
    // the level loader (0x425730) clears the shop's bought-this-time flags of the Walking Stick and the Jetpack
    // (DAT_004ef700 / 704): after any level another can be bought
    useStore.setState({ flags: { stick: false, jet: false } })
    const g = canvas.current!.getContext('2d')!
    const text = new TextLayer(textRoot.current!)
    const game = theGame()
    const tipText = new TextLayer(tipRoot.current!)
    const hudText = new TextLayer(hudRoot.current!)
    game.attachText(text, tipText, tipCanvas.current!.getContext('2d')!, hudText, hudCanvas.current!.getContext('2d')!)
    gameRef.current = game
    // MapCoin reads and writes the profile's coin slots of this level in place
    game.coinTaken = n => !!useStore.getState().prog?.levels[recKey(wIdx(), levelNo)]?.taken?.includes(n)
    game.takeCoin = n => useStore.getState().takeCoin(levelNo, n)
    const reload = reloadNext
    reloadNext = false
    if (reload) {
      game.hud.score = 0
      game.hud.flowers = 0
      game.loadMap(data, imgs)
    } // 0x439a80(0), 0x439a10(0), 0x415290
    else game.beginLevel(levelNo - 1, data, imgs)
    let stopped = false
    // 0x414aa0 opens "levelsummary" and sets +0x4bd; the map is destroyed at the end of that frame (0x4147b0), so nothing of the
    // level (the exit flower's last "idle" included) is drawn again
    game.onComplete = r => {
      stopped = true
      canvas.current!.style.visibility = 'hidden'
      hudCanvas.current!.style.visibility = 'hidden'
      tipCanvas.current!.style.visibility = 'hidden'
      text.clear()
      hudText.clear()
      tipText.clear()
      completeLevel(levelNo, r)
    }
    /* 0x422630: Granny died. Outside a bonus level, with no lives left the level ends and "gameover" opens (its ranking:
       game.txt <rankings>[min(score, maxscore) * count / maxscore], the last one at most, 0x413950); else "grannydied" */
    game.onFell = msg => {
      game.power = { shield: false, bone: false, monkey: false } // 0x422630: the powerups are lost with the life
      if (menuRef.current) return // 0x45a200: no death page while another page is up
      if (!bonus && (useStore.getState().prog?.lives ?? 5) < 1) {
        stopped = true
        game.done = true
        gameOver(game)
        return
      } // +0x4bd
      open({ name: 'grannydied', extra: { msg1: msg, msg2: '', msg3: '' } })
    }
    // the one-time tips' profile slots (DAT_004ef718)
    game.tipSlot = slot => useStore.getState().useTipSlot(slot)
    // the rest of 0x415ff0 (not on a reload): the powerups are cleared; "ingame_shop_items" when Granny has a Bone, Monkey Off or
    // Shield, outside tutorials and bonus levels; a bonus level's one-time tip
    if (!reload) {
      game.power = { shield: false, bone: false, monkey: false }
      useStore.setState({ powerups: new Array(10).fill(false) })
      const ow = useStore.getState().prog?.owned ?? []
      if (
        !bonus &&
        !data.tutorial &&
        (0 < (ow[ShopItem.DogBone] ?? 0) || 0 < (ow[ShopItem.MonkeyOff] ?? 0) || 0 < (ow[ShopItem.Shield] ?? 0))
      )
        open({ name: 'ingame_shop_items', extra: {} })
      if (bonus) game.showTipOnce('/tips/tips/bonus_level')
    }

    let last = performance.now(),
      raf = 0
    const tick = (now: number) => {
      if (!stopped && !menuRef.current) game.frame(g, now - last)
      last = now
      if (!stopped) raf = requestAnimationFrame(tick)
    }
    // the first frame right away (as in the original, where the level appears the frame it is loaded), then one per display frame
    game.frame(g, 33.333)
    raf = requestAnimationFrame(t => {
      last = t
      raf = requestAnimationFrame(tick)
    }) // rAF times only: performance.now() can be later

    /* WM_ACTIVATE (0x41e5c0): losing focus opens "paused" when the game is running and no page is up, and always clears Granny's
       keys (+0xe88). Here that is any time the page cannot receive the arrow keys: the window or tab lost focus, the tab is hidden,
       or the document never had focus. */
    const pause = () => {
      if (game.granny) game.granny.keys = 0
      if (!stopped && !menuRef.current) open({ name: 'paused', extra: {} })
    }
    const onBlur = () => pause()
    const onVis = () => {
      if (document.hidden) pause()
    }
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVis)
    if (document.hidden || !document.hasFocus()) pause()

    const handled = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter'])
    const down = (e: KeyboardEvent) => {
      if (isRepeat(e)) {
        if (handled.has(e.code) || e.code === 'Escape') e.preventDefault()
        return
      } // the WndProc drops auto-repeat
      if (!menuRef.current) game.anyKey() // app+0xf2c7: a key closes the tips once they can be dismissed
      // the app's keys (0x438d80): P (and the media Stop key) pause and resume; F pauses (App switches the screen mode)
      if (e.code === 'KeyP' || e.code === 'MediaStop') {
        if (!menuRef.current) open({ name: 'paused', extra: {} })
        else if (menuRef.current.name === 'paused') open(null)
        return
      }
      if (e.code === 'KeyF' && !menuRef.current) open({ name: 'paused', extra: {} })
      if (menuRef.current) {
        // the page has the keyboard; Escape follows its key="27" link
        if (e.code === 'Escape') {
          const t = escapeTarget(menuRef.current.name)
          if (t) {
            e.preventDefault()
            onGoRef.current({ target: t })
          }
        }
        return
      }
      if (e.code === 'Escape') {
        e.preventDefault()
        openIngame()
        return
      } // Escape = the HUD menu button
      if (!handled.has(e.code)) return
      e.preventDefault()
      game.key(e.code, true)
    }
    const up = (e: KeyboardEvent) => {
      if (handled.has(e.code)) {
        e.preventDefault()
        game.key(e.code, false)
      }
    }
    const mouse = () => {
      if (!menuRef.current) game.anyKey()
    } // mouse buttons 1 and 3 (0x481ea0)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('pointerdown', mouse)
    return () => {
      window.removeEventListener('pointerdown', mouse)
      game.teardown() // leaving the level: the map goes (0x4147b0)
      stopped = true
      cancelAnimationFrame(raf)
      text.clear()
      hudText.clear()
      tipText.clear()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVis)
    }
  }

  /** the level ends (+0x4bd) and the "gameover" page opens with its ranking */
  function gameOver(g: Game) {
    useStore.setState({
      extra: { ranking: rankingOf(Math.trunc(g.hud.score / 10)), points: String(totals(useStore.getState().prog).score) },
    })
    useStore.getState().open('gameover')
  }

  /* the in-game menu (game update 0x416b..: the HUD button or Escape): "ingame_tutorial" in a tutorial, "ingame_replay" on a
     finished level, else "ingame" */
  function openIngame() {
    const g = gameRef.current
    if (!g || menuRef.current) return
    if (g.granny) g.granny.keys = 0
    const lv = useStore.getState().prog?.levels[recKey(wIdx(), g.levelIndex + 1)]
    open({ name: g.data.tutorial ? 'ingame_tutorial' : lv?.completed ? 'ingame_replay' : 'ingame', extra: {} })
  }
  /* the overlay pages' links: "Resume Playing" -> /none closes the page; "Continue" -> retry restarts the tutorial
     (a tutorial retry costs no life: 0x43274f only decrements DAT_004ef6c0 outside tutorial and bonus levels) */
  const onGoRef = useRef<(it: Pick<Item, 'target'>) => void>(() => {})
  const onGo = (it: Pick<Item, 'target'>) => {
    const t = (it.target ?? '').replace(/^\//, '')
    const g = gameRef.current,
      now = useStore.getState(),
      lives = now.prog?.lives ?? 5,
      tut = !!g?.data.tutorial
    const to = (name: string) => open({ name, extra: {}, prev: menuRef.current })
    if (settingsTarget(t)) return // ingame_options: screen mode and volumes
    if (t === 'none') {
      if (g?.granny) g.granny.keys = 0
      open(null)
    } else if (t === 'back') open(menuRef.current?.prev ?? null)
    // 0x432b63 reset_confirm / 0x432bc3 end_confirm pick their page; 0x43274f retry costs a life outside tutorials
    else if (t === 'reset_confirm')
      to(
        bonusRef.current
          ? 'bonus_restart_confirm'
          : lives < 1
            ? 'nomorelives_restart_confirm'
            : tut
              ? 'tutorial_restart_confirm'
              : 'restart_confirm',
      )
    else if (t === 'end_confirm')
      to(bonusRef.current ? 'end_confirm_bonus' : lives > 0 ? 'end_confirm' : 'nomorelives_end_confirm')
    else if (t === 'reset_confirm_replay')
      to('restart_confirm_replay') // 0x432b4x
    else if (t === 'retry_replay') {
      // 0x43279d: the restart flag without a life (0x416c1e)
      const l = useStore.getState().prog?.lives ?? 0
      if (g && !tut && !bonusRef.current) {
        g.start(-1 < l)
        open(null)
      } else {
        reloadNext = true
        prepareLevel(wName(), useStore.getState().prog?.pos ?? 1).then(() => {
          open(null)
          setRun(r => r + 1)
        })
      }
    } else if (t === 'endgame_replay')
      useStore.getState().open(wName() + '_map') // 0x432ed9: back to the map, no life
    else if (t === 'retry') {
      // 0x415290 reloads the level (same skin: no load screen; loaded before the old one goes)
      if (lives < 1) return // 0x43274f: nothing at all without a life
      if (!tut && !bonusRef.current) {
        // 0x416c1e: outside tutorials and bonus levels the same map starts again, keeping what was done in it (0x414890)
        now.loseLife()
        const l = useStore.getState().prog?.lives ?? 0
        if (g) g.start(-1 < l)
        open(null)
        return
      }
      // a tutorial or bonus level is loaded again (0x415290), its score and flowers cleared
      const n = useStore.getState().prog?.pos ?? 1
      reloadNext = true
      prepareLevel(wName(), n).then(() => {
        open(null)
        setRun(r => r + 1)
      })
    } else if (t === 'skip_tutorial') {
      open(null)
      g?.levelComplete()
    } // 0x432c4x: Game::levelComplete
    else if (t === 'endgame') {
      // 0x432c90: a tutorial goes to the map; else a life, or the game is over without one
      if (tut) useStore.getState().open(wName() + '_map')
      else if (lives > 0) {
        now.loseLife()
        useStore.getState().open(wName() + '_map')
      } else if (g) gameOver(g)
    } else if (/^ig_selhuditem\d$/.test(t)) {
      // the item, then "none" (0x43599b)
      const n = +t.slice(-1),
        had = !!useStore.getState().powerups[n]
      now.selHudItem(n)
      if (g && !had) {
        if (n === ShopItem.Shield) g.power.shield = true
        if (n === ShopItem.DogBone) g.power.bone = true
        if (n === ShopItem.MonkeyOff) g.power.monkey = true
      }
      open(null)
    } else if (pages[t]) to(t)
    else open(null) // any other page name that ui.txt lacks: no page (0x45a3b0)
  }
  const ctx = {
    profiles: st.profiles,
    started: st.started,
    active: st.active,
    fullscreen: st.fullscreen,
    unlocked: st.unlocked,
    prog: st.prog,
    extra: menu?.extra ?? {},
  }
  return (
    <>
      {/* the upsell loadscreen covers the whole window: no level, so none of its canvases, under it */}
      {loading && <UpsellLoadScreen />}
      {!loading && (
        <>
          <canvas key={`c${run}`} ref={canvas} width={640} height={480} className="bg" />
          <div key={`t${run}`} ref={textRoot} className="lvl" />
          {/* over the level's words: the darkness, the dim, the spotlights' second pass, the top effects and the HUD, with
              the HUD's words (the game draws them all after the level's words, so they cover those) */}
          <canvas key={`hc${run}`} ref={hudCanvas} width={640} height={480} className="bg" />
          <div key={`ht${run}`} ref={hudRoot} className="lvl" />
          <HudButton onPress={openIngame} />
          {/* the tip windows and their text, over the HUD and everything else of the game (the app draws them after
              Game::update) */}
          <canvas key={`tc${run}`} ref={tipCanvas} width={640} height={480} className="bg tips" />
          <div key={`tt${run}`} ref={tipRoot} className="lvl" />
        </>
      )}
      {((onGoRef.current = onGo), null)}
      {menu && (
        <div className="ovl">
          <div className="tint" />
          <Page key={menu.name + run} name={menu.name} ctx={ctx} onGo={onGo} />
        </div>
      )}
    </>
  )
}

/* IngameHud button (0x439fb0, game.txt <hud><button x y>): entering it plays <sfx/ingamemouseover> (+0x4c, once per entry, +0x54),
   mouse button 1 on it <sfx/ingamemouseclick> (+0x50); hit when 0 < mx - x < w and 0 < my - 16 - y - hudTop < h (asm);
   while hovered the game draws the button image -- drawn here at (x, hudTop + y) */
function HudButton({ onPress }: { onPress: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0, top: 0 })
  useEffect(() => {
    let live = true
    hudButtonArt().then(async b => {
      if (live && b) {
        setUrl(await imageUrl(b.recipe))
        setSize({ w: b.w, h: b.h, top: 480 - b.hudH })
      }
    })
    return () => {
      live = false
    }
  }, [])
  const [hover, setHover] = useState(false)
  if (!url) return null
  return (
    <div
      style={{ position: 'absolute', left: 1, top: size.top + 16 + 1, width: size.w - 1, height: size.h - 1, cursor: 'pointer' }}
      onPointerEnter={() => {
        setHover(true)
        playTable('misc', 'ingamemouseover', rand)
      }}
      onPointerLeave={() => setHover(false)}
      onPointerDown={e => {
        if (e.button === 0) playTable('misc', 'ingamemouseclick', rand)
      }}
      onClick={onPress}
    >
      {hover && <img className="bm" src={url} alt="" style={{ left: -1, top: -17 }} />}
    </div>
  )
}

/** the autocontinue countdown (0x43a980: +0x14 -= dt each frame, done below 0), in game ticks of the elapsed time */
function upsellWait(stop: () => boolean) {
  const n = upsellScreen().autocontinue
  if (n === -666) return Promise.resolve() // no autocontinue: it waits for its voice instead; the pirate one has none
  return new Promise<void>(res => {
    let left = n,
      last = performance.now()
    const f = (now: number) => {
      left -= (now - last) / 33.333
      last = now
      if (left < 0 || stop()) res()
      else requestAnimationFrame(f)
    }
    requestAnimationFrame(f)
  })
}
/* LoadScreen 0x43a980 for game.txt upsell/loadscreen: the background tiled from (-w, -h), the image centred at the top,
   its <text> items at their x, y (0x43a6b0, /skin/text/font) */
function UpsellLoadScreen() {
  const u = upsellScreen(),
    a = upsellArt()
  return (
    <div className="ups">
      <div
        className="bg"
        style={{
          backgroundImage: `url(${ASSETS[a.background.key]})`,
          backgroundPosition: `${-a.background.w}px ${-a.background.h}px`,
        }}
      />
      <img className="bm" src={ASSETS[a.image.key]} alt="" style={{ left: (640 >> 1) - (a.image.w >> 1), top: 0 }} />
      {u.texts.map((t, i) => (
        <div key={i} className="gt" style={{ transform: `translate(${t.x}px, ${t.y}px)`, ...face(t.font) }}>
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  )
}
