import { DownloadCloud, Loader2, X } from 'lucide-react'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { formatBytes } from '../lib/format'

export function TaskMini() {
  const tasks = useApp((s) => s.tasks)
  const launchInstanceId = useApp((s) => s.launchInstanceId)
  const items = Object.values(tasks)
    .filter((t) => t.status === 'running' && t.kind !== 'launch')
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, 3)

  if (!items.length) return null
  return (
    <div className="task-mini">
      {items.map((task) => {
        const percent = task.total > 0 ? Math.round((task.current / task.total) * 100) : 0
        return (
          <div key={task.id} className="task-mini-item">
            <div className="task-mini-title">
              {task.kind === 'install' ? <DownloadCloud size={13} /> : <Loader2 size={13} className="spin" />}
              <span className="ellipsis">{task.title}</span>
              <button className="btn icon sm ghost" style={{ width: 20, height: 20 }} onClick={() => void api.invoke('task.cancel', task.id)}>
                <X size={12} />
              </button>
            </div>
            <div className="bar" style={{ height: 4 }}>
              <i style={{ width: `${Math.max(percent, 4)}%` }} />
            </div>
            <div className="row" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
              <span className="ellipsis" style={{ flex: 1 }}>
                {task.stage}
              </span>
              <span>{task.speed > 0 ? `${formatBytes(task.speed)}/s` : `${percent}%`}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}
