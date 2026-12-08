// 内置 AI 助手（OpenAI Chat Completions / Anthropic Messages 两种协议）
import type { AiChatMessage } from '../../shared/types'

interface ChatRequest {
  id: string
  messages: AiChatMessage[]
  apiKey: string
  baseUrl: string
  model: string
  temperature: number
  protocol?: 'openai' | 'anthropic'
}

const running = new Map<string, AbortController>()

export interface AiCallbacks {
  onToken: (id: string, delta: string) => void
  onDone: (id: string, payload: { aborted?: boolean; error?: string }) => void
}

function normalizeBase(baseUrl: string, fallback = 'https://api.deepseek.com'): string {
  return (baseUrl.trim() || fallback).replace(/\/+$/, '').replace(/\/v1$/, '')
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  let detail = text.slice(0, 300)
  try {
    const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string }
    if (typeof json.error === 'string') detail = json.error
    else detail = json.error?.message ?? json.message ?? detail
  } catch {
    /* 保留原始文本 */
  }
  return detail || res.statusText
}

async function streamOpenAi(req: ChatRequest, ctrl: AbortController, callbacks: AiCallbacks): Promise<void> {
  const res = await fetch(`${normalizeBase(req.baseUrl)}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: `Bearer ${req.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: req.model || 'deepseek-chat',
      messages: req.messages,
      temperature: Number.isFinite(req.temperature) ? req.temperature : 0.7,
      stream: true,
    }),
    signal: ctrl.signal,
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}：${await readError(res)}`)
  if (!res.body) throw new Error('响应没有内容')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        const json = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] }
        const delta = json.choices?.[0]?.delta?.content
        if (delta) callbacks.onToken(req.id, delta)
      } catch {
        /* 忽略非 JSON 心跳 */
      }
    }
  }
}

async function streamAnthropic(req: ChatRequest, ctrl: AbortController, callbacks: AiCallbacks): Promise<void> {
  const system = req.messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n')
  const messages = req.messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({ role: message.role, content: message.content }))

  const res = await fetch(`${normalizeBase(req.baseUrl, 'https://api.anthropic.com')}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'x-api-key': req.apiKey.trim(),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: req.model || 'claude-sonnet-4-5',
      max_tokens: 4096,
      temperature: Number.isFinite(req.temperature) ? Math.min(1, req.temperature) : 0.7,
      ...(system ? { system } : {}),
      messages,
      stream: true,
    }),
    signal: ctrl.signal,
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}：${await readError(res)}`)
  if (!res.body) throw new Error('响应没有内容')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        const json = JSON.parse(payload) as {
          type?: string
          delta?: { type?: string; text?: string }
          error?: { message?: string }
        }
        if (json.type === 'error') throw new Error(json.error?.message ?? 'Anthropic 返回错误')
        if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta' && json.delta.text) {
          callbacks.onToken(req.id, json.delta.text)
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('Anthropic')) throw err
        /* 忽略非 JSON 心跳 */
      }
    }
  }
}

export async function streamChat(req: ChatRequest, callbacks: AiCallbacks): Promise<void> {
  if (!req.apiKey.trim()) throw new Error('尚未配置 API Key')
  const ctrl = new AbortController()
  running.set(req.id, ctrl)
  try {
    if (req.protocol === 'anthropic') await streamAnthropic(req, ctrl, callbacks)
    else await streamOpenAi(req, ctrl, callbacks)
    callbacks.onDone(req.id, {})
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      callbacks.onDone(req.id, { aborted: true })
    } else {
      callbacks.onDone(req.id, { error: String((err as Error)?.message ?? err) })
    }
  } finally {
    running.delete(req.id)
  }
}

export function cancelChat(id: string): void {
  const ctrl = running.get(id)
  if (ctrl) ctrl.abort()
}

export async function testApiKey(
  apiKey: string,
  baseUrl: string,
  protocol: 'openai' | 'anthropic' = 'openai',
): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  try {
    const anthropic = protocol === 'anthropic'
    const url = `${normalizeBase(baseUrl, anthropic ? 'https://api.anthropic.com' : 'https://api.deepseek.com')}${anthropic ? '/v1/models' : '/models'}`
    const res = await fetch(url, {
      headers: anthropic
        ? { 'x-api-key': apiKey.trim(), 'anthropic-version': '2023-06-01', Accept: 'application/json' }
        : { Authorization: `Bearer ${apiKey.trim()}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) {
      const detail = await readError(res)
      return { ok: false, error: res.status === 401 ? 'API Key 无效或已过期' : `HTTP ${res.status}：${detail}` }
    }
    const json = (await res.json()) as { data?: { id: string }[] }
    return { ok: true, models: (json.data ?? []).map((model) => model.id) }
  } catch (err) {
    return { ok: false, error: String((err as Error)?.message ?? err) }
  }
}

export { normalizeBase }
