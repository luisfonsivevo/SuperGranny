/* What the page shows: the last frame's layers (scene.ts), which the React app renders (View.tsx). The process loop
   (process.ts) sets them after each frame it draws. */
import { createStore } from 'zustand/vanilla'
import type { Layer } from './scene.ts'

export const frameStore = createStore<{ layers: Layer[] }>(() => ({ layers: [] }))

/** a hook the app sets: the frame shown at once (React's flushSync), so the page matches what the game drew */
export const show = { now: (layers: Layer[]) => frameStore.setState({ layers }) }

/** the pointer over the stage (App.tsx), in the stage's pixels, and whether the page has the focus */
export const pointerStore = createStore<{ x: number; y: number; over: boolean; focused: boolean }>(() => ({
  x: 0,
  y: 0,
  over: false,
  focused: document.hasFocus(),
}))
