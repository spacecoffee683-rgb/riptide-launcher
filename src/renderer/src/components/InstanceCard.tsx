import type { CSSProperties } from 'react'
import { Clock, FolderOpen, Pin, Play, Sparkles } from 'lucide-react'
import type { InstanceView } from '../../../shared/types'
import { loaderLabel, relativeTime, formatDuration } from '../lib/format'

export function InstanceCard({
  instance,
  running,
  onOpen,
  onLaunch,
  onOpenFolder,
}: {
  instance: InstanceView
  running: boolean
  onOpen: () => void
  onLaunch: () => void
  onOpenFolder: () => void
}) {
  return (
    <article className="inst-card" style={{ '--hue': instance.colorSeed } as CSSProperties} onClick={onOpen}>
      <div className="inst-cover">
        {instance.icon ? (
          <img
            src={instance.icon}
            alt=""
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0 }}
          />
        ) : (
          <span className="ver">{instance.mcVersion || instance.versionName}</span>
        )}
        {instance.pinned && (
          <span className="pin">
            <Pin size={11} />
          </span>
        )}
        <div className="inst-actions">
          <button
            className="btn icon sm"
            title="启动"
            onClick={(e) => {
              e.stopPropagation()
              onLaunch()
            }}
          >
            <Play size={13} fill="currentColor" />
          </button>
          <button
            className="btn icon sm"
            title="打开目录"
            onClick={(e) => {
              e.stopPropagation()
              onOpenFolder()
            }}
          >
            <FolderOpen size={13} />
          </button>
        </div>
        {running && (
          <span className="chip green sm" style={{ position: 'absolute', left: 10, top: 10, zIndex: 2 }}>
            运行中
          </span>
        )}
      </div>
      <div className="inst-body">
        <div className="inst-name ellipsis">
          <span className="ellipsis">{instance.name}</span>
        </div>
        <div className="inst-tags">
          <span className="chip sm accent">{loaderLabel(instance.loader?.type)}</span>
          <span className="chip sm">{instance.mcVersion || instance.versionName}</span>
          {instance.modCount > 0 && <span className="chip sm">{instance.modCount} 模组</span>}
          {!instance.exists && <span className="chip sm red">版本缺失</span>}
        </div>
        <div className="inst-foot">
          <Clock size={11} />
          <span>{instance.lastPlayedAt ? relativeTime(instance.lastPlayedAt) : '尚未启动'}</span>
          <span style={{ opacity: 0.4 }}>·</span>
          <span>{formatDuration(instance.playTimeMs)}</span>
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 5, alignItems: 'center' }}>
            <Sparkles size={11} />
            {instance.totalSizeMb > 0 ? `${instance.totalSizeMb} MB` : '—'}
          </span>
        </div>
      </div>
    </article>
  )
}
