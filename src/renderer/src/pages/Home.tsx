import { useMemo } from 'react'
import {
  ArrowRight,
  Clock,
  Cpu,
  DownloadCloud,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Layers,
  Package,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Settings as SettingsIcon,
  Sparkles,
  User,
  Zap,
} from 'lucide-react'
import { api } from '../lib/bridge'
import { useApp, useActiveGameRoot, useSelectedInstance } from '../store'
import { formatDuration, formatNumber, greeting, loaderLabel, memoryLabel, relativeTime, shortVersion, versionTypeLabel } from '../lib/format'
import { Select } from '../components/ui'

export function HomePage() {
  const instances = useApp((s) => s.instances)
  const settings = useApp((s) => s.settings)
  const system = useApp((s) => s.system)
  const stats = useApp((s) => s.stats)
  const selectedId = useApp((s) => s.selectedInstanceId)
  const selectInstance = useApp((s) => s.selectInstance)
  const launch = useApp((s) => s.launch)
  const setPage = useApp((s) => s.setPage)
  const toast = useApp((s) => s.toast)
  const refreshInstances = useApp((s) => s.refreshInstances)
  const gameStates = useApp((s) => s.gameStates)
  const instance = useSelectedInstance()
  const root = useActiveGameRoot()
  const account = settings.accounts.find((a) => a.id === settings.selectedAccountId) ?? settings.accounts[0] ?? null
  const running = instance ? gameStates[instance.id]?.state === 'running' || gameStates[instance.id]?.state === 'starting' : false

  const instanceOptions = useMemo(
    () => instances.map((i) => ({ value: i.id, label: i.name, hint: `${loaderLabel(i.loader?.type)} ${i.mcVersion ?? ''}`.trim() })),
    [instances],
  )

  const recent = useMemo(() => {
    const played = [...instances]
      .filter((i) => i.lastPlayedAt)
      .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
      .slice(0, 5)
    if (played.length) return played
    return [...instances].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 4)
  }, [instances])

  const importRoot = async (): Promise<void> => {
    try {
      const path = await api.invoke('gameRoot.pick')
      if (!path) return
      const result = await api.invoke('gameRoot.add', path)
      await refreshInstances()
      toast('success', `已导入 ${result.versions} 个版本，新增 ${result.addedInstances} 个实例`)
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    }
  }

  return (
    <div className="page fade-up">
      <section className="panel hero">
        <div className="hero-main">
          <div className="hero-eyebrow row" style={{ gap: 8 }}>
            <Sparkles size={13} />
            {greeting()}
            {account ? `，${account.name}` : '，冒险者'}
          </div>
          <h1 className="hero-title">
            {instance ? (
              <span>
                {instance.name}
                <span className="gradient-text">.</span>
              </span>
            ) : (
              <span>
                准备好开始
                <span className="gradient-text">冒险</span>了吗？
              </span>
            )}
          </h1>
          <div className="hero-meta">
            {instance ? (
              <>
                <span className="chip accent">{loaderLabel(instance.loader?.type)}</span>
                <span className="chip">Minecraft {instance.mcVersion || instance.versionName}</span>
                <span className="chip">{instance.modCount} 个模组</span>
                <span className="chip">{memoryLabel(instance.memoryMb ?? settings.memoryMb)} 内存</span>
                {instance.lastPlayedAt && <span className="chip">上次 {relativeTime(instance.lastPlayedAt)}</span>}
              </>
            ) : (
              <>
                <span className="chip accent">未选择实例</span>
                <span className="chip">Java 已就绪</span>
                <span className="chip">下载源 {settings.downloadSource === 'bmclapi' ? 'BMCLAPI' : settings.downloadSource === 'official' ? '官方' : '自定义'}</span>
              </>
            )}
          </div>
          <div className="hero-actions">
            <Select
              value={instance?.id ?? null}
              options={instanceOptions}
              onChange={selectInstance}
              placeholder={instances.length ? '选择实例' : '尚无实例'}
              className=""
            />
            <button
              className="launch-btn"
              disabled={!instance || running}
              onClick={() => {
                if (!instance) {
                  setPage('instances')
                  return
                }
                void launch(instance.id)
              }}
            >
              {running ? <RefreshCw size={18} className="spin" /> : <Play size={18} fill="currentColor" />}
              {running ? '游戏运行中' : instance ? '启动游戏' : '创建实例'}
            </button>
            <button className="btn icon" title="实例管理" onClick={() => setPage('instances')}>
              <Layers size={17} />
            </button>
          </div>
        </div>
        <div className="hero-orb" />
        <div className="hero-art">{shortVersion(instance?.mcVersion ?? instance?.versionName ?? 'RIPTIDE')}</div>
      </section>

      <div className="stat-grid">
        <div className="panel stat">
          <Clock size={20} className="stat-icon" />
          <div className="stat-value">{formatDuration(stats.totalPlayTimeMs)}</div>
          <div className="stat-label">总游戏时长</div>
        </div>
        <div className="panel stat">
          <Rocket size={20} className="stat-icon" />
          <div className="stat-value">{formatNumber(stats.totalLaunches)}</div>
          <div className="stat-label">累计启动次数</div>
        </div>
        <div className="panel stat">
          <LayerIcon />
          <div className="stat-value">{formatNumber(stats.instanceCount)}</div>
          <div className="stat-label">实例数量</div>
        </div>
        <div className="panel stat">
          <Package size={20} className="stat-icon" />
          <div className="stat-value">{formatNumber(stats.modCount)}</div>
          <div className="stat-label">已安装模组</div>
        </div>
      </div>

      <div className="home-grid">
        <section className="panel flush">
          <div className="panel-head">
            <div className="panel-title">
              <Clock size={15} className="dim" /> 最近游玩
            </div>
            <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setPage('instances')}>
              全部 <ArrowRight size={13} />
            </button>
          </div>
          <div style={{ padding: '12px 14px 14px' }}>
            {recent.length === 0 ? (
              <div className="empty" style={{ padding: '26px 10px' }}>
                <Gamepad2 size={26} />
                <div>还没有游玩记录</div>
                <div style={{ fontSize: 11.5 }}>从「下载」安装一个版本，然后启动游戏吧</div>
              </div>
            ) : (
              recent.map((item) => (
                <div
                  key={item.id}
                  className="recent-row"
                  style={{ ['--hue' as string]: item.colorSeed }}
                  onClick={() => {
                    selectInstance(item.id)
                    void launch(item.id)
                  }}
                >
                  <div className="recent-icon">{shortVersion(item.mcVersion || 'MC')}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700 }} className="ellipsis">
                      {item.name}
                    </div>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {loaderLabel(item.loader?.type)} · {item.modCount} 模组 · {item.lastPlayedAt ? relativeTime(item.lastPlayedAt) : '尚未启动'}
                    </div>
                  </div>
                  <span className="chip sm">{formatDuration(item.playTimeMs)}</span>
                  <Play size={14} className="dim" />
                </div>
              ))
            )}
          </div>
        </section>

        <div className="col" style={{ gap: 14 }}>
          <section className="panel pad">
            <div className="panel-title" style={{ marginBottom: 8 }}>
              <Cpu size={15} className="dim" /> 运行环境
            </div>
            <div className="info-line">
              <span className="info-key">游戏目录</span>
              <span className="info-val ellipsis" style={{ maxWidth: 190 }} title={root?.path}>
                {root?.path ?? '—'}
              </span>
            </div>
            <div className="info-line">
              <span className="info-key">Java</span>
              <span className="info-val">{settings.javaPath ? settings.javaPath.split(/[\\/]/).slice(-2).join('/') : '自动选择'}</span>
            </div>
            <div className="info-line">
              <span className="info-key">内存 / 处理器</span>
              <span className="info-val">
                {memoryLabel(settings.memoryMb)} · {system?.cpus ?? '—'} 核
              </span>
            </div>
            <div className="info-line">
              <span className="info-key">账号</span>
              <span className="info-val">
                {account ? `${account.name}（${{ offline: '离线', authlib: '外置', microsoft: '正版' }[account.type]}）` : '未登录'}
              </span>
            </div>
            <div className="info-line">
              <span className="info-key">磁盘可用</span>
              <span className="info-val">{system ? `${system.freeDiskGb} / ${system.totalDiskGb} GB` : '—'}</span>
            </div>
          </section>

          <section className="panel pad">
            <div className="panel-title" style={{ marginBottom: 10 }}>
              <Zap size={15} className="dim" /> 快捷操作
            </div>
            <div className="col" style={{ gap: 8 }}>
              <button className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => setPage('downloads')}>
                <DownloadCloud size={15} /> 下载游戏 / 模组加载器
              </button>
              <button className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => void importRoot()}>
                <HardDrive size={15} /> 导入已有 .minecraft 目录
              </button>
              <button className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => void api.invoke('system.openPath', root?.path ?? settings.dataDir ?? '')}>
                <FolderOpen size={15} /> 打开游戏文件夹
              </button>
              <button className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => setPage('settings')}>
                <SettingsIcon size={15} /> 启动器设置
              </button>
            </div>
          </section>

          {instances.length === 0 && (
            <section className="panel pad" style={{ borderColor: 'color-mix(in srgb, var(--accent) 32%, transparent)' }}>
              <div className="panel-title" style={{ marginBottom: 6 }}>
                <Plus size={15} /> 首次使用
              </div>
              <div className="hint" style={{ marginBottom: 10 }}>
                还没有任何实例。你可以下载一个新版本，或者导入本机已有的 .minecraft 目录（会自动识别版本与模组）。
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn primary sm" onClick={() => setPage('downloads')}>
                  <DownloadCloud size={14} /> 下载版本
                </button>
                <button className="btn sm" onClick={() => void importRoot()}>
                  <User size={14} /> 导入目录
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function LayerIcon() {
  return <Layers size={20} className="stat-icon" />
}
