import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Loader2, X } from 'lucide-react'

export interface Option {
  value: string
  label: string
  hint?: string
  disabled?: boolean
}

export function Select({
  value,
  options,
  onChange,
  placeholder = '请选择',
  disabled = false,
  className = '',
}: {
  value: string | null | undefined
  options: Option[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const selected = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    const onDoc = (event: MouseEvent): void => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  return (
    <div className={`select ${open ? 'open' : ''} ${className}`} ref={ref}>
      <button type="button" className="select-trigger" disabled={disabled} onClick={() => setOpen((v) => !v)}>
        <span className="ellipsis" style={{ flex: 1 }}>
          {selected?.label ?? <span className="muted">{placeholder}</span>}
        </span>
        <ChevronDown size={14} className="chev" />
      </button>
      {open && (
        <div className="select-menu">
          {options.length === 0 && <div className="select-option">暂无可选项</div>}
          {options.map((option) => (
            <div
              key={option.value}
              className={`select-option ${option.value === value ? 'selected' : ''}`}
              onClick={() => {
                if (option.disabled) return
                onChange(option.value)
                setOpen(false)
              }}
            >
              <span className="ellipsis" style={{ flex: 1 }}>
                {option.label}
              </span>
              {option.hint && <span className="muted" style={{ fontSize: 11 }}>{option.hint}</span>}
              {option.value === value && <Check size={13} />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return <button type="button" aria-pressed={checked} className={`switch ${checked ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(!checked)} />
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  width = 220,
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  format?: (value: number) => string
  width?: number
}) {
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))
  return (
    <div className="row" style={{ gap: 12, width }}>
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span style={{ fontSize: 12, minWidth: 56, textAlign: 'right', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
        {format ? format(value) : value}
      </span>
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide = false,
  icon,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  icon?: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open, onClose])

  if (!open) return null
  // 挂到 body，避免被页面动画的 transform 影响 fixed 定位
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          {icon && <div className="brand-mark">{icon}</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="modal-title">{title}</div>
            {subtitle && <div className="page-sub">{subtitle}</div>}
          </div>
          <button className="btn icon sm ghost" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function EmptyState({ icon, title, desc, action }: { icon?: ReactNode; title: string; desc?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--dim)' }}>{title}</div>
      {desc && <div style={{ fontSize: 12, maxWidth: 380, lineHeight: 1.6 }}>{desc}</div>}
      {action}
    </div>
  )
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <Loader2 size={size} className="spin" />
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <div className="label">{label}</div>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

export function SegTabs<T extends string>({
  value,
  options,
  onChange,
  className = '',
}: {
  value: T
  options: { value: T; label: string; icon?: ReactNode }[]
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={`tabs ${className}`}>
      {options.map((option) => (
        <button key={option.value} type="button" className={`tab ${option.value === value ? 'active' : ''}`} onClick={() => onChange(option.value)}>
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}
