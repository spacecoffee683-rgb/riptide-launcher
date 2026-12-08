import { useEffect, useRef, useState } from 'react'
import { Globe, BadgeCheck, Cloud, ExternalLink, KeyRound, Loader2, LogIn, ShieldCheck, User } from 'lucide-react'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { Field, Modal, SegTabs } from './ui'

type Tab = 'offline' | 'microsoft' | 'authlib'

interface DeviceCode {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useApp((s) => s.settings)
  const build = useApp((s) => s.build)
  const setSettings = useApp((s) => s.setSettings)
  const toast = useApp((s) => s.toast)
  const [tab, setTab] = useState<Tab>('offline')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [device, setDevice] = useState<DeviceCode | null>(null)
  const [polling, setPolling] = useState(false)
  const [clientId, setClientId] = useState(settings.microsoftClientId)
  const [customClientId, setCustomClientId] = useState(Boolean(settings.microsoftClientId))
  const [authlibUrl, setAuthlibUrl] = useState('https://littleskin.cn/api/yggdrasil')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const stopRef = useRef(false)

  const accounts = settings.accounts
  const selectedId = settings.selectedAccountId

  useEffect(() => {
    if (!open) {
      stopRef.current = true
      setPolling(false)
      setDevice(null)
      setError('')
    }
  }, [open])

  useEffect(() => {
    if (!polling || !device) return
    stopRef.current = false
    let timer: ReturnType<typeof setInterval> | null = null
    const tick = async (): Promise<void> => {
      try {
        const result = await api.invoke('account.msPoll', device.deviceCode)
        if (stopRef.current) return
        if (result !== 'pending') {
          stopRef.current = true
          if (timer) clearInterval(timer)
          setPolling(false)
          setDevice(null)
          toast('success', `欢迎，${result.name}`)
          const next = await api.invoke('account.list')
          setSettings({ accounts: next, selectedAccountId: result.id }).catch(() => undefined)
          onClose()
        }
      } catch (err) {
        stopRef.current = true
        if (timer) clearInterval(timer)
        setPolling(false)
        setError(String((err as Error)?.message ?? err))
      }
    }
    timer = setInterval(() => void tick(), Math.max(3000, device.interval || 5000))
    void tick()
    return () => {
      stopRef.current = true
      if (timer) clearInterval(timer)
    }
  }, [polling, device, onClose, setSettings, toast])

  const addOffline = async (): Promise<void> => {
    if (!name.trim()) {
      setError('请输入玩家名称')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api.invoke('account.addOffline', name.trim())
      const next = await api.invoke('account.list')
      const created = next[next.length - 1]
      await setSettings({ accounts: next, selectedAccountId: created?.id })
      toast('success', `已添加离线账号 ${name.trim()}`)
      setName('')
      onClose()
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setBusy(false)
    }
  }

  const startMicrosoft = async (): Promise<void> => {
    setError('')
    const useCustom = customClientId || !build.msClientIdBuiltIn
    const effective = useCustom ? clientId.trim() : ''
    if (!effective && !build.msClientIdBuiltIn) {
      setError('请输入 Microsoft 客户端 ID，或使用内置了 ID 的构建版本')
      return
    }
    setBusy(true)
    try {
      if (effective !== (settings.microsoftClientId ?? '')) {
        await setSettings({ microsoftClientId: effective })
      }
      const code = await api.invoke('account.msStart')
      setDevice(code)
      setPolling(true)
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setBusy(false)
    }
  }

  const loginWeb = async (): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      const account = await api.invoke('account.msWebLogin')
      toast('success', `欢迎，${account.name}`)
      const next = await api.invoke('account.list')
      await setSettings({ accounts: next, selectedAccountId: account.id })
      onClose()
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setBusy(false)
    }
  }

  const addAuthlib = async (): Promise<void> => {    setError('')
    setBusy(true)
    try {
      const account = await api.invoke('account.addAuthlib', authlibUrl.trim(), username.trim(), password)
      const next = await api.invoke('account.list')
      await setSettings({ accounts: next, selectedAccountId: account.id })
      toast('success', `已登录 ${account.name}`)
      setPassword('')
      onClose()
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setBusy(false)
    }
  }

  const selectAccount = async (id: string): Promise<void> => {
    try {
      await api.invoke('account.select', id)
      await setSettings({ selectedAccountId: id })
      onClose()
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    }
  }

  const removeAccount = async (id: string): Promise<void> => {
    await api.invoke('account.remove', id)
    const next = await api.invoke('account.list')
    await setSettings({ accounts: next })
  }

  return (
    <Modal open={open} onClose={onClose} title="账号管理" subtitle="离线、微软正版与外置登录（authlib-injector）" icon={<LogIn size={15} />} wide>
      <div className="col" style={{ gap: 18 }}>
        {accounts.length > 0 && (
          <div className="col" style={{ gap: 8 }}>
            <div className="section-title">已添加的账号</div>
            {accounts.map((account) => (
              <div key={account.id} className={`account-item ${account.id === selectedId ? 'active' : ''}`}>
                <div className="avatar" style={{ width: 32, height: 32 }}>
                  {account.type === 'microsoft' ? <Cloud size={16} /> : account.type === 'authlib' ? <BadgeCheck size={16} /> : account.name.slice(0, 1).toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{account.name}</div>
                  <div className="muted" style={{ fontSize: 11 }}>
                    {{ offline: '离线账号', authlib: `外置登录 · ${account.authlibUrl ?? ''}`, microsoft: '微软正版' }[account.type]}
                  </div>
                </div>
                {account.id === selectedId ? (
                  <span className="chip green">当前使用</span>
                ) : (
                  <button className="btn sm" onClick={() => void selectAccount(account.id)}>
                    使用
                  </button>
                )}
                <button className="btn sm danger" onClick={() => void removeAccount(account.id)}>
                  删除
                </button>
              </div>
            ))}
          </div>
        )}

        <SegTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'offline', label: '离线登录', icon: <User size={13} /> },
            { value: 'microsoft', label: '微软正版', icon: <Cloud size={13} /> },
            { value: 'authlib', label: '外置登录', icon: <ShieldCheck size={13} /> },
          ]}
        />

        {tab === 'offline' && (
          <div className="col" style={{ gap: 14 }}>
            <Field label="玩家名称" hint="离线模式不会验证密码，适合单机与局域网联机；进入服务器需要服务器允许离线登录。">
              <input className="input" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} placeholder="例如 Steve" onKeyDown={(e) => e.key === 'Enter' && void addOffline()} />
            </Field>
            <button className="btn primary" disabled={busy} onClick={() => void addOffline()}>
              {busy ? <Loader2 size={15} className="spin" /> : <User size={15} />} 添加离线账号
            </button>
          </div>
        )}

        {tab === 'microsoft' && (
          <div className="col" style={{ gap: 14 }}>
            <div className="col" style={{ gap: 8 }}>
              <button className="btn primary" disabled={busy} onClick={() => void loginWeb()}>
                {busy ? <Loader2 size={15} className="spin" /> : <Globe size={15} />} 网页登录（无需 Azure 应用）
              </button>
              <div className="hint">
                在启动器内打开微软官方登录页，登录完成后自动返回。使用公开的社区客户端 ID，不需要自己注册 Azure；
                该方式借用了公开应用身份，微软条款不保证允许，存在被限制的风险，请自行判断是否使用。
              </div>
            </div>
            <div style={{ height: 1, background: 'var(--stroke)' }} />
            <div className="hint">或者，使用自己的 Azure 公共客户端 ID 走设备代码登录：</div>
            {build.msClientIdBuiltIn && !customClientId ? (
              <div className="col" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className="chip green">已内置客户端 ID（尾号 {build.msClientIdTail}）</span>
                  <button className="btn sm ghost" onClick={() => setCustomClientId(true)}>
                    使用自定义 ID
                  </button>
                </div>
                <div className="hint">当前构建已内置微软登录 Client ID，直接点击下方按钮即可登录，无需再注册 Azure 应用。</div>
              </div>
            ) : (
              <Field
                label="Microsoft 客户端 ID（Azure 应用）"
                hint={
                  build.msClientIdBuiltIn
                    ? `留空则使用内置 ID（尾号 ${build.msClientIdTail}）；也可以填写自己的 Azure 公共客户端 ID 覆盖。`
                    : '当前构建未内置客户端 ID。请在 Azure 门户注册公共客户端应用，启用「允许公共客户端流」并填入客户端 ID；或使用带内置 ID 的构建版本。'
                }
              >
                <input
                  className="input"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder={build.msClientIdBuiltIn ? `留空使用内置 ID（尾号 ${build.msClientIdTail}）` : 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'}
                />
                {build.msClientIdBuiltIn && (
                  <button
                    className="btn sm ghost"
                    style={{ alignSelf: 'flex-start', marginTop: 4 }}
                    onClick={() => {
                      setCustomClientId(false)
                      setClientId('')
                    }}
                  >
                    改回使用内置 ID
                  </button>
                )}
              </Field>
            )}
            {device ? (
              <div className="col" style={{ gap: 12 }}>
                <div className="hint">请在浏览器中打开下面的地址，并输入此代码完成登录：</div>
                <div className="code-box">{device.userCode}</div>
                <button className="btn" onClick={() => void api.invoke('system.openExternal', device.verificationUri)}>
                  <ExternalLink size={15} /> 打开 {device.verificationUri}
                </button>
                <div className="hint row" style={{ gap: 6 }}>
                  {polling ? <Loader2 size={13} className="spin" /> : null}
                  {polling ? '正在等待授权…' : '登录流程已结束'}
                </div>
              </div>
            ) : (
              <button
                className="btn primary"
                disabled={busy || (customClientId && !clientId.trim()) || (!customClientId && !build.msClientIdBuiltIn && !clientId.trim())}
                onClick={() => void startMicrosoft()}
              >
                {busy ? <Loader2 size={15} className="spin" /> : <Cloud size={15} />} 使用设备代码登录
              </button>
            )}
          </div>
        )}

        {tab === 'authlib' && (
          <div className="col" style={{ gap: 14 }}>
            <Field label="认证服务器地址" hint="适用于 LittleSkin、Blessing Skin 等支持 Yggdrasil 的服务器（authlib-injector 会自动下载）。">
              <input className="input" value={authlibUrl} onChange={(e) => setAuthlibUrl(e.target.value)} placeholder="https://example.com/api/yggdrasil" />
            </Field>
            <div className="row" style={{ gap: 8 }}>
              {[
                { name: 'LittleSkin', url: 'https://littleskin.cn/api/yggdrasil' },
                { name: 'Blessing Skin', url: 'https://skin.prinzeugen.net/api/yggdrasil' },
              ].map((preset) => (
                <button key={preset.name} className="btn sm" onClick={() => setAuthlibUrl(preset.url)}>
                  {preset.name}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 12 }}>
              <div style={{ flex: 1 }}>
                <Field label="邮箱 / 角色名">
                  <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} />
                </Field>
              </div>
              <div style={{ flex: 1 }}>
                <Field label="密码">
                  <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void addAuthlib()} />
                </Field>
              </div>
            </div>
            <button className="btn primary" disabled={busy || !authlibUrl.trim() || !username.trim()} onClick={() => void addAuthlib()}>
              {busy ? <Loader2 size={15} className="spin" /> : <KeyRound size={15} />} 登录外置账号
            </button>
          </div>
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
