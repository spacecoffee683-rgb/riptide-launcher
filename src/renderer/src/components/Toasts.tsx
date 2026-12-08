import { X } from 'lucide-react'
import { useApp } from '../store'

export function Toasts() {
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismissToast)

  return (
    <div className="toast-stack">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          <span className="dot" />
          <div style={{ flex: 1 }}>{toast.message}</div>
          <button className="btn icon sm ghost" style={{ width: 22, height: 22 }} onClick={() => dismiss(toast.id)} aria-label="关闭">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  )
}
