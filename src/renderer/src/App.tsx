import { useEffect, useRef, useState } from 'react'
import { Waves, AlertTriangle } from 'lucide-react'
import { api } from './lib/bridge'
import { useApp } from './store'
import { BootScreen } from './components/BootScreen'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { Toasts } from './components/Toasts'
import { TaskMini } from './components/TaskMini'
import { LaunchDock } from './components/LaunchDock'
import { CrashDialog } from './components/CrashDialog'
import { HomePage } from './pages/Home'
import { InstancesPage } from './pages/Instances'
import { InstanceDetailPage } from './pages/InstanceDetail'
import { DownloadsPage } from './pages/Downloads'
import { ContentPage } from './pages/Content'
import { DiscoverPage } from './pages/Discover'
import { AssistantPage } from './pages/Assistant'
import { SettingsPage } from './pages/Settings'

function shiftHue(hex: string, deg: number): string {
  const match = hex.replace('#', '').match(/^([0-9a-f]{6})$/i)
  if (!match) return '#7c5cff'
  const value = parseInt(match[1], 16)
  const r = ((value >> 16) & 255) / 255
  const g = ((value >> 8) & 255) / 255
  const b = (value & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  const l = (max + min) / 2
  const d = max - min
  let s = 0
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1))
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
  }
  h = (h + deg + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [rr, gg, bb] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  const toHex = (n: number): string => Math.round((n + m) * 255).toString(16).padStart(2, '0')
  return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`
}

interface BootConfig {
  enabled: boolean
  path: string | null
  kind: 'image' | 'video' | null
  seconds: number
}

const BOOT_KEY = 'riptide.bootScreen'

function readBootCache(): BootConfig | null {
  try {
    const raw = localStorage.getItem(BOOT_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as BootConfig
    return value && typeof value.path === 'string' ? value : null
  } catch {
    return null
  }
}

const initialBoot = ((): BootConfig | null => {
  const cached = readBootCache()
  return cached?.enabled && cached.path && cached.kind ? cached : null
})()

export default function App() {
  const ready = useApp((s) => s.ready)
  const fatal = useApp((s) => s.fatal)
  const page = useApp((s) => s.page)
  const settings = useApp((s) => s.settings)
  const [boot, setBoot] = useState<BootConfig | null>(initialBoot)
  const bootShown = useRef(Boolean(initialBoot))

  useEffect(() => {
    const off = api.onEvent((event) => useApp.getState().handleEvent(event))
    void useApp.getState().init()
    return off
  }, [])

  useEffect(() => {
    const config: BootConfig = {
      enabled: settings.bootAnimation,
      path: settings.bootScreenPath,
      kind: settings.bootScreenKind,
      seconds: settings.bootScreenSeconds,
    }
    try {
      localStorage.setItem(BOOT_KEY, JSON.stringify(config))
    } catch {
      /* localStorage 不可用时忽略 */
    }
    if (fatal) {
      setBoot(null)
      return
    }
    if (!ready) return
    if (!config.enabled || !config.path || !config.kind) {
      setBoot(null)
      return
    }
    if (!bootShown.current) {
      bootShown.current = true
      setBoot(config)
      return
    }
    // 缓存中的素材和最新设置不一致时切换（例如刚换了图片/视频）
    setBoot((current) => {
      if (!current) return current
      if (current.path === config.path && current.kind === config.kind && current.seconds === config.seconds) return current
      return config
    })
  }, [ready, fatal, settings.bootAnimation, settings.bootScreenPath, settings.bootScreenKind, settings.bootScreenSeconds])

  const bootNode =
    boot && boot.path && boot.kind ? (
      <BootScreen
        key={`${boot.kind}:${boot.path}`}
        media={{ path: boot.path, kind: boot.kind, seconds: boot.seconds }}
        onDone={() => setBoot(null)}
      />
    ) : null

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const mode = settings.theme === 'system' ? (media.matches ? 'dark' : 'light') : settings.theme
      document.documentElement.dataset.theme = mode
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [settings.theme])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--accent', settings.accent)
    root.style.setProperty('--accent-2', shiftHue(settings.accent, 42))
    root.style.setProperty('--bg-blur', `${settings.backgroundBlur}px`)
    document.body.classList.toggle('reduced-motion', settings.reducedMotion)
  }, [settings.accent, settings.backgroundBlur, settings.reducedMotion])

  if (!ready) {
    return (
      <div className="app">
        <div className="bg-layer">
          <div className="bg-grad" />
          <div className="bg-blob b1" />
          <div className="bg-blob b2" />
        </div>
        <div style={{ position: 'relative', zIndex: 2, height: '100%', display: 'grid', placeItems: 'center' }}>
          <div className="col" style={{ alignItems: 'center', gap: 18 }}>
            <div className="brand-mark" style={{ width: 62, height: 62, borderRadius: 20, animation: 'spin 6s linear infinite' }}>
              <Waves size={30} strokeWidth={2.4} />
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '0.2em' }} className="gradient-text">
              RIPTIDE
            </div>
            <div className="hint">正在读取游戏目录与配置…</div>
          </div>
        </div>
        {bootNode}
      </div>
    )
  }

  if (fatal) {
    return (
      <div className="app">
        <div className="bg-layer">
          <div className="bg-grad" />
        </div>
        <div style={{ position: 'relative', zIndex: 2, height: '100%', display: 'grid', placeItems: 'center', padding: 40 }}>
          <div className="panel pad" style={{ maxWidth: 560, display: 'flex', gap: 14 }}>
            <AlertTriangle size={28} style={{ color: 'var(--warn)', flex: 'none' }} />
            <div>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>启动器初始化失败</div>
              <div className="hint">{fatal}</div>
            </div>
          </div>
        </div>
        {bootNode}
      </div>
    )
  }

  return (
    <div className="app">
      <div className="bg-layer">
        {settings.backgroundImage && <div className="bg-image" style={{ backgroundImage: `url(${settings.backgroundImage})` }} />}
        <div className="bg-grad" />
        <div className="bg-blob b1" />
        <div className="bg-blob b2" />
        <div className="bg-blob b3" />
      </div>

      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <main className="content">
          {page === 'home' && <HomePage />}
          {page === 'instances' && <InstancesPage />}
          {page === 'instance' && <InstanceDetailPage />}
          {page === 'downloads' && <DownloadsPage />}
          {page === 'content' && <ContentPage />}
          {page === 'discover' && <DiscoverPage />}
          {page === 'assistant' && <AssistantPage />}
          {page === 'settings' && <SettingsPage />}
        </main>
      </div>

      <TaskMini />
      <LaunchDock />
      <CrashDialog />
      <Toasts />
      {bootNode}
    </div>
  )
}
