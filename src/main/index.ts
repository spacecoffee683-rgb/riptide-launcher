import { app, BrowserWindow, net, protocol, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve as resolvePath } from 'node:path'
import { pathToFileURL } from 'node:url'
import { store } from './core/store'
import { currentHandlers, ensureInitialGameRoots, registerIpc, setMainWindow, emit } from './ipc'
import { dataDir } from './core/paths'
import { loadInstances } from './core/instances'
import { listRunning, killGame } from './core/launcher'

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
const capturePath = process.env.TIDE_CAPTURE

app.setName('Riptide')
// 本地启动界面素材走自定义协议，避免 file:// 路径在渲染进程中的限制
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tide-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, bypassCSP: true },
  },
])
// 开场视频需要有声音的自动播放，Electron 默认可能拦截
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// Chromium 的缓存放到独立子目录，避免和配置/实例混在一起
const chromiumData = join(app.getPath('appData'), 'Riptide', 'chromium')
mkdirSync(chromiumData, { recursive: true })
app.setPath('userData', chromiumData)
if (process.platform === 'win32') {
  app.setAppUserModelId('com.riptide.launcher')
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
}

let win: BrowserWindow | null = null
let saveTimer: NodeJS.Timeout | null = null

function persistWindowState(): void {
  if (!win || win.isDestroyed() || win.isMaximized() || win.isFullScreen()) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return
    const [width, height] = win.getSize()
    store.update({ width: Math.max(1040, width), height: Math.max(660, height) })
  }, 400)
}

async function createWindow(): Promise<void> {
  const settings = store.load()
  const iconPath = join(__dirname, '../assets/icon.png')
  win = new BrowserWindow({
    width: settings.width || 1280,
    height: settings.height || 780,
    minWidth: 1040,
    minHeight: 660,
    show: false,
    frame: false,
    backgroundColor: '#0a0e15',
    roundedCorners: true,
    autoHideMenuBar: true,
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
      webviewTag: true,
    },
  })
  setMainWindow(win)
  win.setMenuBarVisibility(false)

  win.once('ready-to-show', () => {
    win?.show()
    if (settings.width && settings.height) win?.center()
  })
  win.on('resize', persistWindowState)
  win.on('maximize', () => win?.webContents.send('tide:event', { type: 'window-state', payload: { maximized: true } }))
  win.on('unmaximize', () => win?.webContents.send('tide:event', { type: 'window-state', payload: { maximized: false } }))
  win.on('closed', () => {
    setMainWindow(null)
    win = null
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('console-message', (...args: unknown[]) => {
    const payload = args.slice(1).map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a)))
    console.log('[renderer]', payload.join(' | '))
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer] 进程异常', details)
  })

  if (isDev) {
    await win.loadURL(process.env.VITE_DEV_SERVER_URL!)
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    await win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  if (capturePath) {
    setTimeout(async () => {
      try {
        if (process.env.TIDE_EVAL) {
          const result = await win!.webContents.executeJavaScript(process.env.TIDE_EVAL)
          console.log('[eval]', typeof result === 'string' ? result : JSON.stringify(result))
          await new Promise((resolve) => setTimeout(resolve, 700))
        }
        const pages = (process.env.TIDE_CAPTURE_PAGES ?? '').split(',').filter(Boolean)
        const base = capturePath.replace(/\.png$/i, '')
        const NAV_KEYS = ['home', 'instances', 'downloads', 'content', 'discover', 'assistant', 'settings']
        const DETAIL_TABS: Record<string, number> = { changelog: 1, 'detail-files': 2, 'detail-shots': 3 }
        for (const name of pages) {
          if (name in DETAIL_TABS) {
            await win!.webContents.executeJavaScript(`document.querySelectorAll('.detail-page .tabs .tab')[${DETAIL_TABS[name]}]?.click()`)
            await new Promise((resolve) => setTimeout(resolve, 1800))
          } else {
            const index = NAV_KEYS.indexOf(name)
            if (index >= 0) {
              await win!.webContents.executeJavaScript(`document.querySelectorAll('.nav-item')[${index}]?.click()`)
              await new Promise((resolve) => setTimeout(resolve, 1800))
            } else if (name === 'instance') {
              await win!.webContents.executeJavaScript(
                `(() => { const st = window.__TIDE_STORE__.getState(); if (st.page !== 'instance' || !st.selectedInstanceId) st.openInstance(st.selectedInstanceId ?? st.instances[0]?.id); })()`,
              )
              await new Promise((resolve) => setTimeout(resolve, 2400))
            }
          }
          const image = await win!.webContents.capturePage()
          writeFileSync(`${base}-${name}.png`, image.toPNG())
          console.log('[capture]', `${base}-${name}.png`)
        }
        if (!pages.length) {
          win?.show()
          win?.focus()
          await new Promise((resolve) => setTimeout(resolve, 300))
          const image = await win!.webContents.capturePage()
          writeFileSync(capturePath, image.toPNG())
          console.log('[capture] saved to', capturePath)
        }
      } catch (err) {
        console.error('[capture] failed', err)
      }
      app.exit(0)
    }, 2600)
  }
}

function runLaunchTest(): void {
  const action = process.env.TIDE_TEST_ACTION ?? (process.env.TIDE_TEST_LAUNCH ? 'launch' : '')
  if (!action) return
  const selector = process.env.TIDE_TEST_LAUNCH ?? ''
  const seconds = Number(process.env.TIDE_TEST_SECONDS ?? 60)
  const outPath = process.env.TIDE_TEST_OUT ?? join(dataDir(), 'test-result.json')
  const handlers = currentHandlers() as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>

  setTimeout(async () => {
    try {
      if (action === 'install') {
        const [loader, mcVersion, loaderVersion] = (process.env.TIDE_TEST_SPEC ?? 'fabric:1.21.4:0.16.9').split(':')
        let gameRootId: string | undefined
        if (process.env.TIDE_TEST_ROOT) {
          const added = (await handlers['gameRoot.add'](process.env.TIDE_TEST_ROOT)) as { root: { id: string; path: string } }
          await handlers['gameRoot.select'](added.root.id)
          gameRootId = added.root.id
          console.log('[test] 游戏目录', added.root.path)
        }
        console.log('[test] 安装加载器', loader, mcVersion, loaderVersion)
        const result = await handlers['versions.installLoader']({
          mcVersion,
          loader,
          loaderVersion,
          gameRootId,
          instanceName: process.env.TIDE_TEST_NAME ?? `${mcVersion}-${loader}`,
        })
        writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8')
        console.log('[test] 安装完成', JSON.stringify(result))
        setTimeout(() => app.exit(0), 1500)
        return
      }

      if (action === 'install-vanilla') {
        const versionId = process.env.TIDE_TEST_SPEC ?? '1.12.2'
        const rootPath = process.env.TIDE_TEST_ROOT
        if (rootPath) {
          const added = (await handlers['gameRoot.add'](rootPath)) as { root: { id: string; path: string } }
          await handlers['gameRoot.select'](added.root.id)
          console.log('[test] 游戏目录', added.root.path)
        }
        console.log('[test] 安装原版', versionId)
        const result = await handlers['versions.install']({ versionId, instanceName: `${versionId}-test` })
        writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8')
        console.log('[test] 安装完成', JSON.stringify(result))
        setTimeout(() => app.exit(0), 1500)
        return
      }

      const instances = loadInstances()
      const instance = instances.find((i) => i.id === selector) ?? instances.find((i) => i.versionId === selector)
      if (!instance) {
        console.error('[test] 找不到实例', selector)
        app.exit(2)
        return
      }
      console.log('[test] 准备启动', instance.versionId, instance.gameDir)
      const result = (await handlers['launch'](instance.id)) as { pid: number; command: string }
      console.log('[test] 已启动 pid=', result.pid)
      console.log('[test] 命令行:', result.command.slice(0, 600))
      setTimeout(async () => {
        try {
          const running = listRunning()
          const logDir = join(dataDir(), 'logs')
          const files = existsSync(logDir)
            ? readdirSync(logDir)
                .filter((f) => f.startsWith('game-'))
                .sort()
            : []
          const latest = files[files.length - 1]
          const text = latest ? readFileSync(join(logDir, latest), 'utf8').slice(-12000) : ''
          const analysis = await handlers['logs.analyze'](instance.id)
          writeFileSync(
            outPath,
            JSON.stringify({ running, analysis, logFile: latest, logTail: text.slice(-6000) }, null, 2),
            'utf8',
          )
          console.log('[test] 运行中实例数:', running.length, '分析:', (analysis as { title: string }).title)
          if (running.length) {
            killGame(instance.id)
            setTimeout(() => app.exit(0), 2000)
          } else {
            app.exit(1)
          }
        } catch (err) {
          console.error('[test] 收集结果失败', err)
          app.exit(1)
        }
      }, seconds * 1000)
    } catch (err) {
      console.error('[test] 执行失败', err)
      writeFileSync(outPath, JSON.stringify({ error: String(err) }, null, 2), 'utf8')
      app.exit(1)
    }
  }, 2500)
}

app.whenReady().then(async () => {
  try {
    protocol.handle('tide-media', async (request) => {
      try {
        const url = new URL(request.url)
        const target = decodeURIComponent(url.pathname.replace(/^\//, ''))
        const bootDir = resolvePath(join(dataDir(), 'boot'))
        const resolved = resolvePath(target)
        if (!resolved.startsWith(bootDir)) return new Response('forbidden', { status: 403 })
        const response = await net.fetch(pathToFileURL(resolved).toString())
        const headers = new Headers(response.headers)
        headers.set('Access-Control-Allow-Origin', '*')
        headers.set('Cache-Control', 'no-cache')
        return new Response(response.body, { status: response.status, headers })
      } catch {
        return new Response('bad request', { status: 400 })
      }
    })
    store.load()
    registerIpc()
    await ensureInitialGameRoots()
    await createWindow()
    setTimeout(() => emit({ type: 'instances' }), 300)
    setTimeout(() => emit({ type: 'settings', payload: store.get() }), 320)
    runLaunchTest()
  } catch (err) {
    console.error('[main] 启动失败', err)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('before-quit', () => {
  store.flush()
})

process.on('uncaughtException', (err) => {
  console.error('[uncaught]', err)
})

console.log('[Riptide] data dir:', dataDir())
