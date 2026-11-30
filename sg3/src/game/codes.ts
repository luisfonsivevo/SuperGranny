/* The game's numeric codes (states, items, tile types, ...), with the values the exe uses. A leaf module: everything
   imports it, it imports nothing. */

/** a character's states (Character+0xdd0: Grandma, the cats, the agents); setState (0x46b320) moves between them by the table at 0x4ed508 */
export enum CharState {
  /** no state: the next update picks one */
  Free = 0,
  /** the class's own business (Grandma's sub, a cat's sub, an agent's mode) */
  Action = 1,
  Idle = 2,
  Walk = 3,
  Land = 4,
  Fall = 5,
  /** thrown up by a spring block (falls at half the pull) */
  Thrown = 6,
  WarpIn = 7,
  Ladder = 8,
  /** stepping off a ladder's side */
  LadderSide = 9,
  /** on the monkey bars */
  BarsIdle = 10,
  /** along the monkey bars */
  BarsWalk = 11,
  /** sinking in the bog */
  Bog = 12,
  /** caught ("die") */
  Die = 13,
  /** not drawn */
  Dead = 14,
}

/** what Granny is doing (Grandma+0xe10), mostly in CharState.Action */
export enum GrannySub {
  None = 0,
  /** compared (0x418c10), never set */
  Unused1 = 1,
  Dig = 2,
  Jackhammer = 3,
  /** the umbrella open, floating */
  UmbrellaFloat = 4,
  /** the umbrella opening as she falls */
  UmbrellaUnfold = 5,
  /** the umbrella opening over an air jet */
  JetUnfold = 6,
  /** swinging the pan ("purse_swing") */
  PanSwing = 7,
  PlaceBomb = 8,
  /** throwing from the shopping bag */
  BagThrow = 9,
  /** blowing the kitty whistle */
  Whistle = 10,
  Stunned = 11,
  /** "item_disappear" */
  ItemVanish = 12,
  /** inside the exit flower or a teleport: not drawn */
  Inside = 13,
  /** a dig that cannot be made */
  DigFail = 15,
}

/** what a cat is doing (Cat+0xe38) */
export enum CatSub {
  None = 0,
  /** idle where it is, to be found */
  Waiting = 1,
  /** going out of the cat door */
  Door = 3,
  /** going into a cat gate */
  Gate = 4,
}

/** Granny's items (Grandma+0xe14), a powerup's id */
export enum Item {
  None = 0,
  Key = 1,
  Umbrella = 2,
  WateringCan = 3,
  Jackhammer = 4,
  Pan = 5,
  Bomb = 6,
  /** a powerup's id only: the bomb she has put down */
  LitBomb = 7,
  ShoppingBag = 8,
  Sneakers = 9,
  /** the kitty whistle: blown at once, never carried */
  Whistle = 10,
  /** Super Granny Power */
  Atom = 11,
}

/** Granny's keys (Grandma+0xe88), a bit each */
export enum Key {
  L = 1,
  R = 2,
  U = 4,
  D = 8,
  Dig = 0x10,
}

/** an object's kind (slot 4), as the bomb's blast and the agent trap ask it */
export enum ActorKind {
  Granny = 0,
  Cat = 1,
  Dog = 2,
  Agent = 3,
  /** the bulldog, the robot */
  SuperAgent = 4,
  Monkey = 6,
  WeinerDog = 7,
  Bat = 8,
}

/** a map object's type (GameObject+0x4c, slot 52): its tiles.txt number, but for those noted */
export enum TileType {
  /** the powerup spawns (0x445440), an empty cell */
  None = 0,
  /** dirt */
  Grass = 1,
  Rock = 2,
  Ladder = 3,
  HiddenLadder = 4,
  MonkeyBars = 5,
  /** its +0x4c: dug and drawn as dirt */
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
  /** a powerup spawn's tile (its typeId is None) */
  WateringCanSpawn = 22,
  JackhammerSpawn = 23,
  PanSpawn = 24,
  UmbrellaSpawn = 25,
  KeySpawn = 26,
  Vine = 27,
  /** the bonus heart */
  Pirate = 28,
  LightSwitch = 29,
  /** a moving platform's track */
  Track = 30,
  /** the platform (its typeId) */
  PlatformBase = 31,
  /** a moving platform running across (its +0x4c) */
  PlatformAcross = 32,
  /** a moving platform running up and down (its +0x4c) */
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
  AirJetBase = 61,
  AirJet = 62,
  /** a track's top or left end */
  TrackStart = 63,
  /** a track's bottom or right end */
  TrackEnd = 64,
  CrateSpawn = 65,
  /** a conveyor belt's typeId (its +0x4c is ConveyorLeft or ConveyorRight) */
  Conveyor = 66,
  Elevator = 67,
  SpringBlock = 68,
  /** the shopping bag */
  BagSpawn = 69,
  /** + its group (0..9), colour 0 */
  CounterBalanceA = 70,
  /** no class: never made */
  Cage = 80,
  CageSwitch = 81,
  CatGate = 82,
  Gate = 83,
  GateSwitch = 84,
  ConveyorLeft = 85,
  ConveyorRight = 86,
  ConveyorSwitch = 87,
  SneakersSpawn = 88,
  /** the kitty whistle */
  WhistleSpawn = 89,
  /** Super Granny Power */
  AtomSpawn = 90,
  /** a flying creature */
  BatSpawn = 91,
  /** + its group (0..9), colour 1 */
  CounterBalanceB = 92,
  MonkeySpawn = 102,
  WeinerDogSpawn = 103,
  DemonPoodleSpawn = 104,
  RobotSpawn = 105,
  SkeletonPoodleSpawn = 106,
  MapCoin = 107,
  DemonPoodleRespawn = 108,
  RobotRespawn = 109,
  MonkeyRespawn = 110,
  /** dirt dug out */
  DugGrass = 200,
  /** rock broken through by the jackhammer */
  DugRock = 201,
  /** dirt blown up */
  BlastedGrass = 202,
  /** rock blown up */
  BlastedRock = 203,
  /** water dug out */
  DugWater = 204,
  /** water blown up */
  BlastedWater = 205,
}

/** the side of a rect a contact is on (contactSide 0x405b90) */
export enum Side {
  Left = 1,
  Right = 2,
  Top = 3,
  Bottom = 4,
}

/** how an agent's path search reaches a cell (+0x960) */
export enum Move {
  /** not yet */
  None = 0,
  Walk = 1,
  Fall = 2,
  Ladder = 3,
  /** along the monkey bars */
  Bars = 4,
}

/** what an agent is doing (Agent+0xe14), in CharState.Action */
export enum AgentMode {
  Normal = 0,
  /** held in a hole */
  InHole = 1,
  Squished = 3,
  /** shoving Granny */
  Shove = 5,
  /** sinking in the bog */
  Bog = 8,
  /** flung off by her pan */
  Flung = 9,
  /** sitting for the shop's Dog Bone */
  DogBone = 10,
}

/** a crumbling tile (CrumblingTile+0x5c), and a skeleton poodle falling apart (+0xe68: never Returning) */
export enum CrumbleState {
  Whole = 0,
  Crumbling = 1,
  Crumbled = 2,
  /** coming back */
  Returning = 3,
}

/** what a monkey is doing (Monkey+0xe6c) */
export enum MonkeySub {
  Normal = 0,
  /** carrying off a cat */
  Stealing = 1,
  /** fleeing the shop's Monkey Off */
  MonkeyOff = 2,
}

/** a bat (Bat+0xddc) */
export enum BatState {
  Asleep = 0,
  Flying = 1,
  TakingOff = 2,
}

/** a bonus flower (BonusFlower+0x68) */
export enum FlowerState {
  Seed = 0,
  Growing = 1,
  Flower = 2,
  Trampled = 3,
  /** a trampled seed */
  TrampledSeed = 4,
}

/** a super bonus flower (SuperFlower+0x64) */
export enum SuperFlowerState {
  Seed = 0,
  Growing = 1,
  Flower = 2,
}

/** the exit flower: a seed until the cats are rescued, grows, then waits for Granny */
export enum ExitState {
  Seed = 0,
  Grow = 1,
  Open = 2,
  /** Granny going in */
  Entered = 3,
}

/** a teleport (+0x64) or teleport target (+0x60) */
export enum TeleportState {
  Idle = 0,
  Teleporting = 1,
}

/** a locked door (LockedDoor+0x60) or a gate (Gate+0x58: only a gate closes) */
export enum DoorState {
  Locked = 0,
  Opening = 1,
  Open = 2,
  Closing = 3,
}

/** a cat gate (CatGate+0x5c) */
export enum CatGateState {
  Locked = 0,
  Unlocking = 1,
  Open = 2,
  /** a cat went in */
  CatIn = 4,
  /** the last cat went in */
  LastCatIn = 5,
}

/** an agent trap (AgentTrap+0x60) */
export enum TrapState {
  Seed = 0,
  Growing = 1,
  Open = 2,
  EatingGorilla = 3,
  EatingTikiman = 4,
  EatingRobocat = 5,
  EatingGnome = 6,
  Full = 7,
  EatingRobot = 8,
  EatingMonkey = 9,
  EatingPoodle = 10,
  EatingBulldog = 11,
}

/** a moving platform base's kind (MovingPlatformBase+0x64) */
export enum PlatformKind {
  Platform = 0x1f,
  /** Granny rides it with Up/Down */
  Elevator = 0x43,
  CounterBalance = 0x46,
}

/** a switch's kind (Switch+0x58), by its tile */
export enum SwitchKind {
  Cage = 0,
  Gate = 1,
  Conveyor = 2,
}

/** the shop's items (ui.txt itemN, /shop/items/N): a profile's owned counters and the level's powerups are kept by them */
export enum ShopItem {
  GateKey = 1,
  /** an extra life */
  ParkPass = 2,
  DogBone = 3,
  Shield = 4,
  MonkeyOff = 5,
  WalkingStick = 6,
  Jetpack = 7,
  VipPass = 8,
  RideTicket = 9,
}

/** what a world map mark needs to be stepped onto (<mark access>) */
export enum MarkAccess {
  Open = 0,
  /** the Walking Stick or the Jetpack */
  StickOrJetpack = 1,
  Jetpack = 2,
}

/** a counterbalance's colour (<color>: tiles 70-79 are A, 92-101 B) */
export enum CounterColor {
  A = 0,
  B = 1,
}
