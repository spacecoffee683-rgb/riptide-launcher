import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  Clock,
  Coffee,
  Cpu,
  FileArchive,
  FileJson,
  Folder,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  NotebookText,
  Play,
  Rocket,
  Save,
  Sparkles,
  X,
  Zap,
} from 'lucide-react'
import type { InstanceDetail, InstanceView, JavaInfo, LinkedFile } from '../../../shared/types'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { formatBytes, formatDate, formatDuration, loaderLabel, memoryLabel, relativeTime, versionTypeLabel } from '../lib/format'
import { Field, SegTabs, Select, Slider, Switch } from '../components/ui'

type Tab = 'overview' | 'changelog' | 'files' | 'screenshots'

export function InstanceDetailPage() {
  const instanceId = useApp((s) => s.selectedInstanceId)
  const instances = useApp((s) => s.instances)
  const setPage = useApp((s) => s.setPage)
  const toast = useApp((s) => s.toast)
  const refreshInstances = useApp((s) => s.refreshInstances)
  const launch = useApp((s) => s.launch)
  const gameStates = useApp((s) => s.gameStates)
  const javaList = useApp((s) => s.javaList) as JavaInfo[]
  const settings = useApp((s) => s.settings)
  const setCrash = useApp((s) => s.setCrash)
  const [detail, setDetail] = useState<InstanceDetail | null>(null)
  const [changelogLoading, setChangelogLoading] = useState(false)
  const [changelog, setChangelog] = useState<InstanceDetail['changelog']>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<Tab>('overview')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<{ name: string; dataUrl: string } | null>(null)

  const fallback = instances.find((i) => i.id === instanceId) ?? null
  const [name, setName] = useState('')
  const [memory, setMemory] = useState(settings.memoryMb)
  const [javaPath, setJavaPath] = useState('')
  const [jvmArgs, setJvmArgs] = useState('')
  const [gameArgs, setGameArgs] = useState('')
  const [width, setWidth] = useState(854)
  const [height, setHeight] = useState(480)
  const [pinned, setPinned] = useState(false)

  const load = async (): Promise<void> => {
    if (!instanceId) return
    setLoading(true)
    setError('')
    try {
      const data = await api.invoke('instances.detail', instanceId)
      setDetail(data)
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [instanceId])

  // 更新日志单独加载，避免拖慢详情页首屏
  useEffect(() => {
    const version = detail?.instance.mcVersion || detail?.instance.versionName
    if (!version) return
    let cancelled = false
    setChangelogLoading(true)
    setChangelog(null)
    api
      .invoke('versions.changelog', version)
      .then((data) => !cancelled && setChangelog(data))
      .catch(() => undefined)
      .finally(() => !cancelled && setChangelogLoading(false))
    return () => {
      cancelled = true
    }
  }, [detail?.instance.id, detail?.instance.mcVersion])

  const view: InstanceView | null = detail?.instance ?? fallback

  useEffect(() => {
    if (!view) return
    setName(view.name)
    setMemory(view.memoryMb ?? settings.memoryMb)
    setJavaPath(view.javaPath ?? '')
    setJvmArgs(view.jvmArgs ?? '')
    setGameArgs(view.gameArgs ?? '')
    setWidth(view.width ?? settings.width)
    setHeight(view.height ?? settings.height)
    setPinned(Boolean(view.pinned))
  }, [view?.id, view?.lastPlayedAt])

  const running = view ? gameStates[view.id]?.state === 'running' || gameStates[view.id]?.state === 'starting' : false

  const save = async (): Promise<void> => {
    if (!view) return
    setSaving(true)
    try {
      await api.invoke('instances.update', view.id, {
        name: name.trim() || view.name,
        memoryMb: memory,
        javaPath: javaPath || null,
        jvmArgs,
        gameArgs,
        width,
        height,
        pinned,
      })
      await api.invoke('instances.refreshVersion', view.id)
      await refreshInstances()
      await load()
      toast('success', '实例设置已保存')
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    } finally {
      setSaving(false)
    }
  }

  const javaOptions = useMemo(
    () => [{ value: '', label: '自动选择（按版本匹配）' }, ...javaList.map((j) => ({ value: j.path, label: `Java ${j.major} · ${j.vendor}`, hint: j.arch }))],
    [javaList],
  )

  if (!instanceId) {
    return (
      <div className="page fade-up">
        <div className="panel pad">
          <div className="empty">请先从实例列表选择一个实例</div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={() => setPage('instances')}>
              去实例列表
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page fade-up detail-page">
      <div className="row" style={{ gap: 8, padding: '0 2px' }}>
        <button className="btn ghost sm" onClick={() => setPage('instances')}>
          <ArrowLeft size={15} /> 返回实例
        </button>
        <div className="spacer" />
        <button className="btn ghost sm" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} 刷新信息
        </button>
      </div>

      {error && (
        <div className="panel pad" style={{ borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)' }}>
          <div className="panel-title" style={{ marginBottom: 6 }}>
            无法加载实例
          </div>
          <div className="hint">{error}</div>
        </div>
      )}

      {view && (
        <section className="panel detail-hero">
          <div className="detail-cover" style={{ ['--hue' as string]: view.colorSeed }}>
            {view.icon ? <img src={view.icon} alt="" /> : <span>{view.mcVersion || view.versionName}</span>}
          </div>
          <div className="detail-head">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <h1 className="detail-title">{view.name}</h1>
              <span className="chip accent">{loaderLabel(view.loader?.type)}</span>
              <span className="chip">Minecraft {view.mcVersion || view.versionName}</span>
              <span className="chip">{versionTypeLabel(view.versionType)}</span>
              {view.pinned && <span className="chip green">收藏</span>}
              {running && <span className="chip green">运行中</span>}
            </div>
            <div className="detail-sub">
              {formatDuration(view.playTimeMs)} · {view.launchCount} 次启动 · {view.modCount} 个模组 · {formatBytes(view.totalSizeMb * 1024 * 1024)}
              {view.lastPlayedAt ? ` · 上次 ${relativeTime(view.lastPlayedAt)}` : ''}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
              <button className="btn primary" disabled={running} onClick={() => void launch(view.id)}>
                <Play size={15} fill="currentColor" /> {running ? '运行中' : '启动游戏'}
              </button>
              <button className="btn" onClick={() => void api.invoke('system.openPath', detail?.versionDir ?? '')}>
                <FolderOpen size={15} /> 一键打开版本文件夹
              </button>
              <button className="btn" onClick={() => void api.invoke('system.openPath', detail?.gameDir ?? view.gameDir)}>
                <HardDrive size={15} /> 打开游戏目录
              </button>
              <button className="btn" onClick={() => void api.invoke('mods.openFolder', view.id)}>
                <Layers size={15} /> 模组文件夹
              </button>
              <button
                className="btn"
                onClick={async () => {
                  const analysis = await api.invoke('logs.analyze', view.id)
                  setCrash(analysis)
                }}
              >
                <NotebookText size={15} /> 崩溃分析
              </button>
            </div>
          </div>
        </section>
      )}

      {loading && !detail && (
        <section className="panel pad">
          <div className="row" style={{ justifyContent: 'center', padding: 30, gap: 10 }}>
            <Loader2 size={18} className="spin" />
            <span className="hint">正在读取实例文件与截图…</span>
          </div>
        </section>
      )}

      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <SegTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'overview', label: '概览与设置', icon: <Cpu size={13} /> },
            { value: 'changelog', label: '官方更新', icon: <Sparkles size={13} /> },
            { value: 'files', label: '文件', icon: <Folder size={13} /> },
            { value: 'screenshots', label: `截图${detail?.screenshots.length ? ` (${detail.screenshots.length})` : ''}`, icon: <ImageIcon size={13} /> },
          ]}
        />
      </div>

      {tab === 'overview' && view && detail && (
        <div className="col" style={{ gap: 14 }}>
          <div className="detail-grid">
            <section className="panel pad">
              <div className="panel-title" style={{ marginBottom: 10 }}>
                <Cpu size={15} className="dim" /> 运行信息
              </div>
              <InfoLine icon={<Layers size={13} />} label="加载器" value={`${loaderLabel(view.loader?.type)} ${view.loader?.version ?? ''}`.trim()} />
              <InfoLine icon={<Rocket size={13} />} label="游戏版本" value={`${view.mcVersion || view.versionName}（${versionTypeLabel(view.versionType)}）`} />
              <InfoLine icon={<Coffee size={13} />} label="Java" value={view.javaPath ? view.javaPath : '自动选择'} />
              <InfoLine icon={<Zap size={13} />} label="内存" value={memoryLabel(view.memoryMb ?? settings.memoryMb)} />
              <InfoLine icon={<Calendar size={13} />} label="创建时间" value={formatDate(view.createdAt, true)} />
              <InfoLine icon={<Clock size={13} />} label="上次启动" value={view.lastPlayedAt ? formatDate(view.lastPlayedAt, true) : '尚未启动'} />
              <InfoLine icon={<HardDrive size={13} />} label="游戏目录" value={detail.gameDir} mono />
              <InfoLine icon={<FolderOpen size={13} />} label="版本目录" value={detail.versionDir} mono />
              <InfoLine icon={<FileJson size={13} />} label="版本 JSON" value={detail.versionJsonPath ?? '—'} mono />
            </section>

            <section className="panel pad">
              <div className="panel-title" style={{ marginBottom: 10 }}>
                <Sparkles size={15} className="dim" /> 快速统计
              </div>
              <div className="detail-stats">
                <div className="detail-stat">
                  <span>{formatDuration(view.playTimeMs)}</span>
                  <small>总时长</small>
                </div>
                <div className="detail-stat">
                  <span>{view.launchCount}</span>
                  <small>启动次数</small>
                </div>
                <div className="detail-stat">
                  <span>{view.modCount}</span>
                  <small>模组</small>
                </div>
                <div className="detail-stat">
                  <span>{formatBytes(view.totalSizeMb * 1024 * 1024)}</span>
                  <small>占用空间</small>
                </div>
              </div>
              <div className="hint" style={{ marginTop: 14, lineHeight: 1.7 }}>
                该实例使用独立的游戏目录，模组、存档与配置互不干扰。修改内存或 Java 后点击下方保存即可生效。
              </div>
              <div className="row" style={{ gap: 8, marginTop: 14 }}>
                <button className="btn sm" onClick={() => setPage('content')}>
                  安装模组 / 资源 <ChevronRight size={13} />
                </button>
                <button
                  className="btn sm"
                  onClick={() => void api.invoke('system.openPath', `${detail.gameDir}\\logs`)}
                >
                  查看日志
                </button>
              </div>
            </section>
          </div>

          <section className="panel pad">
            <div className="panel-title" style={{ marginBottom: 14 }}>
              <Save size={15} className="dim" /> 实例设置
            </div>
            <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 260px' }}>
                <Field label="实例名称">
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
              </div>
              <div style={{ flex: '1 1 260px' }}>
                <Field label="Java 运行时">
                  <Select value={javaPath} options={javaOptions} onChange={setJavaPath} />
                </Field>
              </div>
            </div>
            <div className="row" style={{ gap: 24, flexWrap: 'wrap', marginTop: 16 }}>
              <div style={{ flex: '1 1 280px' }}>
                <div className="label" style={{ marginBottom: 8 }}>最大内存</div>
                <Slider value={memory} min={1024} max={32768} step={512} onChange={setMemory} format={memoryLabel} width={280} />
              </div>
              <div style={{ flex: '0 0 auto' }}>
                <div className="label" style={{ marginBottom: 8 }}>收藏置顶</div>
                <Switch checked={pinned} onChange={setPinned} />
              </div>
              <div style={{ flex: '0 0 auto' }}>
                <div className="label" style={{ marginBottom: 8 }}>窗口尺寸</div>
                <div className="row" style={{ gap: 6 }}>
                  <input className="input" style={{ width: 84 }} type="number" value={width} onChange={(e) => setWidth(Number(e.target.value))} />
                  <span className="muted">×</span>
                  <input className="input" style={{ width: 84 }} type="number" value={height} onChange={(e) => setHeight(Number(e.target.value))} />
                </div>
              </div>
            </div>
            <div className="row" style={{ gap: 16, marginTop: 16, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 320px' }}>
                <Field label="附加 JVM 参数" hint="例如 -XX:+UseZGC">
                  <textarea className="textarea" style={{ minHeight: 72 }} value={jvmArgs} onChange={(e) => setJvmArgs(e.target.value)} />
                </Field>
              </div>
              <div style={{ flex: '1 1 320px' }}>
                <Field label="附加游戏参数" hint="例如 --server 127.0.0.1 --port 25565">
                  <textarea className="textarea" style={{ minHeight: 72 }} value={gameArgs} onChange={(e) => setGameArgs(e.target.value)} />
                </Field>
              </div>
            </div>
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn primary" disabled={saving} onClick={() => void save()}>
                {saving ? <Loader2 size={15} className="spin" /> : <Save size={15} />} 保存设置
              </button>
            </div>
          </section>
        </div>
      )}

      {tab === 'changelog' && (
        <section className="panel pad changelog">
          {changelogLoading ? (
            <div className="row" style={{ justifyContent: 'center', padding: 40, gap: 10 }}>
              <Loader2 size={18} className="spin" />
              <span className="hint">正在获取 Mojang 官方更新日志…</span>
            </div>
          ) : changelog ? (
            <>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                <div className="panel-title" style={{ fontSize: 16 }}>
                  {changelog.title}
                </div>
                <span className="chip accent">{versionTypeLabel(changelog.type)}</span>
                <span className="chip">{formatDate(changelog.date)}</span>
                <div className="spacer" />
                <button
                  className="btn ghost sm"
                  onClick={() => void api.invoke('system.openExternal', `https://zh.minecraft.wiki/w/Java%E7%89%88${encodeURIComponent(changelog.version)}`)}
                >
                  在 Wiki 查看 <ChevronRight size={13} />
                </button>
              </div>
              {changelog.summary && <p className="changelog-summary">{changelog.summary}</p>}
              {changelog.sections.map((section, index) => (
                <div key={index} className="changelog-section">
                  <h3>{section.heading}</h3>
                  {section.blocks.map((block, blockIndex) =>
                    block.type === 'list' ? (
                      <ul key={blockIndex}>
                        {(block.items ?? []).map((item, itemIndex) => (
                          <li key={itemIndex}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p key={blockIndex}>{block.text}</p>
                    ),
                  )}
                </div>
              ))}
              {changelog.sections.length === 0 && <div className="hint">该版本的详细变更未能获取，可点击右上角在 Wiki 查看。</div>}
            </>
          ) : (
            <div className="empty" style={{ padding: 40 }}>
              <Sparkles size={30} />
              <div>没有找到该版本的官方更新日志</div>
              <div className="hint">Mojang 只提供较新版本的更新说明；旧版本可以到 Minecraft Wiki 查看。</div>
              <button
                className="btn sm"
                onClick={() => void api.invoke('system.openExternal', `https://zh.minecraft.wiki/w/Java%E7%89%88${encodeURIComponent(view?.mcVersion ?? '')}`)}
              >
                打开 Wiki
              </button>
            </div>
          )}
        </section>
      )}

      {tab === 'files' && detail &&
        (detail.gameDir.toLowerCase() === detail.versionDir.toLowerCase() ? (
          <FilePanel title="版本 / 游戏目录" sub={detail.versionDir} files={detail.files} onOpen={() => void api.invoke('system.openPath', detail.versionDir)} />
        ) : (
          <div className="detail-grid">
            <FilePanel title="版本目录" sub={detail.versionDir} files={detail.files} onOpen={() => void api.invoke('system.openPath', detail.versionDir)} />
            <FilePanel title="游戏目录" sub={detail.gameDir} files={detail.gameFiles} onOpen={() => void api.invoke('system.openPath', detail.gameDir)} />
          </div>
        ))}

      {tab === 'screenshots' && detail && (
        <section className="panel pad">
          <div className="panel-head" style={{ padding: 0, marginBottom: 12 }}>
            <div className="panel-title">
              <ImageIcon size={15} className="dim" /> 游戏截图
            </div>
            <div className="spacer" />
            <button className="btn sm" onClick={() => void api.invoke('system.openPath', `${detail.gameDir}\\screenshots`)}>
              <FolderOpen size={13} /> 打开截图文件夹
            </button>
          </div>
          {detail.screenshots.length === 0 ? (
            <div className="empty" style={{ padding: 36 }}>
              <ImageIcon size={28} />
              <div>还没有截图</div>
              <div className="hint">在游戏中按 F2 截图后，回到这里就能看到。</div>
            </div>
          ) : (
            <div className="shot-grid">
              {detail.screenshots.map((shot) => (
                <button key={shot.name} className="shot-item" onClick={() => setPreview(shot)} title={shot.name}>
                  <img src={shot.dataUrl} alt={shot.name} loading="lazy" />
                  <span>{shot.name}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {preview && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setPreview(null)}>
          <div className="shot-preview">
            <img src={preview.dataUrl} alt={preview.name} />
            <div className="row" style={{ marginTop: 10 }}>
              <span className="hint">{preview.name}</span>
              <div className="spacer" />
              <button className="btn sm" onClick={() => setPreview(null)}>
                <X size={13} /> 关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function InfoLine({ icon, label, value, mono }: { icon: ReactNode; label: string; value: string; mono?: boolean }) {
  return (
    <div className="info-line">
      <span className="info-key row" style={{ gap: 6 }}>
        {icon}
        {label}
      </span>
      <span className={`info-val ellipsis ${mono ? 'mono' : ''}`} style={{ maxWidth: 320 }} title={value}>
        {value}
      </span>
    </div>
  )
}

function FilePanel({ title, sub, files, onOpen }: { title: string; sub: string; files: LinkedFile[]; onOpen: () => void }) {
  return (
    <section className="panel pad">
      <div className="panel-head" style={{ padding: 0, marginBottom: 8 }}>
        <div className="panel-title">
          <Folder size={15} className="dim" /> {title}
        </div>
        <div className="spacer" />
        <button className="btn sm ghost" onClick={onOpen}>
          <FolderOpen size={13} /> 打开
        </button>
      </div>
      <div className="hint mono ellipsis" title={sub} style={{ marginBottom: 10 }}>
        {sub}
      </div>
      <div className="file-list">
        {files.length === 0 && <div className="hint">目录为空</div>}
        {files.map((file) => (
          <button key={file.path} className="file-row" onClick={() => void api.invoke('system.openPath', file.path)} title={file.path}>
            {file.dir ? <Folder size={14} /> : file.name.endsWith('.jar') ? <FileArchive size={14} /> : <FileJson size={14} />}
            <span className="ellipsis" style={{ flex: 1 }}>
              {file.name}
              {file.dir && file.children?.length ? <span className="muted"> / {file.children.length} 项</span> : null}
            </span>
            <span className="muted">{file.dir ? '文件夹' : formatBytes(file.size)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
