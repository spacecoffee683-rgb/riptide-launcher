import { build } from 'esbuild'
import { rmSync, existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build as viteBuild } from 'vite'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  sourcemap: false,
  logLevel: 'warning',
  legalComments: 'none',
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    // 构建时注入微软登录 Client ID，例如：RIPTIDE_MS_CLIENT_ID=xxx npm run build
    'process.env.RIPTIDE_MS_CLIENT_ID': JSON.stringify(process.env.RIPTIDE_MS_CLIENT_ID ?? ''),
  },
}

console.log('[build] main + preload …')
await build({
  ...common,
  entryPoints: [resolve(root, 'src/main/index.ts')],
  outfile: resolve(dist, 'main/index.js'),
})
await build({
  ...common,
  entryPoints: [resolve(root, 'src/preload/index.ts')],
  outfile: resolve(dist, 'preload/index.js'),
})

console.log('[build] renderer …')
await viteBuild({ configFile: resolve(root, 'vite.config.ts'), logLevel: 'warn' })

// 应用资源
const assets = resolve(root, 'assets')
if (existsSync(assets)) {
  mkdirSync(resolve(dist, 'assets'), { recursive: true })
  for (const name of ['icon.png']) {
    const src = resolve(assets, name)
    if (existsSync(src)) copyFileSync(src, resolve(dist, 'assets', name))
  }
}

console.log('[build] done →', dist)
