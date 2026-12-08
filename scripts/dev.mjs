import { context } from 'esbuild'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'
import { resolve } from 'node:path'
import electronPath from 'electron'

const root = resolve(import.meta.dirname, '..')
const server = await createServer({
  configFile: resolve(root, 'vite.config.ts'),
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
})
await server.listen()
const url = `http://127.0.0.1:5199`
console.log('[dev] renderer', url)

let child = null
let building = false
let restartQueued = false

async function start() {
  if (child) {
    child.removeAllListeners('exit')
    child.kill()
    child = null
  }
  child = spawn(electronPath, [root], {
    env: { ...process.env, VITE_DEV_SERVER_URL: url, NODE_ENV: 'development' },
    stdio: 'inherit',
  })
  child.on('exit', () => {
    if (!building) {
      server.close()
      process.exit(0)
    }
  })
}

const mainCtx = await context({
  entryPoints: [resolve(root, 'src/main/index.ts'), resolve(root, 'src/preload/index.ts')],
  outdir: resolve(root, 'dist'),
  outbase: resolve(root, 'src'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'warning',
  define: {
    'process.env.NODE_ENV': JSON.stringify('development'),
    'process.env.RIPTIDE_MS_CLIENT_ID': JSON.stringify(process.env.RIPTIDE_MS_CLIENT_ID ?? ''),
  },
  plugins: [
    {
      name: 'restart',
      setup(b) {
        let first = true
        b.onEnd((result) => {
          if (result.errors.length) return
          if (first) {
            first = false
            start()
            return
          }
          building = true
          restartQueued = true
          setTimeout(() => {
            building = false
            if (restartQueued) {
              restartQueued = false
              start()
            }
          }, 150)
        })
      },
    },
  ],
})
await mainCtx.watch()

process.on('SIGINT', () => {
  child?.kill()
  server.close()
  process.exit(0)
})
