import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  publicDir: resolve(__dirname, 'public'),
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome128',
    assetsInlineLimit: 8192,
  },
  server: {
    port: 5199,
    strictPort: true,
    host: '127.0.0.1',
  },
  esbuild: {
    jsx: 'automatic',
  },
})
