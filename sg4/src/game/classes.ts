import type { GameObject } from '../engine/objects.ts'
import * as O from './objects.ts'
import * as C from './character.ts'

/** the level's classes (their OCreators) */
export const GAME_CLASSES: Record<string, new () => GameObject> = {
  BaseCollidable: O.BaseCollidable,
  Land: O.Land,
  Rock: O.Rock,
  SuperRock: O.SuperRock,
  Ladder: O.Ladder,
  Slide: O.Slide,
  MonkeyBars: O.MonkeyBars,
  FakeLand: O.FakeLand,
  CrumblingTile: O.CrumblingTile,
  Bog: O.Bog,
  Bonus: O.Bonus,
  Ice: O.Ice,
  Crate: O.Crate,
  Conveyour: O.Conveyour,
  Cage: O.Cage,
  HiddenLadder: O.HiddenLadder,
  CatExit: O.CatExit,
  GrandmaExit: O.GrandmaExit,
  Collectible: O.Collectible,
  Tutorial: O.Tutorial,
  BaseMovable: O.BaseMovable,
  BaseCharacter: C.BaseCharacter,
  Grandma: C.Grandma,
  Cat: C.Cat,
}
