/* The game's numeric codes (states, items, tile types, ...), with the values the exe uses. A leaf module: everything
   imports it, it imports nothing. */

/** which way an object faces (PositionChunk+0x34) */
export enum Facing {
  Left = 0,
  Right = 1,
}

/** a character stepping off a ladder's side (+0x74) */
export enum StepOff {
  None = 0,
  Left = 1,
  Right = 2,
}

/** a collision chunk's <ai> bits, what the path search and the cat's AI make of a cell */
export enum AIFlag {
  None = 0,
  WalkOn = 1,
  Climb = 2,
  /** monkey bars */
  Monkey = 4,
  Dangerous = 8,
  /** walked on, or fallen through by those that fall */
  WalkOnSmart = 0x10,
  /** a ladder only climbed down (climbdownonly: Climb with this) */
  DownOnly = 0x20,
}

/** how the path search (0x428760) reaches a cell */
export enum Move {
  /** not yet */
  None = 0,
  Walk = 1,
  Fall = 2,
  Climb = 3,
  /** hanging from monkey bars */
  Monkey = 4,
}

/** a modal screen's result (UserInterface+0x100), and the menu's (+0x100) */
export enum ModalResult {
  /** still up */
  None = 0,
  /** closed: back, quit, restart */
  Done = 1,
  Yes = 2,
  No = 3,
  HighScores = 4,
}

/** a level's result (+0x100), as the map takes it (STLV 0x45e190) */
export enum LevelResult {
  /** still playing */
  None = 0,
  Done = 1,
  MainMenu = 2,
  /** + the number of the world it opened, less 1 (3..8): its cutscene */
  WorldOpened = 3,
  MapAgain = 9,
  HighScores = 10,
}

/** a text chunk's alignment (+0x2894) */
export enum TextAlign {
  Left = 0,
  Centre = 1,
  Right = 2,
}

/** a render chunk's blending (+0xfc) */
export enum Blending {
  Normal = 0,
  Additive = 1,
  /** reverse subtract (0x470590 sets D3DRS_BLENDOP 3) */
  Subtract = 2,
}

/** a particle system's blending (+0x638) */
export enum ParticleBlend {
  Alpha = 0,
  Add = 1,
  Subtract = 2,
}

/** the profile's key bindings (+0x30...) */
export enum KeySlot {
  Left = 0,
  Right = 1,
  Up = 2,
  Down = 3,
  Use = 4,
  /** switch grannies */
  Switch = 5,
  /** two players: the first's */
  P1Left = 6,
  P1Right = 7,
  P1Up = 8,
  P1Down = 9,
  P1Use = 10,
  /** two players: the second's */
  P2Left = 11,
  P2Right = 12,
  P2Up = 13,
  P2Down = 14,
  P2Use = 15,
}

/** the Windows virtual keys the game names itself */
export enum Vk {
  LButton = 0x1,
  RButton = 0x2,
  MButton = 0x4,
  Control = 0x11,
  Escape = 0x1b,
  Space = 0x20,
  Left = 0x25,
  Up = 0x26,
  Right = 0x27,
  Down = 0x28,
  A = 0x41,
  D = 0x44,
  P = 0x50,
  S = 0x53,
  W = 0x57,
}

/** a virtual key's state in the poll (the array at 0x52cea8) */
export enum KeyState {
  Up = 0,
  /** the step it went down */
  Pressed = 1,
  Held = 2,
  /** the step it came up */
  Released = 3,
}

/** the magician's throw (+0xd0): each animation's end starts the next */
export enum AttackStep {
  Start = 0,
  /** "attack_cont": throwing */
  Throw = 1,
  End = 2,
}

/** a counterbalance's group (<group>): stepping on one sends SWCA (A) or SWCB (B) */
export enum CounterGroup {
  A = 0,
  B = 1,
}

/** the level finishing (LevelSystem+0x180) */
export enum Finishing {
  No = 0,
  /** asked, by the HUD */
  Asked = 1,
  /** drawn once: then the level is done */
  Drawn = 2,
}

/** how a pack.boo entry is stored (its method) */
export enum PackMethod {
  /** a bzip2 stream (every entry of the game's pack) */
  Bzip2 = 2,
}
