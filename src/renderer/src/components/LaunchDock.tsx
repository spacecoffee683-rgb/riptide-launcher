import { useEffect, useRef } from 'react'
import { ChevronDown, FileText, FolderOpen, Loader2, Play, Square, X } from 'lucide-react'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { formatBytes, formatSpeed } from '../lib/format'

export function LaunchDock() {
  const launchInstanceId = useApp((s) => s.launchInstanceId)
  const instances = useApp((s) => s.instances)
  const gameStates = useApp((s) => s.gameStates)
  const tasks = useApp((s) => s.tasks)
  const gameLogs = useApp((s) => s.gameLogs)
  const showLog = useApp((s) => s.settings.showLogOnLaunch)
  const setCrash = useApp((s) => s.setCrash)
  const logRef = useRef<HTMLDivElement>(null)

  const instance = instances.find((i) => i.id === launchInstanceId)
  const state = launchInstanceId ? gameStates[launchInstanceId] : undefined
  const task = Object.values(tasks)
    .filter((t) => t.kind === 'launch')
    .sort((a, b) => b.startedAt - a.startedAt)[0]
  const logs = (launchInstanceId ? gameLogs[launchInstanceId] : []) ?? []

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [logs.length])

  if (!instance) return null

  const running = state?.state === 'running' || state?.state === 'starting'
  const failed = task?.status === 'error'
  const exited = state?.state === 'exited'
  const label = failed
    ? '启动失败'
    : running
      ? state?.state === 'starting'
        ? '正在初始化游戏…'
        : '游戏运行中'
      : exited
        ? `游戏已退出${state?.code ? `（退出码 ${state.code}）` : ''}`
        : task?.status === 'running'
          ? task.stage
          : '准备中'
  const percent = task && task.total > 0 ? Math.min(100, Math.round((task.current / task.total) * 100)) : task?.status === 'done' ? 100 : 0

  const close = (): void => useApp.setState({ launchInstanceId: null })

  return (
    <div className="dock">
      <div className="dock-head">
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: 9,
            display: 'grid',
            placeItems: 'center',
            background: running ? 'color-mix(in srgb, var(--ok) 22%, transparent)' : 'color-mix(in srgb, var(--accent) 20%, transparent)',
            color: running ? 'var(--ok)' : 'var(--accent)',
          }}
        >
          {running ? <Play size={14} fill="currentColor" /> : failed ? <X size={14} /> : <Loader2 size={14} className={task?.status === 'running' ? 'spin' : ''} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="dock-title ellipsis">{instance.name}</div>
          <div className="dock-sub ellipsis">{label}</div>
        </div>
        <button className="btn icon sm ghost" onClick={close} aria-label="收起">
          <ChevronDown size={16} />
        </button>
      </div>
      <div className="dock-body">
        {task && (task.status === 'running' || task.status === 'error' || task.status === 'done') && (
          <div className="col" style={{ gap: 6 }}>
            <div className="bar">
              <i style={{ width: `${failed ? 100 : Math.max(percent, task.status === 'running' ? 6 : 0)}%`, background: failed ? 'linear-gradient(90deg,#ff7b7b,#ff4d4d)' : undefined }} />
            </div>
            <div className="row" style={{ fontSize: 11, color: 'var(--muted)' }}>
              <span className="ellipsis" style={{ flex: 1 }}>
                {task.stage}
                {task.total > 0 ? ` · ${task.current}/${task.total}` : ''}
              </span>
              <span>{task.speed > 0 ? formatSpeed(task.speed) : task.totalBytes > 0 ? `${formatBytes(task.bytes)} / ${formatBytes(task.totalBytes)}` : ''}</span>
            </div>
            {task.message && failed && (
              <div className="chip red" style={{ height: 'auto', padding: '7px 10px', whiteSpace: 'normal', fontSize: 11.5, lineHeight: 1.5 }}>
                {task.message}
              </div>
            )}
          </div>
        )}

        {showLog && logs.length > 0 && (
          <div ref={logRef} className="log-view dock-log">
            {logs.slice(-60).map((line, index) => (
              <div key={index} className={/ERROR|FATAL|Exception/.test(line) ? 'err' : /WARN/.test(line) ? 'warn' : /Done|started|Loading/.test(line) ? 'ok' : undefined}>
                {line}
              </div>
            ))}
          </div>
        )}

        <div className="row" style={{ gap: 8 }}>
          {running && (
            <button className="btn danger sm" onClick={() => void api.invoke('launch.kill', instance.id)}>
              <Square size={12} fill="currentColor" /> 终止游戏
            </button>
          )}
          {exited && state?.code !== 0 && (
            <button
              className="btn sm"
              onClick={async () => {
                const analysis = await api.invoke('logs.analyze', instance.id)
                setCrash(analysis)
              }}
            >
              <FileText size={13} /> 崩溃分析
            </button>
          )}
          <button className="btn ghost sm" onClick={() => void api.invoke('system.openPath', `${instance.gameDir}\\logs`)}>
            <FolderOpen size={13} /> 日志目录
          </button>
          <div className="spacer" />
          <button className="btn ghost sm" onClick={close}>
            收起
          </button>
        </div>
      </div>
    </div>
  )
}
