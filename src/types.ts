/** The five bitmap fonts the menus use (ui.ts reads their metrics). */
export type FontName = 'slapstick' | 'slapstickVar' | 'gill' | 'gillLarge' | 'tahoma' | 'catDoor'

/** A font: the web font the build made of its bitmap (bitmapFonts.ts; named after the bitmap's file), its line height (the
    cell height) and the advance of each of its 96 cells (chars 0x20..0x7f), from its .fm. */
export type FontMetrics = { family: string; h: number; w: number[] }

export type WidgetClass =
  | 'UIBitmap' | 'UIBitmapLink' | 'UIBuffer' | 'UIHelpLine' | 'UIInputText' | 'UIVoice' | 'UIGranny' | 'UIMedalParticles'
  | 'UISceneParticles' | 'UIPreviewGranny'
  | 'UILink' | 'UIMusic' | 'UISlider' | 'UIText' | 'UILevelMark' | 'UIGate'

/** One widget of a page, as its class's init reads it from the XML (ui.ts). Optional fields only where the class has them. */
export type Item = {
  tag: string
  cls: WidgetClass | null
  dir: number                 // slide direction: -1 left, 1 right, 0 none
  font: FontName | null
  linkFaces?: { hilight: string; pushed: string }   // UILink: the families of its hilightfont and pushedfont
  text: string | null
  usertext: string | null     // a dynamic string looked up by name (textOf)
  target: string | null       // destination page or action
  xoff: number
  yoff: number
  help: boolean
  abs: boolean                // absolute position instead of the vertical cursor
  visible: string | null      // a named condition (isVisible)
  toggle: string | null
  length: string | null
  height: number
  bitmap?: string             // art key (assetmap.ts)
  fi?: number                 // fade-in delay, ticks
  fd?: number                 // fade duration, ticks
  fo?: number                 // fade-out time, ticks
  alpha?: string              // a named opacity (UIBitmap +0x5c)
  hi?: string                 // hover image key
  isButton?: boolean          // UIBitmapLink is_button: keyboard selectable
  oneFlower?: boolean         // is_button 2 (+0x20): one flower centred on the widget instead of one on each side
  under?: string; over?: string   // UISlider art
  file?: string; loop?: boolean   // UIMusic / UIVoice
  maxMusic?: number           // UIVoice max_music_volume
  uppercase?: boolean         // UIInputText
  done?: string               // UILevelMark: completed art
  unlockedBy?: number         // a shop mark: the level that opens it
  frames?: { closed: string[]; opening: string[]; opened: string[]; openingDur: number[] }   // UIGate animation frames
  unlocksFrom?: number; unlocks?: number                                // UIGate: the path it blocks
  w?: number
  h?: number
  tip?: string
  tipBack?: boolean           // tooltip drawn on the level window art instead of a plain rectangle
  mark?: number               // UILevelMark: level number (>= 1000 is a shop)
  cur?: string                // UILevelMark: image key for the unlocked ('current') state
  al?: 'l' | 'r'              // text alignment for absolute text
  setting?: string            // UISlider: the setting it shows and sets
  left?: string; right?: string
  checksound?: string | null  // UISlider: played when the value changes
  usesounds?: boolean         // UIBitmapLink: false = no menu sounds (the sliders' check sounds play instead)
  key?: number
  wrap?: number               // UIText wrap_width
  adv?: number                // the cursor advance, when not the font height (the port's Reset to Defaults link)
}

/** What the visibility conditions and dynamic text can read: the state a page was opened with. */
export type Ctx = {
  profiles: string[]
  started: boolean[]
  unlocked: boolean[]
  active: number
  fullscreen: boolean
  prog: Progress | null                 // the active profile's progress
  extra: Record<string, string>         // usertext supplied by the page's opener (grannydied msg1..3, levelsummary lines)
  mapDot?: number | null                // UIGranny +0x4c: the dot Granny is at or heading for (Play/Replay follow it)
  scores?: [string, number][]           // the local table (scores.dat, app+0xd97c names / +0xe91c scores)
  hsPage?: number                       // app+0xf0f0: the high score page (next10 / prev10)
  shop?: ShopState | null
  justUnlocked?: number                 // app+0xd0d8: the world just unlocked
  mapFade?: boolean                     // app+0xf2cc > 0: the map's fade of a level's first completion is pending
  pageT?: number                        // the page's age in ticks (dialog manager +0xb4)
}

/** The shop's session state: the shop being visited (DAT_004ef63c), the selected item (DAT_004ef638, -1 none), the item just
    bought (DAT_004ec39c), the message under the name (app+0xf2b0), the money before the last purchase (DAT_004ef634) */
export type ShopState = { idx: number; sel: number; bought: number; msg: string; moneyBefore: number; flickItem: number }

/** One level's record in the profile (app + (world*100 + level)*0x5c): +0xfc unlocked, +0x104 completed, +0x108 best score,
    +0x10c best flowers picked, +0x110 flowers in the level, +0x154 coins collected. */
export type LevelRec = { unlocked: boolean; completed: boolean; best: number; bestFlowers: number; totalFlowers: number; coins: number
  taken?: number[]   // coin numbers taken in this level (+0x114..+0x150)
}

/** A profile's game progress: lives (DAT_004ef6c0), coins (DAT_004ef6cc), Granny's map position (app+0xd19c, 1-based here),
    the pirates world's level records. */
export type Progress = { lives: number; coins: number; pos: number; levels: Record<string, LevelRec>
  owned: number[]                  // DAT_004ef6d0..6f0 by shop item number 1..9 (index 0 unused): see shop.ts
  shops: number[][]                // app+0xb4ac + shop*0x48: per shop, stock[9] then price[9], in slot order (shop.ts SLOTS)
  gates?: number[]                 // record +0x100: the levels (world * 100 + level) whose map gate is open
  world: number                    // app+0xf2c8: the current world (worldmap.ts WORLDS)
  posW: number[]                   // Granny's dot on each world's map
  unlocked: boolean[]              // DAT_004ef7c0[5]: the worlds open on the overworld
  vipUsed?: boolean                // DAT_004ef7d0: the VIP Pass has opened Transylfangia
  tipsShown?: number[]             // DAT_004ef718[slot]: one-time map tips already shown (slot 2 overworld, world + 2 scenes)
}

export type Leaving = { id: number; name: string; ctx: Ctx }

/** A tooltip request. `back` selects the level-window art; `offs` places each text line relative to the anchor (UILevelMark builds four). */
export type TipSpec = { text: string; back?: boolean; offs?: [number, number][] }
export type TipState = TipSpec & { x: number; y: number }
