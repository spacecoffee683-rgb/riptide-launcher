import { useEffect, useState } from 'react'
import {
  BadgeCheck,
  Check,
  Cloud,
  Coffee,
  DownloadCloud,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  User,
  Zap,
} from 'lucide-react'
import type { DownloadSource, JavaInfo } from '../../../shared/types'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { formatBytes, memoryLabel } from '../lib/format'
import { AccountDialog } from '../components/AccountDialog'
import { Field, SegTabs, Select, Slider, Switch } from '../components/ui'

type Section = 'appearance' | 'game' | 'download' | 'account' | 'about'

const ACCENTS = ['#4cc9f0', '#38bdf8', '#8b5cf6', '#f472b6', '#34d399', '#fbbf24', '#fb7185', '#a3e635']

export function SettingsPage() {
  const settings = useApp((s) => s.settings)
  const build = useApp((s) => s.build)
  const setSettings = useApp((s) => s.setSettings)
  const system = useApp((s) => s.system)
  const javaList = useApp((s) => s.javaList) as JavaInfo[]
  const refreshJava = useApp((s) => s.refreshJava)
  const toast = useApp((s) => s.toast)
  const refreshInstances = useApp((s) => s.refreshInstances)
  const [section, setSection] = useState<Section>('appearance')
  const [accountOpen, setAccountOpen] = useState(false)
  const [javaBusy, setJavaBusy] = useState(false)
  const [resetConfirm, setResetConfirm] = useState(false)

  const patch = (value: Parameters<typeof setSettings>[0]): void => {
    void setSettings(value)
  }

  const addRoot = async (): Promise<void> => {
    try {
      const path = await api.invoke('gameRoot.pick')
      if (!path) return
      const result = await api.invoke('gameRoot.add', path)
      const next = await api.invoke('bootstrap')
      await setSettings({ gameRoots: next.settings.gameRoots, activeGameRootId: next.settings.activeGameRootId })
      await refreshInstances()
      toast('success', `已添加目录（${result.versions} 个版本）`)
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    }
  }

  const removeRoot = async (id: string): Promise<void> => {
    await api.invoke('gameRoot.remove', id)
    const next = await api.invoke('bootstrap')
    await setSettings({ gameRoots: next.settings.gameRoots, activeGameRootId: next.settings.activeGameRootId })
    toast('success', '已移除游戏目录（文件不会被删除）')
  }

  const downloadJava = async (major: number): Promise<void> => {
    setJavaBusy(true)
    try {
      const info = await api.invoke('java.download', major)
      await refreshJava()
      toast('success', `Java ${info.major} 已下载：${info.path}`)
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    } finally {
      setJavaBusy(false)
    }
  }

  const reset = async (): Promise<void> => {
    setResetConfirm(false)
    await api.invoke('settings.reset')
    toast('success', '设置已重置')
    setTimeout(() => window.location.reload(), 350)
  }

  const account = settings.accounts.find((a) => a.id === settings.selectedAccountId) ?? settings.accounts[0] ?? null

  return (
    <div className="page fade-up">
      <div className="page-head">
        <div>
          <div className="page-title">设置</div>
          <div className="page-sub">启动器版本 0.4.3 · {system?.dataDir}</div>
        </div>
      </div>

      <div className="settings-layout">
        <aside className="panel settings-nav">
          {[
            { key: 'appearance' as const, label: '外观', icon: Palette },
            { key: 'game' as const, label: '游戏', icon: Gamepad2 },
            { key: 'download' as const, label: '下载', icon: DownloadCloud },
            { key: 'account' as const, label: '账号', icon: User },
            { key: 'about' as const, label: '关于', icon: Info },
          ].map((item) => {
            const Icon = item.icon
            return (
              <button key={item.key} className={`item ${section === item.key ? 'active' : ''}`} onClick={() => setSection(item.key)}>
                <Icon size={15} />
                {item.label}
              </button>
            )
          })}
        </aside>

        <div className="settings-body">
          {section === 'appearance' && (
            <section className="panel pad">
              <div className="panel-title" style={{ marginBottom: 4 }}>
                <Palette size={15} className="dim" /> 外观
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">主题</div>
                  <div className="setting-desc">深色与浅色会立即生效；跟随系统会读取 Windows 的应用模式。</div>
                </div>
                <div className="setting-control">
                  <SegTabs
                    value={settings.theme}
                    onChange={(value) => patch({ theme: value })}
                    options={[
                      { value: 'dark', label: '深色' },
                      { value: 'light', label: '浅色' },
                      { value: 'system', label: '跟随系统' },
                    ]}
                  />
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">强调色</div>
                  <div className="setting-desc">用于按钮、选中状态与背景光晕。</div>
                </div>
                <div className="setting-control" style={{ maxWidth: 360 }}>
                  <div className="palette">
                    {ACCENTS.map((color) => (
                      <button
                        key={color}
                        className={`swatch ${settings.accent.toLowerCase() === color ? 'active' : ''}`}
                        style={{ background: color }}
                        onClick={() => patch({ accent: color })}
                        aria-label={color}
                      />
                    ))}
                    <label className="swatch" style={{ background: settings.accent, display: 'grid', placeItems: 'center', position: 'relative', overflow: 'hidden' }}>
                      <Plus size={13} style={{ color: '#fff', position: 'relative', zIndex: 1 }} />
                      <input
                        type="color"
                        value={settings.accent}
                        onChange={(e) => patch({ accent: e.target.value })}
                        style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                      />
                    </label>
                  </div>
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">背景图片</div>
                  <div className="setting-desc">选择一张本地图片作为启动器背景，会自动模糊与叠加渐变。</div>
                </div>
                <div className="setting-control">
                  {settings.backgroundImage && (
                    <div style={{ width: 56, height: 34, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--stroke)' }}>
                      <img src={settings.backgroundImage} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                  )}
                  <button
                    className="btn sm"
                    onClick={async () => {
                      try {
                        const data = await api.invoke('system.pickImage')
                        if (data) patch({ backgroundImage: data })
                      } catch (err) {
                        toast('error', String((err as Error)?.message ?? err))
                      }
                    }}
                  >
                    <ImageIcon size={13} /> 选择图片
                  </button>
                  {settings.backgroundImage && (
                    <button className="btn sm ghost" onClick={() => patch({ backgroundImage: null })}>
                      移除
                    </button>
                  )}
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">背景模糊</div>
                  <div className="setting-desc">数值越大越朦胧，0 表示不模糊。</div>
                </div>
                <div className="setting-control">
                  <Slider value={settings.backgroundBlur} min={0} max={60} onChange={(value) => patch({ backgroundBlur: value })} format={(v) => `${v}px`} />
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">自定义启动界面</div>
                  <div className="setting-desc">选择素材后生效：启动时全屏展示你选择的图片或视频；视频播完自动进入，按 ESC 或点击任意处可跳过。</div>
                </div>
                <div className="setting-control">
                  <Switch checked={settings.bootAnimation} onChange={(value) => patch({ bootAnimation: value })} />
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">启动界面素材</div>
                  <div className="setting-desc">
                    {settings.bootScreenPath
                      ? `当前：${settings.bootScreenPath.split(/[\\/]/).pop()}（${settings.bootScreenKind === 'video' ? '视频' : '图片'}）`
                      : '支持 PNG / JPG / WebP / GIF 图片与 MP4 / WebM 视频，最大 300 MB。'}
                  </div>
                </div>
                <div className="setting-control">
                  <button
                    className="btn sm"
                    onClick={async () => {
                      try {
                        const picked = await api.invoke('boot.pickMedia')
                        if (picked) {
                          patch({ bootAnimation: true, bootScreenPath: picked.path, bootScreenKind: picked.kind })
                          toast('success', `已添加启动界面：${picked.name}`)
                        }
                      } catch (err) {
                        toast('error', String((err as Error)?.message ?? err))
                      }
                    }}
                  >
                    <ImageIcon size={13} /> 选择素材
                  </button>
                  {settings.bootScreenPath && (
                    <button
                      className="btn sm ghost"
                      onClick={async () => {
                        const path = settings.bootScreenPath
                        patch({ bootScreenPath: null, bootScreenKind: null, bootAnimation: false })
                        if (path) await api.invoke('boot.removeMedia', path)
                      }}
                    >
                      移除
                    </button>
                  )}
                </div>
              </div>
              {settings.bootScreenKind === 'image' && settings.bootScreenPath && (
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">图片停留时长</div>
                    <div className="setting-desc">到时间后自动进入主界面，点击或 ESC 可以提前跳过。</div>
                  </div>
                  <div className="setting-control">
                    <Slider
                      value={settings.bootScreenSeconds}
                      min={1}
                      max={15}
                      onChange={(value) => patch({ bootScreenSeconds: value })}
                      format={(v) => `${v}s`}
                    />
                  </div>
                </div>
              )}
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">减少动画</div>
                  <div className="setting-desc">关闭流光、漂浮光斑等装饰动画，低配设备更流畅。</div>
                </div>
                <div className="setting-control">
                  <Switch checked={settings.reducedMotion} onChange={(value) => patch({ reducedMotion: value })} />
                </div>
              </div>
            </section>
          )}

          {section === 'game' && (
            <>
              <section className="panel pad">
                <div className="panel-title" style={{ marginBottom: 10 }}>
                  <HardDrive size={15} className="dim" /> 游戏目录
                </div>
                <div className="col" style={{ gap: 8 }}>
                  {settings.gameRoots.map((root) => (
                    <div key={root.id} className={`account-item ${root.id === settings.activeGameRootId ? 'active' : ''}`}>
                      <div className={`avatar`} style={{ width: 30, height: 30, fontSize: 12 }}>
                        {root.name.slice(0, 1)}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>{root.name}</div>
                        <div className="muted ellipsis" style={{ fontSize: 11 }} title={root.path}>
                          {root.path}
                        </div>
                      </div>
                      {root.id === settings.activeGameRootId ? (
                        <span className="chip green">使用中</span>
                      ) : (
                        <button
                          className="btn sm"
                          onClick={async () => {
                            await api.invoke('gameRoot.select', root.id)
                            patch({ activeGameRootId: root.id })
                            await refreshInstances()
                          }}
                        >
                          切换
                        </button>
                      )}
                      <button className="btn icon sm ghost" title="打开" onClick={() => void api.invoke('gameRoot.open', root.id)}>
                        <FolderOpen size={13} />
                      </button>
                      <button className="btn icon sm ghost" title="移除" onClick={() => void removeRoot(root.id)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                  <button className="btn" onClick={() => void addRoot()}>
                    <Plus size={15} /> 添加 .minecraft 目录
                  </button>
                </div>
              </section>

              <section className="panel pad">
                <div className="panel-title" style={{ marginBottom: 4 }}>
                  <Coffee size={15} className="dim" /> Java 运行时
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">默认 Java</div>
                    <div className="setting-desc">留空则按游戏版本自动匹配（1.16- → 8，1.17–1.20.4 → 17，1.20.5+ → 21）。</div>
                  </div>
                  <div className="setting-control grow">
                    <Select
                      value={settings.javaPath ?? ''}
                      onChange={(value) => patch({ javaPath: value || null })}
                      options={[{ value: '', label: '自动选择' }, ...javaList.map((j) => ({ value: j.path, label: `Java ${j.major} · ${j.vendor}`, hint: j.arch }))]}
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">已检测到的 Java</div>
                    <div className="setting-desc">共 {javaList.length} 个。若列表为空，请安装 Java 或点击右侧按钮下载。</div>
                  </div>
                  <div className="setting-control">
                    <button
                      className="btn sm"
                      onClick={async () => {
                        try {
                          const picked = await api.invoke('java.pick')
                          if (!picked) return
                          await refreshJava()
                          patch({ javaPath: picked })
                          toast('success', '已添加 Java')
                        } catch (err) {
                          toast('error', String((err as Error)?.message ?? err))
                        }
                      }}
                    >
                      <Plus size={13} /> 手动选择
                    </button>
                    <button className="btn sm" onClick={() => void refreshJava()}>
                      <RefreshCw size={13} /> 重新检测
                    </button>
                  </div>
                </div>
                <div className="col" style={{ gap: 6 }}>
                  {javaList.map((java) => (
                    <div key={java.path} className="java-item">
                      <span className="chip sm accent">Java {java.major}</span>
                      <span className="ellipsis" style={{ flex: 1 }} title={java.path}>
                        {java.path}
                      </span>
                      <span className="muted">{java.vendor}</span>
                      <span className="muted">{java.arch}</span>
                      {settings.javaPath === java.path && <Check size={13} style={{ color: 'var(--ok)' }} />}
                    </div>
                  ))}
                  {javaList.length === 0 && <div className="hint">尚未检测到 Java，可以使用下方按钮自动下载。</div>}
                </div>
                <div className="row" style={{ gap: 8, marginTop: 12 }}>
                  <span className="hint">自动下载：</span>
                  {[8, 17, 21].map((major) => (
                    <button key={major} className="btn sm" disabled={javaBusy} onClick={() => void downloadJava(major)}>
                      {javaBusy ? <Loader2 size={12} className="spin" /> : null} Temurin {major}
                    </button>
                  ))}
                </div>
              </section>

              <section className="panel pad">
                <div className="panel-title" style={{ marginBottom: 4 }}>
                  <Monitor size={15} className="dim" /> 运行参数
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">自动分配内存</div>
                    <div className="setting-desc">根据物理内存自动计算，实例未单独设置时生效。</div>
                  </div>
                  <div className="setting-control">
                    <Switch checked={settings.memoryAuto} onChange={(value) => patch({ memoryAuto: value })} />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">最大内存</div>
                    <div className="setting-desc">物理内存 {system ? `${Math.round(system.totalMemoryMb / 1024)} GB` : '—'}，建议不超过一半。</div>
                  </div>
                  <div className="setting-control">
                    <Slider value={settings.memoryMb} min={1024} max={32768} step={512} onChange={(value) => patch({ memoryMb: value })} format={memoryLabel} />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">垃圾回收器</div>
                    <div className="setting-desc">自动（Aikar 参数）适合大多数场景；ZGC 需要 Java 21+。</div>
                  </div>
                  <div className="setting-control grow">
                    <Select
                      value={settings.gcPreset}
                      onChange={(value) => patch({ gcPreset: value as typeof settings.gcPreset })}
                      options={[
                        { value: 'auto', label: '自动（推荐）' },
                        { value: 'g1', label: 'G1GC（轻量）' },
                        { value: 'zgc', label: 'ZGC（Java 21+）' },
                        { value: 'none', label: '不添加参数' },
                      ]}
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">默认 JVM 参数</div>
                    <div className="setting-desc">追加到所有实例的启动参数后，可填写多行。</div>
                  </div>
                  <div className="setting-control grow">
                    <textarea className="textarea" style={{ minHeight: 64 }} value={settings.jvmArgs} onChange={(e) => patch({ jvmArgs: e.target.value })} placeholder="-XX:+UseG1GC" />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">窗口分辨率</div>
                    <div className="setting-desc">游戏窗口的默认大小。</div>
                  </div>
                  <div className="setting-control">
                    <input className="input" style={{ width: 88 }} type="number" value={settings.width} onChange={(e) => patch({ width: Number(e.target.value) })} />
                    <span className="muted">×</span>
                    <input className="input" style={{ width: 88 }} type="number" value={settings.height} onChange={(e) => patch({ height: Number(e.target.value) })} />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">启动后隐藏启动器</div>
                    <div className="setting-desc">游戏启动成功后自动最小化窗口。</div>
                  </div>
                  <div className="setting-control">
                    <Switch checked={settings.closeOnLaunch} onChange={(value) => patch({ closeOnLaunch: value })} />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">显示启动日志</div>
                    <div className="setting-desc">在右下角的启动面板中实时显示游戏日志。</div>
                  </div>
                  <div className="setting-control">
                    <Switch checked={settings.showLogOnLaunch} onChange={(value) => patch({ showLogOnLaunch: value })} />
                  </div>
                </div>
              </section>
            </>
          )}

          {section === 'download' && (
            <>
              <section className="panel pad">
                <div className="panel-title" style={{ marginBottom: 10 }}>
                  <DownloadCloud size={15} className="dim" /> 下载源
                </div>
                <div className="source-grid">
                  {[
                    { value: 'bmclapi' as DownloadSource, name: 'BMCLAPI 镜像', desc: '国内镜像，速度快，默认选择。' },
                    { value: 'official' as DownloadSource, name: 'Mojang 官方', desc: '官方源，海外网络更稳定。' },
                    { value: 'custom' as DownloadSource, name: '自定义镜像', desc: '使用自建或第三方镜像地址。' },
                  ].map((item) => (
                    <button key={item.value} className={`source-card ${settings.downloadSource === item.value ? 'active' : ''}`} onClick={() => patch({ downloadSource: item.value })}>
                      <div className="source-title">
                        {item.value === 'bmclapi' ? <Zap size={14} /> : item.value === 'official' ? <Cloud size={14} /> : <ShieldCheck size={14} />}
                        {item.name}
                      </div>
                      <div className="source-desc">{item.desc}</div>
                    </button>
                  ))}
                </div>
                {settings.downloadSource === 'custom' && (
                  <div style={{ marginTop: 14 }}>
                    <Field label="自定义镜像根地址" hint="例如 https://bmclapi2.bangbang93.com，必须兼容 BMCLAPI 路径规则。">
                      <input className="input" value={settings.customMirror} onChange={(e) => patch({ customMirror: e.target.value })} placeholder="https://…" />
                    </Field>
                  </div>
                )}
              </section>
              <section className="panel pad">
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">并发下载数</div>
                    <div className="setting-desc">同时下载的文件数量，过高可能触发镜像限流。</div>
                  </div>
                  <div className="setting-control">
                    <Slider value={settings.concurrency} min={2} max={32} onChange={(value) => patch({ concurrency: value })} format={(v) => `${v}`} />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">检查启动器更新</div>
                    <div className="setting-desc">启动时检查是否有新版本（当前为本地开发版本）。</div>
                  </div>
                  <div className="setting-control">
                    <Switch checked={settings.autoCheckUpdate} onChange={(value) => patch({ autoCheckUpdate: value })} />
                  </div>
                </div>
                <div className="hint" style={{ marginTop: 12 }}>
                  模组搜索通过 Modrinth 镜像（mod.mcimirror.top）提供；文件下载直连 cdn.modrinth.com。若镜像不可用，请稍后重试或配置网络代理。
                </div>
              </section>
            </>
          )}

          {section === 'account' && (
            <>
              <section className="panel pad">
                <div className="panel-title" style={{ marginBottom: 10 }}>
                  <User size={15} className="dim" /> 当前账号
                </div>
                <div className="col" style={{ gap: 8 }}>
                  {settings.accounts.length === 0 && <div className="hint">还没有任何账号，添加一个离线账号即可开始游戏。</div>}
                  {settings.accounts.map((acc) => (
                    <div key={acc.id} className={`account-item ${acc.id === settings.selectedAccountId ? 'active' : ''}`}>
                      <div className="avatar" style={{ width: 32, height: 32 }}>
                        {acc.type === 'microsoft' ? <Cloud size={16} /> : acc.type === 'authlib' ? <BadgeCheck size={16} /> : acc.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>{acc.name}</div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {{ offline: '离线账号', authlib: '外置登录', microsoft: '微软正版' }[acc.type]}
                          {acc.authlibUrl ? ` · ${acc.authlibUrl}` : ''}
                        </div>
                      </div>
                      {acc.id === settings.selectedAccountId ? (
                        <span className="chip green">使用中</span>
                      ) : (
                        <button
                          className="btn sm"
                          onClick={async () => {
                            await api.invoke('account.select', acc.id)
                            patch({ selectedAccountId: acc.id })
                          }}
                        >
                          使用
                        </button>
                      )}
                    </div>
                  ))}
                  <button className="btn primary" onClick={() => setAccountOpen(true)}>
                    <User size={15} /> 添加 / 管理账号
                  </button>
                </div>
              </section>
              <section className="panel pad">
                <div className="panel-title" style={{ marginBottom: 4 }}>
                  <Cloud size={15} className="dim" /> 微软登录配置
                </div>
                <Field
                  label="Microsoft 客户端 ID"
                  hint={
                    build.msClientIdBuiltIn
                      ? `留空使用构建时内置的客户端 ID（尾号 ${build.msClientIdTail}）；填写自己的 Azure 公共客户端 ID 可覆盖。设备代码登录不需要客户端密钥。`
                      : '当前构建未内置客户端 ID：请在 Azure 注册公共客户端应用后填入，或使用带内置 ID 的构建版本（RIPTIDE_MS_CLIENT_ID）。'
                  }
                >
                  <input
                    className="input"
                    value={settings.microsoftClientId}
                    onChange={(e) => patch({ microsoftClientId: e.target.value })}
                    placeholder={build.msClientIdBuiltIn ? `留空使用内置 ID（尾号 ${build.msClientIdTail}）` : 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'}
                  />
                </Field>
                {account?.type === 'microsoft' && (
                  <div className="hint" style={{ marginTop: 8 }}>
                    当前正版账号：{account.name}（UUID {account.uuid}）
                  </div>
                )}
                <button className="btn" style={{ marginTop: 12 }} onClick={() => void api.invoke('system.openExternal', 'https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps/ApplicationsListBlade')}>
                  <ExternalLink size={14} /> 打开 Azure 应用注册
                </button>
              </section>
            </>
          )}

          {section === 'about' && (
            <>
              <section className="panel pad">
                <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
                  <div className="brand-mark" style={{ width: 52, height: 52, borderRadius: 16 }}>
                    <Layers size={24} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="page-title" style={{ fontSize: 22 }}>
                      Riptide <span className="gradient-text">激流启动器</span>
                    </div>
                    <div className="page-sub">版本 0.4.3 · Electron {window.tide?.versions.electron} · Chromium {window.tide?.versions.chrome}</div>
                    <div className="hint" style={{ marginTop: 8, maxWidth: 560 }}>
                      一款开源、无广告的 Minecraft Java 版启动器。界面参考了 PCL2 的使用习惯与美西螈（Axolotl Launcher）的现代视觉，内置实例管理、版本与加载器安装、Modrinth 内容浏览、离线 / 微软 / 外置登录、Java 自动检测与崩溃分析。
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                  <button className="btn sm" onClick={() => void api.invoke('system.openPath', settings.dataDir ?? '')}>
                    <FolderOpen size={13} /> 打开数据目录
                  </button>
                  <button className="btn sm" onClick={() => void api.invoke('system.openExternal', 'https://github.com/Meloong-Git/PCL')}>
                    <ExternalLink size={13} /> PCL2
                  </button>
                  <button className="btn sm" onClick={() => void api.invoke('system.openExternal', 'https://github.com/Axolotl-Launcher/Axolotl')}>
                    <ExternalLink size={13} /> Axolotl Launcher
                  </button>
                  <button className="btn sm" onClick={() => void api.invoke('system.openExternal', 'https://modrinth.com')}>
                    <ExternalLink size={13} /> Modrinth
                  </button>
                </div>
              </section>
              <section className="panel pad">
                <div className="panel-title" style={{ marginBottom: 10 }}>
                  <SettingsIcon size={15} className="dim" /> 维护
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">重置所有设置</div>
                    <div className="setting-desc">恢复默认外观与运行参数，不会删除实例、账号与游戏文件。</div>
                  </div>
                  <div className="setting-control">
                    {resetConfirm ? (
                      <>
                        <button className="btn sm ghost" onClick={() => setResetConfirm(false)}>
                          取消
                        </button>
                        <button className="btn sm danger" onClick={() => void reset()}>
                          确认重置
                        </button>
                      </>
                    ) : (
                      <button className="btn sm" onClick={() => setResetConfirm(true)}>
                        <RotateCcw size={13} /> 重置设置
                      </button>
                    )}
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">数据目录</div>
                    <div className="setting-desc mono" style={{ fontSize: 11 }}>
                      {settings.dataDir}
                    </div>
                  </div>
                  <div className="setting-control">
                    <button className="btn sm" onClick={() => void api.invoke('system.openPath', settings.dataDir ?? '')}>
                      <FolderOpen size={13} /> 打开
                    </button>
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-title">系统信息</div>
                    <div className="setting-desc">
                      {system?.platform} · {system?.cpus} 核 · 内存 {formatBytes((system?.totalMemoryMb ?? 0) * 1024 * 1024)} · 磁盘可用 {system?.freeDiskGb} GB
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} />
    </div>
  )
}
