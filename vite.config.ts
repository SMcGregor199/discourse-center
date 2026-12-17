import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: './tests/setup.ts',
    globals: true,
  },
  plugins: [react(), {
    // Preserve PDF.js lookup names and licenses without bundling the full viewer.
    name: 'reader-assets',
    apply: 'build',
    buildStart() {
      const root = 'node_modules/pdfjs-dist/'
      const files = ['LICENSE']
      for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        for (const file of readdirSync(root + dir)) {
          if (!file.startsWith('quickjs-')) files.push(dir + '/' + file)
        }
      }
      for (const file of files) {
        this.emitFile({ type: 'asset', fileName: 'pdf/' + file, source: readFileSync(root + file) })
      }
    },
  }],
})
