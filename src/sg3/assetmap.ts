/* The menu art: every image a page (or the menu chrome) shows is registered here by its recipe while the pages are read
   from the archive (ui.ts), and loaded before the menus render. */
import { image, imageUrl, type Recipe } from './archive.ts'

const recipes = new Map<string, Recipe>()
/** key -> data URL, filled by loadMenuArt() */
export const ASSETS: Record<string, string> = {}
const SIZES: Record<string, { w: number; h: number }> = {}

/** registers a recipe (with its size, read from the file header) and returns its key */
export function artKey(r: Recipe, size: { w: number; h: number }): string {
  const k = JSON.stringify(r)
  if (!recipes.has(k)) {
    recipes.set(k, r)
    SIZES[k] = size
  }
  return k
}
export const artSize = (k: string) => SIZES[k]
export const artCount = () => recipes.size

/** loads everything registered; `step` is called once per image */
export async function loadMenuArt(step: () => Promise<void> = async () => {}) {
  await Promise.all(
    [...recipes].map(async ([k, r]) => {
      await image(r)
      ASSETS[k] = await imageUrl(r)
      await step()
    }),
  )
}
