import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // relative URLs, so the built site works from any path
  base: './',
  // served as they are: the game's data (GrannyData00.data), the icon, and the loading screen's files extracted from the data
  publicDir: 'assets',
})
