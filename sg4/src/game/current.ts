/* The level (DAT_00531cbc) for the game objects: level.ts sets it as it makes the level. A module of its own so that
   objects.ts need not import level.ts, which imports the classes, which import objects.ts again. */
import type { Level } from './level.ts'

let level: Level | null = null
export const currentLevel = () => level
export const setCurrentLevel = (l: Level) => {
  level = l
}
