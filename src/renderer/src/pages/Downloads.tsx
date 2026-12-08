import { useEffect, useMemo, useState } from 'react'
import { Boxes, DownloadCloud, HardDrive, Loader2, RefreshCw, Search, Server, Sparkles, Zap } from 'lucide-react'
import type { LoaderBuild, LoaderType, RemoteVersion } from '../../../shared/types'
import { api } from '../lib/bridge'
import { useActiveGameRoot, useApp } from '../store'
import { formatDate, loaderLabel, versionTypeLabel } from '../lib/format'
import { Field, SegTabs, Select } from '../components/ui'

let remoteCache: RemoteVersion[] | null = null

const LOADER_CARDS: { type: LoaderType; name: string; desc: string; accent: string }[] = [
  { type: 'fabric', name: 'Fabric', desc: '轻量、更新快的模组加载器，适合绝大多数模组包。', accent: '#dbb69a' },
  { type: 'quilt', name: 'Quilt', desc: 'Fabric 的社区分支，兼容大部分 Fabric 模组。', accent: '#c084fc' },
  { type: 'forge', name: 'Forge', desc: '生态庞大，许多老牌整合包与模组的基础。', accent: '#f59e0b' },
  { type: 'neoforge', name: 'NeoForge', desc: 'Forge 的现代分支，1.20.2+ 新整合包常用。', accent: '#34d399' },
]

export function DownloadsPage() {
  const settings = useApp((s) => s.settings)
  const toast = useApp((s) => s.toast)
  const refreshInstances = useApp((s) => s.refreshInstances)
  const root = useActiveGameRoot()
  const [tab, setTab] = useState<'game' | 'loader'>('game')
  const [versions, setVersions] = useState<RemoteVersion[]>(remoteCache ?? [])
  const [loading, setLoading] = useState(!remoteCache)
  const [filter, setFilter] = useState<'release' | 'snapshot' | 'all'>('release')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [limit, setLimit] = useState(100)
  const [installing, setInstalling] = useState<string | null>(null)

  useEffect(() => {
    if (remoteCache?.length) return
    let cancelled = false
    setLoading(true)
    api
      .invoke('versions.remote')
      .then((list) => {
        if (cancelled) return
        remoteCache = list
        setVersions(list)
        setSelected((prev) => prev ?? list[0]?.id ?? null)
      })
      .catch((err) => toast('error', `获取版本列表失败：${String((err as Error)?.message ?? err)}`))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [toast])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return versions.filter((v) => {
      if (filter === 'release' && v.type !== 'release') return false
      if (filter === 'snapshot' && v.type === 'release') return false
      if (!q) return true
      return v.id.toLowerCase().includes(q)
    })
  }, [versions, filter, query])

  const detail = versions.find((v) => v.id === selected) ?? filtered[0] ?? null

  useEffect(() => {
    if (!filtered.length) return
    if (!selected || !filtered.some((v) => v.id === selected)) setSelected(filtered[0].id)
  }, [filtered, selected])

  const refresh = async (): Promise<void> => {
    setLoading(true)
    try {
      const list = await api.invoke('versions.remote', true)
      remoteCache = list
      setVersions(list)
      toast('success', '版本列表已更新')
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    } finally {
      setLoading(false)
    }
  }

  const install = async (version: RemoteVersion): Promise<void> => {
    if (installing) return
    setInstalling(version.id)
    try {
      await api.invoke('versions.install', { versionId: version.id, gameRootId: root?.id })
      await refreshInstances()
      toast('success', `${version.id} 安装完成，已创建实例`)
    } catch (err) {
      toast('error', `安装失败：${String((err as Error)?.message ?? err)}`)
    } finally {
      setInstalling(null)
    }
  }

  return (
    <div className="page fade-up">
      <div className="page-head">
        <div>
          <div className="page-title">下载</div>
          <div className="page-sub">
            目标目录：{root?.name ?? '未选择'} · 下载源 {settings.downloadSource === 'bmclapi' ? 'BMCLAPI 镜像' : settings.downloadSource === 'official' ? 'Mojang 官方' : '自定义'}
          </div>
        </div>
        <div className="page-actions">
          <SegTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'game', label: '游戏版本', icon: <Boxes size={13} /> },
              { value: 'loader', label: '模组加载器', icon: <Zap size={13} /> },
            ]}
          />
        </div>
      </div>

      {tab === 'game' ? (
        <>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 220, maxWidth: 380 }}>
              <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
              <input className="input" style={{ paddingLeft: 34 }} placeholder="搜索版本号，例如 1.21.4" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <SegTabs
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'release', label: '正式版' },
                { value: 'snapshot', label: '快照' },
                { value: 'all', label: '全部' },
              ]}
            />
            <button className="btn icon" onClick={() => void refresh()} title="刷新版本列表">
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
            </button>
          </div>

          <div className="download-layout">
            <div className="panel ver-list">
              {loading && versions.length === 0 && (
                <div style={{ padding: 20 }}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="skeleton" style={{ height: 38, marginBottom: 8 }} />
                  ))}
                </div>
              )}
              {filtered.slice(0, limit).map((version) => (
                <div key={version.id} className={`ver-row ${detail?.id === version.id ? 'active' : ''}`} onClick={() => setSelected(version.id)}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ver-id ellipsis">{version.id}</div>
                    <div className="ver-date">{formatDate(version.releaseTime)}</div>
                  </div>
                  <span className={`chip sm ${version.type === 'release' ? 'green' : version.type === 'snapshot' ? 'orange' : 'purple'}`}>{versionTypeLabel(version.type)}</span>
                  {installing === version.id && <Loader2 size={14} className="spin" style={{ color: 'var(--accent)' }} />}
                </div>
              ))}
              {filtered.length > limit && (
                <button className="btn ghost" style={{ margin: 8 }} onClick={() => setLimit((v) => v + 120)}>
                  加载更多（{filtered.length - limit}）
                </button>
              )}
              {!loading && filtered.length === 0 && <div className="empty">没有匹配的版本</div>}
            </div>

            <aside className="panel detail-panel">
              {detail ? (
                <>
                  <div>
                    <div className="page-sub">Minecraft</div>
                    <div className="detail-ver gradient-text">{detail.id}</div>
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <span className={`chip ${detail.type === 'release' ? 'green' : 'orange'}`}>{versionTypeLabel(detail.type)}</span>
                    <span className="chip">{formatDate(detail.releaseTime)}</span>
                  </div>
                  <div className="col" style={{ gap: 8 }}>
                    <div className="info-line">
                      <span className="info-key">安装位置</span>
                      <span className="info-val ellipsis" style={{ maxWidth: 160 }} title={root?.path}>
                        {root?.path ?? '—'}
                      </span>
                    </div>
                    <div className="info-line">
                      <span className="info-key">资源文件</span>
                      <span className="info-val">自动下载并校验</span>
                    </div>
                    <div className="info-line">
                      <span className="info-key">实例</span>
                      <span className="info-val">安装后自动创建</span>
                    </div>
                  </div>
                  <button className="btn primary" disabled={Boolean(installing)} onClick={() => void install(detail)}>
                    {installing === detail.id ? <Loader2 size={16} className="spin" /> : <DownloadCloud size={16} />}
                    {installing === detail.id ? '正在安装…' : '安装此版本'}
                  </button>
                  <div className="hint">大版本首次安装需要下载约 200–700 MB 的资源文件，速度取决于镜像与网络。</div>
                </>
              ) : (
                <div className="empty">选择左侧版本查看详情</div>
              )}
            </aside>
          </div>
        </>
      ) : (
        <LoaderTab
          versions={versions}
          onInstalled={async () => {
            await refreshInstances()
            toast('success', '加载器安装完成，已创建实例')
          }}
        />
      )}
    </div>
  )
}

function LoaderTab({ versions, onInstalled }: { versions: RemoteVersion[]; onInstalled: () => Promise<void> }) {
  const toast = useApp((s) => s.toast)
  const root = useActiveGameRoot()
  const [type, setType] = useState<LoaderType>('fabric')
  const [mcVersion, setMcVersion] = useState<string | null>(null)
  const [builds, setBuilds] = useState<LoaderBuild[]>([])
  const [buildVersion, setBuildVersion] = useState<string | null>(null)
  const [loadingBuilds, setLoadingBuilds] = useState(false)
  const [installingType, setInstallingType] = useState<'loader' | 'game' | null>(null)

  const mcOptions = useMemo(() => {
    const releases = versions.filter((v) => v.type === 'release').slice(0, 80)
    return (releases.length ? releases : versions.slice(0, 80)).map((v) => ({ value: v.id, label: v.id }))
  }, [versions])

  useEffect(() => {
    if (!mcVersion && mcOptions.length) setMcVersion(mcOptions[0].value)
  }, [mcOptions, mcVersion])

  useEffect(() => {
    if (!mcVersion) return
    let cancelled = false
    setLoadingBuilds(true)
    setBuilds([])
    setBuildVersion(null)
    api
      .invoke('versions.loaderBuilds', type, mcVersion)
      .then((list) => {
        if (cancelled) return
        setBuilds(list)
        setBuildVersion(list[0]?.version ?? null)
      })
      .catch((err) => toast('error', `获取加载器版本失败：${String((err as Error)?.message ?? err)}`))
      .finally(() => !cancelled && setLoadingBuilds(false))
    return () => {
      cancelled = true
    }
  }, [type, mcVersion, toast])

  const installLoader = async (): Promise<void> => {
    if (!mcVersion || !buildVersion) return
    setInstallingType('loader')
    try {
      await api.invoke('versions.installLoader', { mcVersion, loader: type, loaderVersion: buildVersion, gameRootId: root?.id })
      await onInstalled()
    } catch (err) {
      toast('error', `安装失败：${String((err as Error)?.message ?? err)}`)
    } finally {
      setInstallingType(null)
    }
  }

  const installVanillaOnly = async (): Promise<void> => {
    if (!mcVersion) return
    setInstallingType('game')
    try {
      await api.invoke('versions.install', { versionId: mcVersion, gameRootId: root?.id })
      await onInstalled()
    } catch (err) {
      toast('error', `安装失败：${String((err as Error)?.message ?? err)}`)
    } finally {
      setInstallingType(null)
    }
  }

  const experimental = type === 'forge' || type === 'neoforge'

  return (
    <div className="download-layout">
      <div className="panel pad">
        <div className="section-title" style={{ marginBottom: 10 }}>选择加载器</div>
        <div className="source-grid">
          {LOADER_CARDS.map((card) => (
            <button key={card.type} className={`source-card ${type === card.type ? 'active' : ''}`} onClick={() => setType(card.type)}>
              <div className="source-title" style={{ color: card.accent }}>
                <Zap size={14} /> {card.name}
              </div>
              <div className="source-desc">{card.desc}</div>
            </button>
          ))}
        </div>

        <div className="row" style={{ gap: 12, marginTop: 18, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 200px' }}>
            <Field label="Minecraft 版本">
              <Select value={mcVersion} options={mcOptions} onChange={setMcVersion} placeholder="选择游戏版本" />
            </Field>
          </div>
          <div style={{ flex: '1 1 220px' }}>
            <Field label={`${loaderLabel(type)} 版本`}>
              <Select
                value={buildVersion}
                options={builds.map((b) => ({ value: b.version, label: b.version, hint: b.stable ? '稳定' : '' }))}
                onChange={setBuildVersion}
                placeholder={loadingBuilds ? '加载中…' : '选择加载器版本'}
              />
            </Field>
          </div>
          {experimental && (
            <div style={{ flex: '1 1 240px' }}>
              <Field label="提示">
                <div className="hint">
                  Forge / NeoForge 通过官方安装器完成，需要联网下载安装依赖，部分镜像环境下可能失败。
                </div>
              </Field>
            </div>
          )}
        </div>

        <div className="row" style={{ gap: 10, marginTop: 16 }}>
          <button className="btn primary" disabled={!mcVersion || !buildVersion || Boolean(installingType)} onClick={() => void installLoader()}>
            {installingType === 'loader' ? <Loader2 size={16} className="spin" /> : <DownloadCloud size={16} />}
            安装 {loaderLabel(type)} {buildVersion ?? ''}
          </button>
          <button className="btn" disabled={!mcVersion || Boolean(installingType)} onClick={() => void installVanillaOnly()}>
            {installingType === 'game' ? <Loader2 size={16} className="spin" /> : <Boxes size={16} />}
            只安装原版 {mcVersion ?? ''}
          </button>
        </div>

        <div className="panel soft" style={{ marginTop: 16, padding: 13, borderRadius: 12, fontSize: 11.5, lineHeight: 1.7 }}>
          <div className="row" style={{ gap: 8, marginBottom: 4 }}>
            <Server size={13} className="dim" /> 安装说明
          </div>
          <div className="hint">
            1. 若所选游戏版本尚未安装，启动器会先自动下载原版（含资源文件）。<br />
            2. 加载器依赖会通过镜像自动下载，完成后自动创建独立的实例。<br />
            3. 安装完成后可在「实例」页直接启动，或继续在「模组」页安装模组。
          </div>
        </div>
      </div>

      <aside className="panel detail-panel">
        <div className="page-sub">当前配置</div>
        <div className="detail-ver" style={{ fontSize: 22 }}>
          {loaderLabel(type)}
        </div>
        <div className="col" style={{ gap: 8 }}>
          <div className="info-line">
            <span className="info-key">游戏版本</span>
            <span className="info-val">{mcVersion ?? '—'}</span>
          </div>
          <div className="info-line">
            <span className="info-key">加载器版本</span>
            <span className="info-val">{buildVersion ?? '—'}</span>
          </div>
          <div className="info-line">
            <span className="info-key">可选版本</span>
            <span className="info-val">{builds.length}</span>
          </div>
          <div className="info-line">
            <span className="info-key">安装目录</span>
            <span className="info-val ellipsis" style={{ maxWidth: 150 }} title={root?.path}>
              {root?.name ?? '—'}
            </span>
          </div>
        </div>
        <div className="hint row" style={{ gap: 6 }}>
          <Sparkles size={13} /> 推荐 Fabric：兼容性好、启动快，适合绝大多数模组。
        </div>
        <div className="hint row" style={{ gap: 6 }}>
          <HardDrive size={13} /> 安装后会自动创建隔离实例。
        </div>
      </aside>
    </div>
  )
}
