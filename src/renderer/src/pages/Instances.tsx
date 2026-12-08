import { useMemo, useState } from 'react'
import { Boxes, Clock, FolderOpen, Loader2, Pin, Play, Plus, RefreshCw, Search, Sparkles, ChevronRight, Trash2 } from 'lucide-react'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { formatBytes, formatDuration, loaderLabel, relativeTime, shortVersion } from '../lib/format'
import { CreateInstanceDialog } from '../components/CreateInstanceDialog'
import { EmptyState, Modal, SegTabs } from '../components/ui'

type Filter = 'all' | 'vanilla' | 'modded' | 'pinned'

export function InstancesPage() {  const instances = useApp((s) => s.instances)
  const gameStates = useApp((s) => s.gameStates)
  const launch = useApp((s) => s.launch)
  const toast = useApp((s) => s.toast)
  const refreshInstances = useApp((s) => s.refreshInstances)
  const setPage = useApp((s) => s.setPage)
  const openInstance = useApp((s) => s.openInstance)
  const settings = useApp((s) => s.settings)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<(typeof instances)[number] | null>(null)
  const [deleteFiles, setDeleteFiles] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return instances.filter((i) => {
      if (filter === 'pinned' && !i.pinned) return false
      if (filter === 'vanilla' && i.loader && i.loader.type !== 'vanilla') return false
      if (filter === 'modded' && (!i.loader || i.loader.type === 'vanilla')) return false
      if (!q) return true
      return i.name.toLowerCase().includes(q) || i.versionName.toLowerCase().includes(q) || (i.mcVersion ?? '').toLowerCase().includes(q)
    })
  }, [instances, filter, query])

  const sync = async (): Promise<void> => {
    setSyncing(true)
    try {
      const added = await api.invoke('instances.sync')
      await refreshInstances()
      toast('success', added > 0 ? `已导入 ${added} 个新实例` : '所有已安装版本都已有对应实例')
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    } finally {
      setSyncing(false)
    }
  }

  const runningCount = Object.values(gameStates).filter((s) => s.state === 'running' || s.state === 'starting').length
  const totalPlay = instances.reduce((a, b) => a + b.playTimeMs, 0)
  const totalSize = instances.reduce((a, b) => a + b.totalSizeMb, 0)

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    try {
      await api.invoke('instances.delete', target.id, deleteFiles)
      await refreshInstances()
      toast('success', `已删除实例「${target.name}」`)
    } catch (err) {
      toast('error', String((err as Error)?.message ?? err))
    } finally {
      setDeleteFiles(false)
    }
  }

  return (
    <div className="page fade-up">
      <div className="page-head">
        <div>
          <div className="page-title">实例</div>
          <div className="page-sub">
            共 {instances.length} 个实例 · 累计 {formatDuration(totalPlay)} · 占用 {formatBytes(totalSize * 1024 * 1024)}
            {runningCount > 0 ? ` · ${runningCount} 个正在运行` : ''}
          </div>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={() => void sync()} disabled={syncing}>
            {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />} 同步已安装版本
          </button>
          <button className="btn primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> 新建实例
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 220, maxWidth: 360 }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
          <input className="input" style={{ paddingLeft: 34 }} placeholder="搜索实例、版本…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <SegTabs
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: '全部' },
            { value: 'modded', label: '模组' },
            { value: 'vanilla', label: '原版' },
            { value: 'pinned', label: '收藏' },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="panel" style={{ padding: 10 }}>
          <EmptyState
            icon={<Boxes size={30} />}
            title={instances.length ? '没有匹配的实例' : '还没有实例'}
            desc={instances.length ? '换个关键词或筛选条件试试。' : '新建一个实例，或从本机已有的 .minecraft 目录同步版本。'}
            action={
              <div className="row" style={{ gap: 8 }}>
                <button className="btn primary sm" onClick={() => setCreateOpen(true)}>
                  <Plus size={14} /> 新建实例
                </button>
                <button className="btn sm" onClick={() => setPage('downloads')}>
                  下载版本
                </button>
              </div>
            }
          />
        </div>
      ) : (
        <div className="inst-list">
          {filtered.map((instance) => {
            const state = gameStates[instance.id]?.state
            const running = state === 'running' || state === 'starting'
            return (
              <div
                key={instance.id}
                className="inst-row"
                onClick={() => openInstance(instance.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && openInstance(instance.id)}
              >
                <div className="inst-row-cover" style={{ ['--hue' as string]: instance.colorSeed }}>
                  {instance.icon ? <img src={instance.icon} alt="" /> : <span>{shortVersion(instance.mcVersion || instance.versionName)}</span>}
                </div>
                <div className="inst-row-main">
                  <div className="inst-row-title">
                    <span className="ellipsis">{instance.name}</span>
                    {instance.pinned && (
                      <span className="chip sm" title="已收藏">
                        <Pin size={10} />
                      </span>
                    )}
                    {running && <span className="chip green sm">运行中</span>}
                    {!instance.exists && <span className="chip red sm">版本缺失</span>}
                  </div>
                  <div className="inst-row-tags">
                    <span className="chip sm accent">{loaderLabel(instance.loader?.type)}</span>
                    <span className="chip sm">{instance.mcVersion || instance.versionName}</span>
                    {instance.modCount > 0 && <span className="chip sm">{instance.modCount} 模组</span>}
                    <span className="chip sm">{formatBytes(instance.totalSizeMb * 1024 * 1024)}</span>
                    {settings.gameRoots.length > 1 && (
                      <span className="chip sm" title={instance.gameDir}>
                        {settings.gameRoots.find((g) => g.id === instance.gameRootId)?.name ?? '游戏目录'}
                      </span>
                    )}
                  </div>
                </div>
                <div className="inst-row-meta">
                  <div>
                    <Clock size={12} /> {instance.lastPlayedAt ? relativeTime(instance.lastPlayedAt) : '尚未启动'}
                  </div>
                  <div>
                    <Sparkles size={12} /> {formatDuration(instance.playTimeMs)} · {instance.launchCount} 次
                  </div>
                </div>
                <div className="inst-row-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    className="btn icon sm"
                    title="启动"
                    disabled={running}
                    onClick={() => void launch(instance.id)}
                  >
                    <Play size={13} fill="currentColor" />
                  </button>
                  <button className="btn icon sm" title="打开游戏目录" onClick={() => void api.invoke('instances.openFolder', instance.id)}>
                    <FolderOpen size={13} />
                  </button>
                  <button
                    className="btn icon sm ghost"
                    title={running ? '运行中的实例无法删除' : '删除实例'}
                    disabled={running}
                    onClick={() => {
                      setDeleteFiles(false)
                      setPendingDelete(instance)
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                  <ChevronRight size={16} className="inst-row-chevron" />
                </div>
              </div>
            )
          })}
        </div>
      )}

      <CreateInstanceDialog open={createOpen} onClose={() => setCreateOpen(false)} />

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title="删除实例"
        subtitle="此操作不可撤销"
        icon={<Trash2 size={15} />}
        footer={
          <>
            <button className="btn ghost" onClick={() => setPendingDelete(null)}>
              取消
            </button>
            <button className="btn danger" onClick={() => void confirmDelete()}>
              删除实例
            </button>
          </>
        }
      >
        <div className="col" style={{ gap: 12 }}>
          <div>
            确定要删除实例 <strong>{pendingDelete?.name}</strong> 吗？
          </div>
          <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={deleteFiles} onChange={(event) => setDeleteFiles(event.target.checked)} />
            <span>同时删除启动器创建的游戏目录（存档、模组等）</span>
          </label>
          <div className="hint">导入的共享游戏目录不会被删除，只会移除实例记录。删除后无法恢复。</div>
        </div>
      </Modal>
    </div>
  )
}

