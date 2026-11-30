/* The game's numeric codes (states, items, tile types, ...), with the values the exe uses. A leaf module: everything
   imports it, it imports nothing. */

/** Granny's states (Grandma+0x38) */
export enum GrannyState {
  WarpIn = 0,
  Idle = 1,
  Walk = 2,
  BarsIdle = 3,
  BarsWalk = 4,
  /** handled with the standing states, never entered */
  Unused5 = 5,
  Fall = 6,
  Land = 7,
  Dig = 8,
  Jackhammer = 9,
  UmbrellaFloat = 10,
  UmbrellaUnfold = 11,
  PurseSwing = 12,
  Ladder = 13,
  /** stepping off a ladder's side */
  LadderSide = 14,
  /** caught ("die") */
  Caught = 15,
  Dead = 16,
  /** "item_disappear" */
  ItemVanish = 17,
  /** gone through the exit */
  Exited = 18,
  /** sinking in the bog */
  Bog = 19,
  /** a dig that cannot be made */
  DigFail = 20,
}

/** Granny's items (Grandma+0x3c) */
export enum Item {
  None = 0,
  Key = 1,
  Umbrella = 2,
  WateringCan = 3,
  Jackhammer = 4,
  Purse = 5,
}

/** Granny's keys (Grandma+0xa4), a bit each */
export enum Key {
  L = 1,
  R = 2,
  U = 4,
  D = 8,
  Dig = 0x10,
}

/** an actor's kind (its slot 4) */
export enum ActorKind {
  Granny = 0,
  Cat = 1,
  Dog = 2,
  Agent = 3,
  Powerup = 4,
}

/** a map object's type (MapObject+0xc, slot 8); 0 for the objects that are none of these (the powerup spawns, the bonus
    heart, the light switch) and for an empty cell */
export enum TileType {
  None = 0,
  Grass = 1,
  Rock = 2,
  Ladder = 3,
  HiddenLadder = 4,
  MonkeyBars = 5,
  Lava = 7,
  GrannySpawn = 8,
  CatSpawn = 9,
  DogSpawn = 10,
  AgentSpawn = 11,
  AgentRespawn = 12,
  Exit = 15,
  CatDoor = 16,
  LockedDoor = 17,
  BonusFlower = 18,
  VineBase = 19,
  AgentTrap = 20,
  SuperBonusFlower = 21,
  Vine = 27,
  /** dirt once dug out (0x417450) */
  DugGrass = 100,
  /** rock once broken (0x414720) */
  BrokenRock = 101,
}

/** a gnome agent's states (Agent+0x38). Dead (PurseHit, Squished, Bog) they come back after 300 ticks. */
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
  /** hit by her purse */
  PurseHit = 9,
  Squished = 11,
  /** shoving Granny over */
  Shove = 14,
  /** kicking her (she is dead) */
  Kick = 15,
  /** sinking in the bog */
  Bog = 16,
}

/** a cat's states (Cat+0x64) */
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

/** a stray dog's states (Dog+0x34) */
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
  /** hit by her purse */
  PurseHit = 7,
  /** handled, never entered */
  Unused9 = 9,
  /** attacking Granny */
  Attack = 12,
  /** handled, never entered */
  Unused13 = 13,
}

/** the exit (Exit+0x1c): a seed until the exit opens, grows, then waits for Granny */
export enum ExitState {
  Seed = 0,
  Grow = 1,
  Open = 2,
  /** Granny going in */
  Entered = 3,
}

/** the locked door (LockedDoor+0x1c) */
export enum DoorState {
  Locked = 0,
  Unlocking = 1,
  Open = 2,
}

/** a bonus flower (BonusFlower+0x28) */
export enum FlowerState {
  Seed = 0,
  Growing = 1,
  Flower = 2,
  Trampled = 3,
  /** a trampled seed */
  TrampledSeed = 4,
}

/** an agent trap (AgentTrap+0x20) */
export enum TrapState {
  Seed = 0,
  Growing = 1,
  Open = 2,
  Eating = 3,
  Full = 4,
}

/** a super bonus flower (SuperBonusFlower+0x24) */
export enum SuperFlowerState {
  Seed = 0,
  Growing = 1,
  Flower = 2,
}

/** how an animation plays its sound (0x403a10's mode) */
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

/** the side of a rect a contact is on (contactSide) */
export enum Side {
  Left = 1,
  Right = 2,
  Top = 3,
  Bottom = 4,
}
