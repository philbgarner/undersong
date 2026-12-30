import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

export default defineConfig({
  // Works in any folder of a site, as on GitHub Pages.
  base: './',
  plugins: [react()],
  // The library's source, so that an edit there shows at once.
  resolve: { alias: { undersong: path('../src/index.ts') } },
  server: { fs: { allow: [path('..')] } },
})
