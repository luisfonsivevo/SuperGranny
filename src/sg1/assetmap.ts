/* The menu art: every image a page (or the menu chrome) shows is registered here by its recipe while the pages are read
   from the archive (ui.ts), and loaded before the menus show. */
import { image, imageUrl, type Img, type Recipe } from './archive.ts'

const recipes = new Map<string, Recipe>()
/** key -> the decoded image, filled by loadMenuArt() */
export const ART: Record<string, Img> = {}
/** key -> a data URL, for the cursor (an <img> above the page's text) */
export const ASSETS: Record<string, string> = {}

/** registers a recipe and returns its key */
export function artKey(r: Recipe, _size: { w: number; h: number }): string {
  const k = JSON.stringify(r)
  if (!recipes.has(k)) recipes.set(k, r)
  return k
}
export const artCount = () => recipes.size

/** loads everything registered; `step` is called once per image */
export async function loadMenuArt(step: () => Promise<void> = async () => {}) {
  await Promise.all(
    [...recipes].map(async ([k, r]) => {
      ART[k] = await image(r)
      await step()
    }),
  )
}
/** the data URL of a registered image */
export async function artUrl(k: string) {
  return (ASSETS[k] ??= await imageUrl(recipes.get(k)!))
}
