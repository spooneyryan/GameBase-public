import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Builds the sample into the sample host's wwwroot. `@ccllc/coop` resolves to
// the source in this repo rather than to a published package, so the sample is
// always exercising the code beside it — which is what makes it a smoke test
// as well as a sample.
export default defineConfig({
  root: __dirname,
  base: './',
  resolve: {
    // Exact matches, so the first does not swallow the second as a prefix.
    alias: [
      { find: /^@ccllc\/coop$/, replacement: resolve(__dirname, '../../packages/coop/src/coop.ts') },
      { find: /^@ccllc\/coop\/direct$/, replacement: resolve(__dirname, '../../packages/coop/src/direct.ts') },
    ],
  },
  build: {
    outDir: resolve(__dirname, '../host/wwwroot'),
    emptyOutDir: true,
    target: 'es2022',
  },
})
