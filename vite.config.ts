import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  base: '/geometric-sculpture-designer/',
  build: { chunkSizeWarningLimit: 700 }, // three.js
})
