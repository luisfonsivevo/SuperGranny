/* What the page shows: the last frame's layers (engine/gfx.ts), which the React app renders (Frame.tsx). The process
   loop (process.ts) sets them after each frame it draws. */
import { createStore } from 'zustand/vanilla'
import type { Layer } from './engine/gfx.ts'

export const frameStore = createStore<{ layers: Layer[] }>(() => ({ layers: [] }))

/** a hook the app sets: the frame shown at once (React's flushSync), so the page matches what the game drew */
export const show = { now: (layers: Layer[]) => frameStore.setState({ layers }) }
