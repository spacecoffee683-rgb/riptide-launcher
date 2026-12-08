import { useEffect, useState } from 'react'
import {
  Home,
  Layers,
  DownloadCloud,
  Package,
  Compass,
  Bot,
  Settings,
  Play,
  LogIn,
  BadgeCheck,
  Cloud,
} from 'lucide-react'
import { useApp, type PageKey } from '../store'
import { api } from '../lib/bridge'
import { SkinHead } from './SkinHead'
import { AccountDialog } from './AccountDialog'

interface NavItem {
  key: PageKey
  label: string
  icon: typeof Home
  match?: PageKey[]
}

const GAME_NAV: NavItem[] = [
  { key: 'home', label: '主页', icon: Home },
  { key: 'instances', label: '实例', icon: Layers, match: ['instances', 'instance'] },
  { key: 'downloads', label: '下载', icon: DownloadCloud },
  { key: 'content', label: '资源', icon: Package },
]

const TOOL_NAV: NavItem[] = [
  { key: 'discover', label: '发现', icon: Compass },
  { key: 'assistant', label: 'AI 助手', icon: Bot },
]

export function Sidebar() {
  const page = useApp((s) => s.page)
  const setPage = useApp((s) => s.setPage)
  const instances = useApp((s) => s.instances)
  const selectedId = useApp((s) => s.selectedInstanceId)
  const launch = useApp((s) => s.launch)
  const gameStates = useApp((s) => s.gameStates)
  const settings = useApp((s) => s.settings)
  const selected = instances.find((i) => i.id === selectedId) ?? instances[0] ?? null
  const account = settings.accounts.find((a) => a.id === settings.selectedAccountId) ?? settings.accounts[0] ?? null
  const [accountOpen, setAccountOpen] = useState(false)
  const [skin, setSkin] = useState<string | null>(null)
  const running = selected ? gameStates[selected.id]?.state === 'running' || gameStates[selected.id]?.state === 'starting' : false

  useEffect(() => {
    let cancelled = false
    if (!account) {
      setSkin(null)
      return
    }
    api
      .invoke('account.skinData', account.id)
      .then((data) => {
        if (!cancelled) setSkin(data)
      })
      .catch(() => setSkin(null))
    return () => {
      cancelled = true
    }
  }, [account?.id, account?.name])

  const accountType = account ? { offline: '离线登录', authlib: '外置登录', microsoft: '微软账号' }[account.type] : '未登录'

  const isActive = (item: NavItem): boolean => (item.match ? item.match.includes(page) : page === item.key)

  const renderItem = (item: NavItem) => {
    const Icon = item.icon
    return (
      <button key={item.key} className={`nav-item ${isActive(item) ? 'active' : ''}`} onClick={() => setPage(item.key)}>
        <span className="nav-icon">
          <Icon size={18} strokeWidth={2.1} />
        </span>
        <span>{item.label}</span>
        {item.key === 'instances' && instances.length > 0 && <span className="nav-badge">{instances.length}</span>}
      </button>
    )
  }

  return (
    <aside className="sidebar">
      <nav className="nav">
        <div className="nav-label">游戏</div>
        {GAME_NAV.map(renderItem)}
        <div className="nav-label">工具</div>
        {TOOL_NAV.map(renderItem)}
        <div className="nav-spacer" />
        <button className={`nav-item ${page === 'settings' ? 'active' : ''}`} onClick={() => setPage('settings')}>
          <span className="nav-icon">
            <Settings size={18} strokeWidth={2.1} />
          </span>
          <span>设置</span>
        </button>
      </nav>

      <div className="sidebar-foot">
        <button className="account-card" onClick={() => setAccountOpen(true)}>
          <div className="avatar">
            {account ? (
              skin ? (
                <SkinHead dataUrl={skin} size={36} />
              ) : account.type === 'microsoft' ? (
                <Cloud size={18} />
              ) : account.type === 'authlib' ? (
                <BadgeCheck size={18} />
              ) : (
                account.name.slice(0, 1).toUpperCase()
              )
            ) : (
              <LogIn size={17} />
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="account-name ellipsis">{account?.name ?? '点击登录'}</div>
            <div className="account-type ellipsis">{accountType}</div>
          </div>
          {account && <span className="status-dot" />}
        </button>

        <button
          className="btn primary"
          style={{ height: 42, width: '100%' }}
          disabled={!selected || running}
          onClick={() => {
            if (!selected) {
              setPage('instances')
              return
            }
            void launch(selected.id)
          }}
        >
          <Play size={15} fill="currentColor" />
          <span className="ellipsis" style={{ maxWidth: 130 }}>
            {running ? '游戏运行中' : selected ? `启动 ${selected.name}` : '创建实例'}
          </span>
        </button>
        <div className="side-version">Riptide · Minecraft Java</div>
      </div>

      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} />
    </aside>
  )
}
