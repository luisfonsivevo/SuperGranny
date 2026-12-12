/* Super Granny Winter Wonderland (sg2.5/): SG2's own source, rebuilt in April 2007 with new data (its levels, skins, music
   and pages) and a few changes to the code. sg2.5/index.html runs SG2's code (sg2/src), with <html data-game="sg2_5">. Every
   place where the Winter Wonderland exe behaves differently from SG2's is in this file; the shared code only calls in at
   the hooks marked "ww.ts". The Winter Wonderland addresses below are in its exe; the SG2 ones next to them are the
   counterparts in SG2's.

   What the Winter Wonderland exe changes and this file leaves out:
   - it runs an installer (app.txt /application/install/command) when its profiles folder is missing (0x4230b2)
   - an `if (0)` block in nextLevel that uses "/mapset" (0x41918f): never runs; SG2's optimizer dropped it
   - the level editor (not ported)
   - it was built without optimization, so floats are rounded to 32 bits more often, and x / 10 stays a division where
     SG2 multiplies by 0.1: a few results can differ in their last bit (the exit's arrow blink, the random spreads, ...).
     The port keeps SG2's arithmetic. */
import type { App } from '../../sg2/src/app.ts'
import { node } from '../../sg2/src/db.ts'
import { child, type XNode } from '../../sg2/src/xml.ts'
import { ftol } from '../../sg2/src/game/float.ts'

export const WW = document.documentElement.dataset.game === 'sg2_5'
/** the game's name in its saved data (players, high scores, previews), so the two games' saves stay apart */
export const GAME = WW ? 'sg2_5' : 'sg2'

/* ---- difficulty (choose_diff page: "Easy Mode" / "Super Granny Mode") ---- */
/** DAT_004b20c0: Easy Mode was the last one chosen */
let easyChosen = false
/** Game+0x49b: the game being played is in Easy Mode (set when it starts; 0 in the Game ctor) */
let easyGame = false

/** The Winter Wonderland commands, and the ones whose behavior differs (0x425ceb, SG2 0x41ca10). true: handled. */
export function command(app: App, t: string): boolean {
  if (!WW) return false
  const menu = app.menu,
    g = app.game
  switch (t) {
    // replaces SG2's play_game_cmd: the difficulty is kept, then, with a player, Granny's Quest's level selector
    // opens as `newgame` does it (SG2 opened the play_game page)
    case 'play_game_cmd_e':
    case 'play_game_cmd_n':
      easyChosen = t === 'play_game_cmd_e'
      if (app.none) menu.open('profile_select')
      else app.command('newgame')
      return true
    // a cutscene's link: the page goes at once (0x44d055, not the queued switch), then the next level. Its queued
    // "none", and nextLevel's own, switch again on the next draw with no page up, so the cutscene's fade-out is cut short:
    // it vanishes (SG2 let it fade)
    case 'next_level_cut':
      menu.open('none')
      menu.switchNow('none')
      void g?.nextLevel()
      return true
    // new: the next level with no switch of its own, so the page fades out as SG2's next_level_cut does
    case 'next_level_cut_end':
      void g?.nextLevel()
      return true
    // the level's results page goes at once too (SG2 left it up until the next level opened "none")
    case 'nextlevel':
      g?.requestNext()
      menu.switchNow('none')
      return true
  }
  return false
}

/** (not in the game) The difficulty page has no way back: it gets a link back to the main menu under its two choices,
    after its closing 20 px gap, worded as play_game's (the page SG2's Play Game opens, which the difficulty page took
    the place of) and placed as /skin/linkR (the side after
    Super Granny Mode's), and Escape follows it, as on the pages SG2's port gives Escape (sg2/src/app.ts ESCAPE). */
export function pages(root: XNode | null) {
  const page = child(root, 'choose_diff'),
    link = node('skin/linkR'),
    back = child(root, 'play_game')?.kids.find(k => k.attrs.target === '/mainmenu' && k.attrs.text)
  if (!WW || !page || !link || !back) return
  page.kids.push({
    tag: 'back',
    attrs: { ...link.attrs, text: back.attrs.text, target: '/mainmenu', key: '27' },
    kids: link.kids,
    text: '',
    parent: page,
  })
}

/** start_game (0x425ceb): Easy Mode has 10 lives (SG2: 5), and the last cutscene shown is forgotten (Game+0x4cc = -1), so
    a new game shows the cutscenes again (SG2 never resets it: a cutscene seen this session is skipped) */
export function startQuest(app: App) {
  const g = app.game
  if (!WW || !g) return
  g.cutsceneShown = -1
  easyGame = easyChosen
  g.setLives(easyGame ? 10 : 5)
}

/** gameover_post: a Granny's Quest game played in Easy Mode posts no score; the try_normal page says so */
export const noHighScore = (app: App) => WW && app.main && easyGame

/* ---- the agent trap (0x456ace / 0x456d3d, SG2 0x444e80 / 0x444fe0) ---- */
/** the agents it eats, in the order of its states 3.. (eating each), then the full state; WW adds the gnome (state 6),
    so the full state is 7 (SG2: 6). In SG2 a gnome, unknown, would be eaten and leave the trap open. */
export const TRAP_EATS = WW ? ['gorilla', 'tikiman', 'robocat', 'gnome'] : ['gorilla', 'tikiman', 'robocat']

/* ---- the loading screen (0x437f8b, SG2 0x42afc0) ---- */
/** The background also scrolls down 2 px per draw (wrapped to its height), and the layout is moved up: the title at y 35
    (SG2: 50), the bar at 235 (250), the Sandlot logo below it at 265 (on top of the bar at 250). */
export const LOADSCREEN = WW ? { dy: 2, title: 35, bar: 235, logo: 265 } : { dy: 0, title: 50, bar: 250, logo: 250 }

/* ---- the darkness (in 0x4184b0, SG2 0x4135d0: SG2's light switches only set Game+0x4c4, which its frame never reads) */
type DarkGame = {
  skin: { darkness: { el: CanvasImageSource; w: number; h: number } | null } | null
  granny: { x: number; y: number } | null
  lights: number
  textClip: { x: number; y: number; w: number; h: number } | null
}
const lightsOff = (game: DarkGame) => WW && !!game.skin?.darkness && !!game.granny && game.lights === 0
/** the frame's start (before the skin): the lights off, the screen black and everything after clipped to the window
    round Granny (the darkness picture's size, centred on her, 16 px up); the window, or null */
export function darkBegin(game: DarkGame, g: CanvasRenderingContext2D) {
  if (!lightsOff(game)) return null
  const d = game.skin!.darkness!,
    gr = game.granny!
  g.fillStyle = '#000'
  g.fillRect(0, 0, 640, 480)
  const hole = { x: ftol(gr.x) - (d.w >> 1), y: ftol(gr.y) - (d.h >> 1) - 16, w: d.w, h: d.h }
  g.save()
  g.beginPath()
  g.rect(hole.x, hole.y, hole.w, hole.h)
  g.clip()
  return hole
}
/** the frame's end (before the HUD): the clip off and the darkness picture over the window. The game's draw (0x4184b0) is
    one pass: it does not touch a light switch, so the lights flag it reads here is the one darkBegin read, and the two
    blocks always agree (a non-null window means the lights were off). */
export function darkEnd(
  game: DarkGame,
  g: CanvasRenderingContext2D,
  hud: CanvasRenderingContext2D,
  hole: ReturnType<typeof darkBegin>,
) {
  if (!hole) return
  g.restore()
  // the clip cut the level's words too (blits on the same surface); the picture goes over them, on the layer above
  game.textClip = hole
  // (not in the game) the black round the window on that layer too: the browser scales each layer apart, and the
  // picture's edge, blended with the clear layer round it, let the level show through as a thin frame
  hud.fillStyle = '#000'
  hud.fillRect(0, 0, 640, Math.max(0, hole.y))
  hud.fillRect(0, hole.y + hole.h, 640, Math.max(0, 480 - hole.y - hole.h))
  hud.fillRect(0, hole.y, Math.max(0, hole.x), hole.h)
  hud.fillRect(hole.x + hole.w, hole.y, Math.max(0, 640 - hole.x - hole.w), hole.h)
  hud.drawImage(game.skin!.darkness!.el, hole.x, hole.y)
}
