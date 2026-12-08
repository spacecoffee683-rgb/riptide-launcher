import { useEffect, useMemo, useState } from 'react'
import { Boxes, Loader2, Plus } from 'lucide-react'
import type { JavaInfo, LocalVersion } from '../../../shared/types'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { Field, Modal, Select, Slider, Switch } from './ui'
import { loaderLabel, memoryLabel, versionTypeLabel } from '../lib/format'

export function CreateInstanceDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated?: (instanceId: string) => void
}) {
  const settings = useApp((s) => s.settings)
  const javaList = useApp((s) => s.javaList) as JavaInfo[]
  const toast = useApp((s) => s.toast)
  const setPage = useApp((s) => s.setPage)
  const refreshInstances = useApp((s) => s.refreshInstances)
  const [versions, setVersions] = useState<LocalVersion[]>([])
  const [versionId, setVersionId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [isolated, setIsolated] = useState(true)
  const [memory, setMemory] = useState(settings.memoryMb)
  const [javaPath, setJavaPath] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const rootId = settings.activeGameRootId ?? settings.gameRoots[0]?.id
  const rootName = settings.gameRoots.find((g) => g.id === rootId)?.name ?? '默认目录'

  useEffect(() => {
    if (!open) return
    setError('')
    setBusy(false)
    api
      .invoke('versions.local', rootId)
      .then((list) => {
        setVersions(list)
        if (!versionId && list.length) {
          setVersionId(list[0].id)
          setName((prev) => prev || list[0].id)
        }
      })
      .catch((err) => setError(String((err as Error)?.message ?? err)))
  }, [open, rootId])

  const versionOptions = useMemo(
    () =>
      versions.map((v) => ({
        value: v.id,
        label: v.id,
        hint: `${loaderLabel(v.loader)} · ${versionTypeLabel(v.type)}`,
      })),
    [versions],
  )

  const javaOptions = useMemo(
    () => [
      { value: '', label: '自动选择（推荐）' },
      ...javaList.map((j) => ({ value: j.path, label: `Java ${j.major} · ${j.vendor}`, hint: j.arch })),
    ],
    [javaList],
  )

  const submit = async (): Promise<void> => {
    if (!versionId) {
      setError('请选择要创建的版本')
      return
    }
    setBusy(true)
    setError('')
    try {
      const instance = await api.invoke('instances.create', {
        name: name.trim() || versionId,
        versionId,
        gameRootId: rootId,
        memoryMb: memory,
        javaPath: javaPath || null,
        isolated,
      })
      toast('success', `实例「${instance.name}」已创建`)
      await refreshInstances()
      onCreated?.(instance.id)
      onClose()
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新建实例"
      subtitle={`基于 ${rootName} 中已安装的版本`}
      icon={<Boxes size={15} />}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={busy || !versions.length} onClick={() => void submit()}>
            {busy ? <Loader2 size={15} className="spin" /> : <Plus size={15} />} 创建实例
          </button>
        </>
      }
    >
      <div className="col" style={{ gap: 16 }}>
        {versions.length === 0 ? (
          <div className="empty">
            <Boxes size={30} />
            <div>当前游戏目录里还没有可用版本</div>
            <button
              className="btn primary sm"
              onClick={() => {
                onClose()
                setPage('downloads')
              }}
            >
              去下载游戏版本
            </button>
          </div>
        ) : (
          <>
            <Field label="游戏版本">
              <Select
                value={versionId}
                options={versionOptions}
                onChange={(value) => {
                  setVersionId(value)
                  if (!name || name === versionId) setName(value)
                }}
              />
            </Field>
            <Field label="实例名称">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={versionId ?? '例如 生存服 1.21'} />
            </Field>
            <div className="col" style={{ gap: 8 }}>
              <div className="row">
                <div style={{ flex: 1 }}>
                  <div className="label">最大内存</div>
                  <div className="hint">大型整合包建议 6–8 GB，原版 2–4 GB 足够</div>
                </div>
                <Slider value={memory} min={1024} max={Math.min(32768, Math.max(8192, Math.round((4096 * 4) / 1024) * 1024))} step={512} onChange={setMemory} format={memoryLabel} width={240} />
              </div>
            </div>
            <Field label="Java 运行时">
              <Select value={javaPath} options={javaOptions} onChange={setJavaPath} />
            </Field>
            <div className="row" style={{ gap: 14 }}>
              <div style={{ flex: 1 }}>
                <div className="label">版本隔离</div>
                <div className="hint">开启后实例拥有独立的 mods / saves / 配置，互不干扰（推荐）</div>
              </div>
              <Switch checked={isolated} onChange={setIsolated} />
            </div>
          </>
        )}
        {error && (
          <div className="chip red" style={{ height: 'auto', padding: '9px 12px', whiteSpace: 'normal', lineHeight: 1.55, fontSize: 12 }}>
            {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
