import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  root: __dirname,
  // RELATIVE, not absolute. A game served under a virtual directory
  // (/MyGame/) with absolute asset paths 404s from one segment too shallow,
  // and the page is simply blank. See TROUBLESHOOTING in the GameBase docs.
  base: './',
  build: {
    outDir: resolve(__dirname, 'host/wwwroot'),
    emptyOutDir: true,
    target: 'es2022',
  },
})
