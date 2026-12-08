import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Check, Eraser, ExternalLink, Globe, KeyRound, Loader2, Send, Settings2, Sparkles, Square, Trash2 } from 'lucide-react'
import type { AiChatMessage } from '../../../shared/types'
import { AI_PROVIDERS, providerById } from '../../../shared/aiProviders'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { Field, Modal, Slider } from '../components/ui'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  error?: boolean
}

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

export function AssistantPage() {
  const settings = useApp((s) => s.settings)
  const setSettings = useApp((s) => s.setSettings)
  const toast = useApp((s) => s.toast)
  const ai = settings.ai
  const provider = providerById(ai.provider)
  const [mode, setMode] = useState<'api' | 'web'>(ai.apiKey ? 'api' : 'web')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [apiKey, setApiKey] = useState(ai.apiKey)
  const [baseUrl, setBaseUrl] = useState(ai.baseUrl)
  const [model, setModel] = useState(ai.model)
  const [temperature, setTemperature] = useState(ai.temperature)
  const [systemPrompt, setSystemPrompt] = useState(ai.systemPrompt)
  const [protocol, setProtocol] = useState<'openai' | 'anthropic'>(ai.protocol)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string; models?: string[] } | null>(null)
  const [webKey, setWebKey] = useState(0)
  const currentId = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setApiKey(ai.apiKey)
    setBaseUrl(ai.baseUrl)
    setModel(ai.model)
    setTemperature(ai.temperature)
    setSystemPrompt(ai.systemPrompt)
    setProtocol(ai.protocol)
  }, [ai.provider, ai.apiKey, ai.baseUrl, ai.model, ai.temperature, ai.systemPrompt, ai.protocol])

  useEffect(() => {
    const off = api.onEvent((event) => {
      if (event.type === 'ai-token') {
        if (event.payload.id !== currentId.current) return
        setMessages((prev) => {
          const next = [...prev]
          const last = next[next.length - 1]
          if (last && last.role === 'assistant') next[next.length - 1] = { ...last, content: last.content + event.payload.delta }
          return next
        })
      } else if (event.type === 'ai-done') {
        if (event.payload.id !== currentId.current) return
        currentId.current = null
        setStreaming(false)
        if (event.payload.error) {
          setMessages((prev) => {
            const next = [...prev]
            const last = next[next.length - 1]
            if (last && last.role === 'assistant') next[next.length - 1] = { ...last, content: `请求失败：${event.payload.error}`, error: true }
            return next
          })
        }
      }
    })
    return off
  }, [])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages, streaming])

  const hasKey = Boolean(ai.apiKey.trim())
  const modelOptions = useMemo(
    () => [...new Set([...provider.models, ...(testResult?.models ?? [])])],
    [provider, testResult],
  )

  const switchProvider = async (id: string): Promise<void> => {
    if (id === ai.provider && !provider.models.length) return
    const next = providerById(id)
    const keys = { ...ai.apiKeys }
    if (ai.apiKey.trim()) keys[ai.provider] = ai.apiKey.trim()
    const key = keys[id] ?? ''
    await setSettings({
      ai: {
        ...ai,
        provider: id,
        apiKeys: keys,
        apiKey: key,
        baseUrl: next.baseUrl || ai.baseUrl,
        model: next.models[0] ?? ai.model,
        protocol: next.protocol,
      },
    })
    setTestResult(null)
    if (!next.webUrl && mode === 'web') setMode('api')
    setWebKey((value) => value + 1)
  }

  const send = async (): Promise<void> => {
    const content = input.trim()
    if (!content || streaming) return
    if (!hasKey) {
      setMode('web')
      toast('info', `未配置 ${provider.name} 的 API Key，已切换到网页版`)
      return
    }
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    currentId.current = id
    const history: AiChatMessage[] = [
      ...(ai.systemPrompt ? [{ role: 'system' as const, content: ai.systemPrompt }] : []),
      ...messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content },
    ]
    setMessages((prev) => [...prev, { role: 'user', content }, { role: 'assistant', content: '' }])
    setInput('')
    setStreaming(true)
    try {
      await api.invoke('ai.chat', {
        id,
        messages: history,
        apiKey: ai.apiKey,
        baseUrl: ai.baseUrl,
        model: ai.model,
        temperature: ai.temperature,
        protocol: ai.protocol,
      })
    } catch (err) {
      setStreaming(false)
      currentId.current = null
      toast('error', String((err as Error)?.message ?? err))
    }
  }

  const stop = (): void => {
    if (currentId.current) void api.invoke('ai.cancel', currentId.current)
  }

  const saveConfig = async (): Promise<void> => {
    const keys = { ...ai.apiKeys }
    if (apiKey.trim()) keys[ai.provider] = apiKey.trim()
    else delete keys[ai.provider]
    await setSettings({
      ai: {
        ...ai,
        apiKey: apiKey.trim(),
        apiKeys: keys,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        temperature,
        systemPrompt,
        protocol,
        provider: ai.provider,
      },
    })
    toast('success', `${provider.name} 配置已保存`)
    setConfigOpen(false)
    if (apiKey.trim()) setMode('api')
  }

  const testConnection = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const result = await api.invoke('ai.test', apiKey.trim(), baseUrl.trim(), protocol)
      if (result.ok) {
        setTestResult({ ok: true, text: `连接成功，可用模型 ${result.models?.length ?? 0} 个`, models: result.models })
        if (result.models?.length && !result.models.includes(model)) setModel(result.models[0])
      } else {
        setTestResult({ ok: false, text: `连接失败：${result.error ?? '未知错误'}` })
      }
    } catch (err) {
      setTestResult({ ok: false, text: String((err as Error)?.message ?? err) })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="page fade-up">
      <div className="page-head">
        <div>
          <div className="page-title">AI 助手</div>
          <div className="page-sub">DeepSeek / Kimi · 其他服务商可在「自定义」中填写接口（OpenAI 兼容或 Anthropic）</div>
        </div>
        <div className="page-actions">
          <div className="tabs">
            <button className={`tab ${mode === 'api' ? 'active' : ''}`} onClick={() => setMode('api')}>
              <KeyRound size={13} /> API 模式
            </button>
            <button
              className={`tab ${mode === 'web' ? 'active' : ''}`}
              disabled={!provider.webUrl}
              title={provider.webUrl ? undefined : '自定义接口没有内置网页版'}
              onClick={() => setMode('web')}
            >
              <Globe size={13} /> 网页版
            </button>
          </div>
          <button className="btn" onClick={() => setConfigOpen(true)}>
            <Settings2 size={15} /> 配置
          </button>
        </div>
      </div>

      <div className="tabs" style={{ flexWrap: 'wrap' }}>
        {AI_PROVIDERS.map((item) => (
          <button
            key={item.id}
            className={`tab ${ai.provider === item.id ? 'active' : ''}`}
            title={item.note}
            onClick={() => void switchProvider(item.id)}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: item.color,
                boxShadow: `0 0 8px ${item.color}66`,
                flex: 'none',
              }}
            />
            {item.name}
            {ai.apiKeys[item.id] && <Check size={11} />}
          </button>
        ))}
      </div>

      <div className="ai-layout">
        <aside className="col" style={{ gap: 14 }}>
          <section className="panel pad">
            <div className="panel-title" style={{ marginBottom: 10 }}>
              <Bot size={15} className="dim" /> 当前模型
            </div>
            <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <span className="chip accent model-chip">
                {mode === 'api' ? (hasKey ? `${provider.name} · ${ai.model || '未选择模型'}` : `${provider.name} · 未配置 Key`) : `${provider.name} · 网页版`}
              </span>
              {hasKey ? <span className="chip green">API 已配置</span> : null}
            </div>
            <div className="hint" style={{ lineHeight: 1.7 }}>
              {mode === 'web'
                ? `正在加载 ${provider.name} 官方网页版，登录状态保存在启动器内（每个服务商独立）。`
                : hasKey
                  ? `消息直接发送到 ${baseUrl || provider.baseUrl || '你填写的接口'}，不经过启动器服务器。`
                  : `尚未配置 ${provider.name} 的 API Key；可以点「配置」填写 Key，或直接使用网页版登录。`}
            </div>
            <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => setConfigOpen(true)}>
                <KeyRound size={13} /> 配置 API
              </button>
              <button className="btn sm ghost" onClick={() => setMessages([])} disabled={!messages.length}>
                <Trash2 size={13} /> 清空对话
              </button>
            </div>
          </section>

          <section className="panel pad">
            <div className="panel-title" style={{ marginBottom: 8 }}>
              <Sparkles size={15} className="dim" /> 可以这样问
            </div>
            <div className="col" style={{ gap: 6 }}>
              {[
                '帮我分析这份崩溃日志：java.lang.NoClassDefFoundError',
                '1.20.1 装 200 个模组，内存分配多少合适？',
                'Forge 和 NeoForge 有什么区别，我该选哪个？',
                '写一个 3×3 合成配方，用红石和铁锭做时钟',
              ].map((text) => (
                <button
                  key={text}
                  className="btn ghost sm"
                  style={{ justifyContent: 'flex-start', height: 'auto', padding: '8px 10px', whiteSpace: 'normal', textAlign: 'left', fontSize: 11.5 }}
                  onClick={() => setInput(text)}
                >
                  {text}
                </button>
              ))}
            </div>
          </section>
        </aside>

        <section className="panel chat-panel">
          {mode === 'api' ? (
            <>
              <div className="chat-list" ref={listRef}>
                {messages.length === 0 && (
                  <div className="empty" style={{ padding: 40 }}>
                    <Bot size={34} />
                    <div>{provider.name} 助手</div>
                    <div className="hint">
                      {hasKey
                        ? `当前模型：${ai.model || '未选择'}。可以帮你排查启动问题、解释模组报错、写数据包配方或规划整合包。`
                        : `请先在配置中填写 ${provider.name} 的 API Key，或切换到网页版登录。`}
                    </div>
                  </div>
                )}
                {messages.map((message, index) => (
                  <div key={index} className={`chat-msg ${message.role}`}>
                    <div className="chat-avatar">{message.role === 'user' ? '我' : 'AI'}</div>
                    <div className="chat-bubble" style={message.error ? { borderColor: 'color-mix(in srgb, var(--danger) 45%, transparent)' } : undefined}>
                      {message.content || (streaming && index === messages.length - 1 ? '思考中…' : '')}
                    </div>
                  </div>
                ))}
              </div>
              <div className="chat-input">
                <textarea
                  className="chat-textarea"
                  placeholder={hasKey ? '输入问题，Enter 发送，Shift+Enter 换行' : `请先配置 ${provider.name} 的 API Key，或切换到网页版`}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void send()
                    }
                  }}
                />
                {streaming ? (
                  <button className="btn danger" style={{ height: 46 }} onClick={stop}>
                    <Square size={14} fill="currentColor" /> 停止
                  </button>
                ) : (
                  <button className="btn primary" style={{ height: 46 }} disabled={!input.trim()} onClick={() => void send()}>
                    <Send size={15} /> 发送
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                {provider.webUrl ? (
                  createElement('webview', {
                    key: `${webKey}-${provider.id}`,
                    src: provider.webUrl,
                    partition: `persist:ai-${provider.id}`,
                    allowpopups: 'true',
                    useragent: WEB_UA,
                    style: { flex: 1, width: '100%', border: 'none', background: '#fff' },
                  })
                ) : (
                  <div className="empty" style={{ padding: 40 }}>
                    <Globe size={30} />
                    <div>{provider.name} 没有内置网页地址</div>
                    <div className="hint">请在「配置」里填写接口地址与 API Key，使用 API 模式。</div>
                  </div>
                )}
              </div>
              <div className="row" style={{ padding: '8px 12px', borderTop: '1px solid var(--stroke)', gap: 8 }}>
                <span className="hint">网页版由 {provider.name} 官方提供，登录状态会保存在启动器内；部分站点可能限制内嵌浏览器，可改用浏览器打开。</span>
                <div className="spacer" />
                <button className="btn sm ghost" onClick={() => setWebKey((value) => value + 1)}>
                  <Eraser size={13} /> 重新加载
                </button>
                {provider.webUrl && (
                  <button className="btn sm" onClick={() => void api.invoke('system.openExternal', provider.webUrl)}>
                    <ExternalLink size={13} /> 在浏览器打开
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <Modal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title={`${provider.name} 配置`}
        subtitle={provider.note ?? 'API Key 只保存在本地，不会经过启动器服务器'}
        icon={<Settings2 size={15} />}
        footer={
          <>
            <button className="btn ghost" onClick={() => setConfigOpen(false)}>
              取消
            </button>
            <button className="btn primary" onClick={() => void saveConfig()}>
              保存配置
            </button>
          </>
        }
      >
        <div className="col" style={{ gap: 14 }}>
          <Field
            label="API Key"
            hint={
              provider.apiKeyUrl
                ? `在 ${provider.name} 控制台创建，保存在本地配置文件中。`
                : '填写你的 API Key，保存在本地配置文件中。'
            }
          >
            <div className="row" style={{ gap: 8 }}>
              <input
                className="input mono"
                style={{ flex: 1 }}
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
              />
              {provider.apiKeyUrl && (
                <button className="btn sm" onClick={() => void api.invoke('system.openExternal', provider.apiKeyUrl)}>
                  <ExternalLink size={13} /> 获取 Key
                </button>
              )}
            </div>
          </Field>
          {provider.id === 'custom' && (
            <Field label="接口协议">
              <select className="input" value={protocol} onChange={(e) => setProtocol(e.target.value as 'openai' | 'anthropic')}>
                <option value="openai">OpenAI 兼容（/chat/completions）</option>
                <option value="anthropic">Anthropic Messages（/v1/messages）</option>
              </select>
            </Field>
          )}
          <Field label="接口地址" hint={provider.baseUrl ? `默认 ${provider.baseUrl}` : '例如 https://api.example.com/v1'}>
            <input
              className="input mono"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={provider.baseUrl || 'https://api.example.com/v1'}
            />
          </Field>
          <div className="row" style={{ gap: 10 }}>
            <div style={{ flex: 1 }}>
              <Field label="模型">
                <input className="input mono" value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider.models[0] ?? 'model-name'} list="ai-model-list" />
                <datalist id="ai-model-list">
                  {modelOptions.map((id) => (
                    <option key={id} value={id} />
                  ))}
                </datalist>
              </Field>
            </div>
            <div style={{ flex: '0 0 160px' }}>
              <div className="label" style={{ marginBottom: 8 }}>
                温度
              </div>
              <Slider value={temperature} min={0} max={1.5} step={0.1} onChange={setTemperature} format={(v) => v.toFixed(1)} width={150} />
            </div>
          </div>
          <Field label="系统提示词">
            <textarea className="textarea" style={{ minHeight: 90 }} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} />
          </Field>
          <div className="row" style={{ gap: 10 }}>
            <button className="btn sm" disabled={testing || !apiKey.trim()} onClick={() => void testConnection()}>
              {testing ? <Loader2 size={13} className="spin" /> : <Check size={13} />} 测试连接
            </button>
            {testResult && (
              <span className="hint" style={{ color: testResult.ok ? 'var(--ok)' : 'var(--danger)' }}>
                {testResult.text}
              </span>
            )}
          </div>
        </div>
      </Modal>
    </div>
  )
}
