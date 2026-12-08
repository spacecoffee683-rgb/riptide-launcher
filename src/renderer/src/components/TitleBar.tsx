import { useEffect, useState } from 'react'
import { Minus, Square, X, Copy, Waves } from 'lucide-react'
import { api } from '../lib/bridge'

export function TitleBar() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    api.invoke('window.isMaximized').then(setMaximized).catch(() => undefined)
    const off = api.onEvent((event) => {
      if (event.type === 'window-state') setMaximized(event.payload.maximized)
    })
    return off
  }, [])

  return (
    <div className="titlebar">
      <div className="brand">
        <div className="brand-mark">
          <Waves size={15} strokeWidth={2.6} />
        </div>
        <span className="brand-name gradient-text">RIPTIDE</span>
        <span className="brand-ver">v0.4.3</span>
      </div>
      <div className="titlebar-drag" />
      <div className="win-controls">
        <button className="win-btn" onClick={() => api.invoke('window.control', 'minimize')} aria-label="最小化">
          <Minus size={15} />
        </button>
        <button className="win-btn" onClick={() => api.invoke('window.control', 'maximize')} aria-label="最大化">
          {maximized ? <Copy size={13} /> : <Square size={12} />}
        </button>
        <button className="win-btn close" onClick={() => api.invoke('window.control', 'close')} aria-label="关闭">
          <X size={15} />
        </button>
      </div>
    </div>
  )
}
