/* The game's numeric codes (states, items, tile types, ...), with the values the exe uses. A leaf module: everything
   imports it, it imports nothing. */

/** Granny's states (Grandma+0xd74) */
export enum GrannyState {
  WarpIn = 0,
  Idle = 1,
  Walk = 2,
  /** on the bars */
  BarsIdle = 3,
  /** walking along the bars */
  BarsWalk = 4,
  /** sliding (on ice) */
  Slide = 5,
  Fall = 6,
  Land = 7,
  Dig = 8,
  Jackhammer = 9,
  /** the umbrella open */
  UmbrellaFloat = 10,
  /** the umbrella opening */
  UmbrellaUnfold = 11,
  PurseSwing = 12,
  /** placing the bomb */
  PlaceBomb = 13,
  Ladder = 14,
  /** stepping off a ladder's side */
  LadderSide = 15,
  /** caught ("die") */
  Caught = 16,
  Dead = 17,
  /** "item_disappear" */
  ItemVanish = 18,
  /** gone (the exit, a teleport) */
  Gone = 19,
  /** sinking in the bog */
  Bog = 20,
  /** a dig that cannot be made */
  DigFail = 21,
}

/** Granny's items (Grandma+0xd78), and a powerup's id */
export enum Item {
  None = 0,
  Key = 1,
  Umbrella = 2,
  WateringCan = 3,
  Jackhammer = 4,
  Purse = 5,
  Bomb = 6,
  /** a powerup's id only: the lit bomb she drops */
  LitBomb = 7,
}

/** Granny's keys (Grandma+0xde4), a bit each */
export enum Key {
  L = 1,
  R = 2,
  U = 4,
  D = 8,
  Dig = 0x10,
}

/** an actor's kind (its kind slot) */
export enum ActorKind {
  Granny = 0,
  Cat = 1,
  Dog = 2,
  Agent = 3,
  SuperAgent = 4,
  Powerup = 5,
}

/** a map object's type (MapObject+0x10, slot 24): mostly its tile number */
export enum TileType {
  /** the powerup spawns (0x434eb0), the light switches, an empty cell */
  None = 0,
  /** dirt */
  Grass = 1,
  Rock = 2,
  Ladder = 3,
  HiddenLadder = 4,
  MonkeyBars = 5,
  /** its +0x10 only: its slot 24 says dirt's */
  FakeGrass = 6,
  Lava = 7,
  GrannySpawn = 8,
  CatSpawn = 9,
  DogSpawn = 10,
  AgentSpawn = 11,
  AgentRespawn = 12,
  SuperAgentSpawn = 13,
  SuperAgentRespawn = 14,
  Exit = 15,
  CatDoor = 16,
  LockedDoor = 17,
  BonusFlower = 18,
  VineBase = 19,
  AgentTrap = 20,
  SuperBonusFlower = 21,
  /** a powerup spawn's +0x10, by its powerup (0x445b40) */
  WateringCanSpawn = 22,
  JackhammerSpawn = 23,
  PurseSpawn = 24,
  UmbrellaSpawn = 25,
  KeySpawn = 26,
  Vine = 27,
  /** the bonus heart */
  Pirate = 28,
  /** a moving platform's track */
  Track = 30,
  /** the platform (its slot 24) */
  PlatformBase = 31,
  /** the platform, running across (its +0x10) */
  PlatformAcross = 32,
  /** the platform, running up and down (its +0x10) */
  PlatformUpDown = 33,
  /** + its landing (0..9) */
  Teleport = 34,
  /** + its landing (0..9) */
  TeleportTarget = 44,
  Crumbling = 54,
  Water = 55,
  Icy = 56,
  BombSpawn = 57,
  /** where dogs come back */
  HorizontalAgentRespawn = 58,
  FakeRock = 59,
  /** never breaks */
  SuperRock = 60,
  /** its +0x10 (its slot 24 says AirJet) */
  AirJetBase = 61,
  AirJet = 62,
  /** a track's left or top end */
  TrackStart = 63,
  /** a track's right or bottom end */
  TrackEnd = 64,
  /** dirt dug out (0x439500) */
  DugGrass = 100,
  /** rock broken (0x435720) */
  BrokenRock = 101,
  /** dirt blown open */
  BlastedGrass = 102,
  /** rock blown up */
  BlastedRock = 103,
  /** water dug out (0x435be0) */
  DugWater = 104,
  /** water blown up */
  BlastedWater = 105,
}

/** an agent's states (Agent+0xd74). Dead (PurseHit, Squished, Bog) they come back after 300 ticks. */
export enum AgentState {
  WarpIn = 0,
  Idle = 1,
  Walk = 2,
  Fall = 3,
  Land = 4,
  Ladder = 5,
  /** off a ladder */
  LadderOff = 6,
  /** held in a hole */
  InHole = 7,
  /** climbing out of a hole */
  ClimbOut = 8,
  /** hit by her purse, or blown up */
  PurseHit = 9,
  Squished = 11,
  /** shoving Granny over */
  Shove = 14,
  /** kicking her (she is dead) */
  Kick = 15,
  /** sinking in the bog */
  Bog = 16,
  /** on the bars */
  BarsIdle = 17,
  /** along the bars */
  BarsWalk = 18,
}

/** how an agent's path search reaches a cell (0x441e60) */
export enum Move {
  /** not yet */
  None = 0,
  Walk = 1,
  Fall = 2,
  Ladder = 3,
  /** along the monkey bars (a super agent) */
  Bars = 4,
}

/** a cat's states (Cat+0xd9c) */
export enum CatState {
  /** waiting at its spawn to be found */
  Waiting = 0,
  /** handled, never entered */
  Unused1 = 1,
  /** warping back in to its spawn */
  WarpBack = 2,
  /** standing by Granny */
  Standing = 3,
  /** walking after her */
  Follow = 4,
  Fall = 5,
  Land = 6,
  Ladder = 7,
  /** handled, never entered */
  Unused8 = 8,
  /** warping out (the bog) */
  WarpOut = 9,
  /** going out of the cat door */
  GoingOut = 10,
}

/** a stray dog's states (Dog+0xd6c) */
export enum DogState {
  WarpIn = 0,
  Idle = 1,
  Walk = 2,
  /** running at Granny */
  Run = 3,
  Fall = 4,
  Land = 5,
  /** held in a hole */
  InHole = 6,
  /** hit by her purse, or blown up */
  PurseHit = 7,
  /** handled, never entered */
  Unused9 = 9,
  /** attacking Granny */
  Attack = 12,
  /** handled, never entered */
  Unused13 = 13,
}

/** the exit (Exit+0x28): a seed until the exit opens, grows, then waits for Granny */
export enum ExitState {
  Seed = 0,
  Grow = 1,
  Open = 2,
  /** Granny going in */
  Entered = 3,
}

/** the locked door (LockedDoor+0x20) */
export enum DoorState {
  Locked = 0,
  Unlocking = 1,
  Open = 2,
}

/** a bonus flower (BonusFlower+0x2c) */
export enum FlowerState {
  Seed = 0,
  Growing = 1,
  Flower = 2,
  Trampled = 3,
  /** a trampled seed */
  TrampledSeed = 4,
}

/** an agent trap (AgentTrap+0x24); Eating + n eats the nth of TRAP_EATS */
export enum TrapState {
  Seed = 0,
  Growing = 1,
  Open = 2,
  Eating = 3,
}

/** a super bonus flower (SuperBonusFlower+0x28) */
export enum SuperFlowerState {
  Seed = 0,
  Growing = 1,
  Flower = 2,
}

/** a crumbling tile (CrumblingTile+0x20) */
export enum CrumbleState {
  Whole = 0,
  Crumbling = 1,
  Crumbled = 2,
  /** coming back */
  Returning = 3,
}

/** how an animation plays its sound (0x4048a0's mode) */
export enum PlayMode {
  Silent = 0,
  /** its sound once */
  Once = 1,
  /** its sound again each time it loops */
  Loop = 2,
}

/** a sound list entry's type (<type>) */
export enum SoundKind {
  Voice = 0,
  Music = 1,
  Sfx = 2,
}
