import { AlertTriangle, FileText, Lightbulb } from 'lucide-react'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { Modal } from './ui'

export function CrashDialog() {
  const crash = useApp((s) => s.crash)
  const setCrash = useApp((s) => s.setCrash)

  if (!crash) return null
  return (
    <Modal
      open={Boolean(crash)}
      onClose={() => setCrash(null)}
      title={crash.title}
      subtitle={`日志来源：${crash.kind === 'crash-report' ? '崩溃报告' : crash.kind === 'log' ? 'latest.log' : '退出状态'}`}
      icon={<AlertTriangle size={15} />}
      wide
      footer={
        <>
          {crash.filePath && (
            <button className="btn" onClick={() => void api.invoke('system.openPath', crash.filePath!)}>
              <FileText size={15} /> 打开日志文件
            </button>
          )}
          <button className="btn primary" onClick={() => setCrash(null)}>
            我知道了
          </button>
        </>
      }
    >
      <div className="col" style={{ gap: 14 }}>
        <div className="panel soft" style={{ padding: 14, borderRadius: 13, fontSize: 12.5, lineHeight: 1.65 }}>{crash.summary}</div>
        {crash.causes.length > 0 && (
          <div className="col" style={{ gap: 10 }}>
            {crash.causes.map((cause, index) => (
              <div key={index} className="panel soft" style={{ padding: 14, borderRadius: 13 }}>
                <div className="row" style={{ gap: 8, marginBottom: 6 }}>
                  <Lightbulb size={15} style={{ color: 'var(--warn)' }} />
                  <span style={{ fontSize: 13, fontWeight: 700 }}>{cause.title}</span>
                </div>
                <div className="hint" style={{ fontSize: 12 }}>
                  {cause.detail}
                </div>
                <div className="hint" style={{ fontSize: 12, marginTop: 6, color: 'var(--dim)' }}>
                  建议：{cause.suggestion}
                </div>
              </div>
            ))}
          </div>
        )}
        <div>
          <div className="section-title">日志末尾</div>
          <pre className="log-view" style={{ maxHeight: 260 }}>
            {(crash.logTail || '（没有可用的日志内容）')
              .split('\n')
              .map((line) => line)
              .join('\n')}
          </pre>
        </div>
      </div>
    </Modal>
  )
}
