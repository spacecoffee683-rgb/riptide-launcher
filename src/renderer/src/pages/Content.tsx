import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Aperture,
  Boxes,
  Download,
  Flame,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Lock,
  Package,
  PackageOpen,
  Search,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react'
import type { CfProject, ModFile, ModpackVersion, ModrinthProject } from '../../../shared/types'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { formatDate, formatNumber, loaderLabel } from '../lib/format'
import { EmptyState, Modal, SegTabs, Select, Switch } from '../components/ui'

type ProjectType = 'mod' | 'resourcepack' | 'shader' | 'modpack'
type Source = 'modrinth' | 'curseforge'

interface CardItem {
  key: string
  source: Source
  id: string
  cfId?: number
  title: string
  description: string
  icon?: string
  downloads: number
  categories: string[]
}

const TYPE_LABEL: Record<ProjectType, string> = {
  mod: '模组',
  resourcepack: '资源包',
  shader: '光影',
  modpack: '整合包',
}

export function ContentPage() {
  const instances = useApp((s) => s.instances)
  const selectedId = useApp((s) => s.selectedInstanceId)
  const selectInstance = useApp((s) => s.selectInstance)
  const toast = useApp((s) => s.toast)
  const refreshInstances = useApp((s) => s.refreshInstances)
  const setPage = useApp((s) => s.setPage)
  const instance = instances.find((i) => i.id === selectedId) ?? instances[0] ?? null
  const [source, setSource] = useState<Source>('modrinth')
  const [type, setType] = useState<ProjectType>('mod')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'relevance' | 'downloads' | 'newest'>('relevance')
  const [projects, setProjects] = useState<CardItem[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [installingKey, setInstallingKey] = useState<string | null>(null)
  const [mods, setMods] = useState<ModFile[]>([])
  const [modsLoading, setModsLoading] = useState(false)
  const [modpack, setModpack] = useState<{ project: CardItem; versions: ModpackVersion[]; loading: boolean } | null>(null)
  const [lockVersion, setLockVersion] = useState(() => localStorage.getItem('riptide.lockVersion') !== '0')
  const requestSeq = useRef(0)

  useEffect(() => {
    localStorage.setItem('riptide.lockVersion', lockVersion ? '1' : '0')
  }, [lockVersion])

  const instanceOptions = useMemo(
    () => instances.map((i) => ({ value: i.id, label: i.name, hint: `${loaderLabel(i.loader?.type)} ${i.mcVersion ?? ''}`.trim() })),
    [instances],
  )

  const loadMods = async (): Promise<void> => {
    if (!instance) {
      setMods([])
      return
    }
    setModsLoading(true)
    try {
      setMods(await api.invoke('mods.list', instance.id))
    } catch {
      setMods([])
    } finally {
      setModsLoading(false)
    }
  }

  useEffect(() => {
    void loadMods()
  }, [instance?.id])

  useEffect(() => {
    const seq = ++requestSeq.current
    const timer = setTimeout(() => {
      setLoading(true)
      setError('')
      const params = {
        query,
        mcVersion: lockVersion ? instance?.mcVersion ?? null : null,
        loader: instance?.loader?.type ?? null,
        projectType: type,
        offset: 0,
        limit: 20,
        sort,
      }
      const task =
        source === 'modrinth'
          ? api
              .invoke('mods.search', params)
              .then((result) => ({
                projects: result.projects.map((p: ModrinthProject) => ({
                  key: `mr-${p.projectId}`,
                  source: 'modrinth' as const,
                  id: p.projectId,
                  title: p.title,
                  description: p.description,
                  icon: p.iconUrl,
                  downloads: p.downloads,
                  categories: p.categories,
                })),
                total: result.total,
              }))
          : api.invoke('content.searchCf', params).then((result) => ({
              projects: result.projects.map((p: CfProject) => ({
                key: `cf-${p.id}`,
                source: 'curseforge' as const,
                id: String(p.id),
                cfId: p.id,
                title: p.name,
                description: p.summary,
                icon: p.logoUrl,
                downloads: p.downloadCount,
                categories: p.categories,
              })),
              total: result.total,
            }))
      task
        .then((result) => {
          if (seq !== requestSeq.current) return
          setProjects(result.projects)
          setTotal(result.total)
          setOffset(result.projects.length)
        })
        .catch((err) => {
          if (seq !== requestSeq.current) return
          setError(String((err as Error)?.message ?? err))
          setProjects([])
        })
        .finally(() => seq === requestSeq.current && setLoading(false))
    }, 420)
    return () => clearTimeout(timer)
  }, [source, type, query, sort, lockVersion, instance?.id, instance?.mcVersion, instance?.loader?.type])

  const loadMore = async (): Promise<void> => {
    if (loading) return
    setLoading(true)
    try {
      const params = {
        query,
        mcVersion: lockVersion ? instance?.mcVersion ?? null : null,
        loader: instance?.loader?.type ?? null,
        projectType: type,
        offset,
        limit: 20,
        sort,
      }
      if (source === 'modrinth') {
        const result = await api.invoke('mods.search', params)
        setProjects((prev) => [...prev, ...result.projects.map(toCard)])
        setOffset((v) => v + result.projects.length)
        setTotal(result.total)
      } else {
        const result = await api.invoke('content.searchCf', params)
        setProjects((prev) => [...prev, ...result.projects.map(toCfCard)])
        setOffset((v) => v + result.projects.length)
        setTotal(result.total)
      }
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    } finally {
      setLoading(false)
    }
  }

  const install = async (item: CardItem): Promise<void> => {
    if (type === 'modpack') {
      setModpack({ project: item, versions: [], loading: true })
      try {
        const versions = item.source === 'modrinth' ? await api.invoke('content.modpackVersions', item.id) : []
        setModpack({ project: item, versions, loading: false })
      } catch (err) {
        setModpack(null)
        toast('error', String((err as Error)?.message ?? err))
      }
      return
    }
    if (!instance) {
      toast('warn', '请先选择一个实例')
      return
    }
    setInstallingKey(item.key)
    try {
      if (item.source === 'modrinth') {
        const res = await api.invoke('mods.install', instance.id, item.id, type)
        toast('success', `已安装：${res.installed.join('、')}`)
      } else {
        const res = await api.invoke('content.installCf', instance.id, item.cfId ?? Number(item.id), type)
        toast('success', `已安装：${res.installed}`)
      }
      if (type === 'mod') await loadMods()
      await refreshInstances()
    } catch (err) {
      toast('error', `安装失败：${String((err as Error)?.message ?? err)}`)
    } finally {
      setInstallingKey(null)
    }
  }

  const toggleMod = async (mod: ModFile): Promise<void> => {
    if (!instance) return
    try {
      await api.invoke('mods.toggle', instance.id, mod.name)
      await loadMods()
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    }
  }

  const removeMod = async (mod: ModFile): Promise<void> => {
    if (!instance) return
    try {
      await api.invoke('mods.delete', instance.id, mod.name)
      await loadMods()
      toast('success', `已删除 ${mod.modName ?? mod.name}`)
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    }
  }

  const installModpack = async (version: ModpackVersion): Promise<void> => {
    if (!modpack) return
    const project = modpack.project
    setModpack(null)
    try {
      const result = await api.invoke('content.installModpack', project.id, version.id, project.title)
      await refreshInstances()
      toast('success', '整合包安装完成')
      useApp.getState().openInstance(result.instanceId)
    } catch (err) {
      toast('error', `整合包安装失败：${String((err as Error)?.message ?? err)}`)
    }
  }

  return (
    <div className="page fade-up">
      <div className="page-head">
        <div>
          <div className="page-title">资源</div>
          <div className="page-sub">
            模组、资源包、光影与整合包 · Modrinth 与 CurseForge
            {instance ? ` · 目标实例「${instance.name}」${loaderLabel(instance.loader?.type)} ${lockVersion ? instance.mcVersion ?? '' : '· 不限版本'}` : ''}
          </div>
        </div>
        <div className="page-actions">
          <button
            className={`btn sm ${lockVersion ? '' : 'primary'}`}
            disabled={!instance}
            title={
              lockVersion
                ? `只搜索与实例游戏版本（${instance?.mcVersion ?? '未知'}）兼容的内容；点击改为不锁定版本`
                : '不限制游戏版本；安装时仍会按实例版本挑选兼容文件'
            }
            onClick={() => setLockVersion((value) => !value)}
          >
            {lockVersion ? <Lock size={13} /> : <Unlock size={13} />}
            {lockVersion ? '锁定版本' : '不限版本'}
          </button>
          <Select value={instance?.id ?? null} options={instanceOptions} onChange={selectInstance} placeholder="选择实例" />
          <button className="btn" disabled={!instance} onClick={() => instance && void api.invoke('mods.openFolder', instance.id)}>
            <FolderOpen size={15} /> 打开文件夹
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div className="tabs" style={{ gap: 4 }}>
          <button className={`tab ${source === 'modrinth' ? 'active' : ''}`} onClick={() => setSource('modrinth')}>
            <Sparkles size={13} /> Modrinth
          </button>
          <button className={`tab ${source === 'curseforge' ? 'active' : ''}`} onClick={() => setSource('curseforge')}>
            <Flame size={13} /> CurseForge
          </button>
        </div>
        <SegTabs
          value={type}
          onChange={(value) => setType(value)}
          options={[
            { value: 'mod', label: '模组', icon: <Boxes size={13} /> },
            { value: 'resourcepack', label: '资源包', icon: <ImageIcon size={13} /> },
            { value: 'shader', label: '光影', icon: <Aperture size={13} /> },
            { value: 'modpack', label: '整合包', icon: <PackageOpen size={13} /> },
          ]}
        />
        <div style={{ position: 'relative', flex: 1, minWidth: 220, maxWidth: 380 }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 34 }}
            placeholder={`搜索 ${TYPE_LABEL[type]}…`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div style={{ width: 132 }}>
          <Select
            value={sort}
            onChange={(v) => setSort(v as typeof sort)}
            options={[
              { value: 'relevance', label: '相关度' },
              { value: 'downloads', label: '下载量' },
              { value: 'newest', label: '最新发布' },
            ]}
          />
        </div>
      </div>

      {instance && type === 'mod' && (!instance.loader || instance.loader.type === 'vanilla') && (
        <div className="panel pad" style={{ borderColor: 'color-mix(in srgb, var(--warn) 32%, transparent)', padding: 14 }}>
          <div className="row" style={{ gap: 10 }}>
            <Sparkles size={16} style={{ color: 'var(--warn)' }} />
            <div style={{ flex: 1, fontSize: 12.5, lineHeight: 1.6 }}>
              当前实例是<strong>原版</strong>，无法加载模组。请先在「下载 → 模组加载器」中安装 Fabric / Forge 并创建实例。
            </div>
            <button className="btn sm" onClick={() => setPage('downloads')}>
              去安装加载器
            </button>
          </div>
        </div>
      )}

      <div className="content-layout">
        <div className="col" style={{ gap: 12 }}>
          {error && (
            <div className="panel pad" style={{ borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)' }}>
              <div className="panel-title" style={{ marginBottom: 6 }}>
                搜索失败
              </div>
              <div className="hint">{error}</div>
            </div>
          )}
          {loading && projects.length === 0 ? (
            <div className="mod-grid">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="skeleton" style={{ height: 92 }} />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="panel">
              <EmptyState
                icon={<Package size={30} />}
                title={query ? '没有找到匹配的项目' : `在 ${source === 'modrinth' ? 'Modrinth' : 'CurseForge'} 上发现${TYPE_LABEL[type]}`}
                desc={instance ? '输入关键词开始搜索，结果会按当前实例的版本与加载器过滤。' : '先选择一个实例，结果会更精确。'}
              />
            </div>
          ) : (
            <>
              <div className="mod-grid">
                {projects.map((item) => (
                  <div key={item.key} className="mod-card content-card">
                    <div className="mod-icon">
                      <IconImage src={item.icon} size={20} name={item.title} />
                    </div>
                    <div className="mod-card-body">
                      <div className="mod-title">
                        <span className="ellipsis">{item.title}</span>
                        <span className={`chip sm ${item.source === 'curseforge' ? 'orange' : 'purple'}`} style={{ height: 18, fontSize: 10 }}>
                          {item.source === 'curseforge' ? 'CF' : 'MR'}
                        </span>
                      </div>
                      <div className="mod-desc">{item.description}</div>
                      <div className="mod-foot">
                        <Download size={11} />
                        <span>{formatNumber(item.downloads)}</span>
                        {item.categories.slice(0, 1).map((cat) => (
                          <span key={cat} className="chip sm" style={{ height: 18, fontSize: 10 }}>
                            {cat}
                          </span>
                        ))}
                        <button
                          className="btn sm"
                          style={{ marginLeft: 'auto', height: 26 }}
                          disabled={installingKey === item.key || (type !== 'modpack' && !instance)}
                          onClick={() => void install(item)}
                        >
                          {installingKey === item.key ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                          {type === 'modpack' ? '安装整合包' : '安装'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
                <span className="hint">
                  已显示 {projects.length} / {total}
                </span>
                {projects.length < total && (
                  <button className="btn sm" disabled={loading} onClick={() => void loadMore()}>
                    {loading ? <Loader2 size={13} className="spin" /> : null} 加载更多
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <aside className="panel flush" style={{ position: 'sticky', top: 4 }}>
          <div className="panel-head">
            <div className="panel-title">
              <Package size={15} className="dim" /> 本地已安装
            </div>
            <span className="chip sm" style={{ marginLeft: 'auto' }}>
              {type === 'mod' ? `${mods.length} 个模组` : TYPE_LABEL[type]}
            </span>
          </div>
          {type === 'mod' ? (
            <div className="mod-list">
              {modsLoading && <div className="skeleton" style={{ height: 44 }} />}
              {!modsLoading && mods.length === 0 && <div className="empty" style={{ padding: 24 }}>暂无模组</div>}
              {mods.map((mod) => (
                <div key={mod.path} className={`mod-row ${mod.enabled ? '' : 'disabled'}`}>
                  <div className="mod-icon" style={{ width: 32, height: 32, borderRadius: 8 }}>
                    <IconImage src={mod.iconUrl} size={14} name={mod.modName ?? mod.name} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="mod-row-name ellipsis" title={mod.name}>
                      {mod.modName ?? mod.name}
                    </div>
                    <div className="mod-row-meta ellipsis">
                      {mod.modVersion ?? ''} {mod.loader ? `· ${mod.loader}` : ''}
                    </div>
                  </div>
                  <Switch checked={mod.enabled} onChange={() => void toggleMod(mod)} />
                  <button className="btn icon sm ghost" title="删除" onClick={() => void removeMod(mod)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty" style={{ padding: 26 }}>
              <div className="hint">
                {type === 'modpack'
                  ? '整合包会自动创建新实例，并安装对应的游戏版本与加载器。'
                  : `已下载的内容位于实例的 ${type === 'resourcepack' ? 'resourcepacks' : 'shaderpacks'} 目录`}
              </div>
              {instance && type !== 'modpack' && (
                <button className="btn sm" onClick={() => void api.invoke('mods.openFolder', instance.id)}>
                  <FolderOpen size={13} /> 打开文件夹
                </button>
              )}
            </div>
          )}
          <div style={{ padding: '10px 14px 14px' }}>
            <div className="hint row" style={{ gap: 6 }}>
              <Sparkles size={12} />
              CurseForge 通过镜像访问，无需 API Key；部分作者关闭第三方下载时会提示手动前往。
            </div>
          </div>
        </aside>
      </div>

      <Modal
        open={Boolean(modpack)}
        onClose={() => setModpack(null)}
        title={modpack ? `安装整合包 · ${modpack.project.title}` : '安装整合包'}
        subtitle="整合包会创建独立实例，自动安装所需的游戏版本与加载器"
        icon={<PackageOpen size={15} />}
        wide
      >
        <div className="col" style={{ gap: 10, maxHeight: 460, overflow: 'auto' }}>
          {modpack?.loading && (
            <div className="row" style={{ justifyContent: 'center', padding: 20 }}>
              <Loader2 size={18} className="spin" />
            </div>
          )}
          {modpack && !modpack.loading && modpack.versions.length === 0 && <div className="hint">该整合包暂无可安装版本（或当前来源暂不支持整合包）。</div>}
          {(modpack?.versions ?? []).map((version) => (
            <button key={version.id} className="version-row" onClick={() => void installModpack(version)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 8 }}>
                  <strong className="ellipsis">{version.name || version.versionNumber}</strong>
                  <span className="chip sm">{version.versionNumber}</span>
                </div>
                <div className="hint" style={{ marginTop: 4 }}>
                  Minecraft {version.gameVersions.filter((v) => /^\d/.test(v)).slice(0, 3).join(' / ') || '—'} ·{' '}
                  {version.loaders.join(' / ') || '—'} · {formatDate(version.datePublished)} · {formatNumber(version.downloads)} 次下载
                </div>
              </div>
              <Download size={15} />
            </button>
          ))}
        </div>
      </Modal>
    </div>
  )
}

function toCard(p: ModrinthProject): CardItem {
  return {
    key: `mr-${p.projectId}`,
    source: 'modrinth',
    id: p.projectId,
    title: p.title,
    description: p.description,
    icon: p.iconUrl,
    downloads: p.downloads,
    categories: p.categories,
  }
}

function toCfCard(p: CfProject): CardItem {
  return {
    key: `cf-${p.id}`,
    source: 'curseforge',
    id: String(p.id),
    cfId: p.id,
    title: p.name,
    description: p.summary,
    icon: p.logoUrl,
    downloads: p.downloadCount,
    categories: p.categories,
  }
}

/** 图标加载失败时退回到首字母色块，避免出现裂图 */
function IconImage({ src, size, name }: { src?: string; size: number; name?: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    const label = (name ?? '').trim().charAt(0).toUpperCase()
    if (label) {
      return (
        <span className="mod-icon-letter" style={{ fontSize: Math.max(11, Math.round(size * 0.8)) }}>
          {label}
        </span>
      )
    }
    return <Package size={size} />
  }
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
}
