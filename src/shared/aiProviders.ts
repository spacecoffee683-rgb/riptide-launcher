export type AiProtocol = 'openai' | 'anthropic'

export interface AiProvider {
  id: string
  name: string
  protocol: AiProtocol
  baseUrl: string
  webUrl: string
  apiKeyUrl: string
  models: string[]
  color: string
  note?: string
}

/** 内置只保留 DeepSeek 与 Kimi；其他服务商统一用「自定义」填写接口 */
export const AI_PROVIDERS: AiProvider[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com',
    webUrl: 'https://chat.deepseek.com/',
    apiKeyUrl: 'https://platform.deepseek.com/api_keys',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    color: '#4d6bfe',
  },
  {
    id: 'kimi',
    name: 'Kimi',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    webUrl: 'https://kimi.moonshot.cn/',
    apiKeyUrl: 'https://platform.moonshot.cn/console/api-keys',
    models: ['kimi-k2-0711-preview', 'moonshot-v1-32k', 'moonshot-v1-8k'],
    color: '#8b5cf6',
  },
  {
    id: 'custom',
    name: '自定义',
    protocol: 'openai',
    baseUrl: '',
    webUrl: '',
    apiKeyUrl: '',
    models: [],
    color: '#94a3b8',
    note: '填写任意 OpenAI 兼容或 Anthropic 接口（GPT / GLM / Claude / Grok 等）',
  },
]

export const KNOWN_AI_PROVIDERS = AI_PROVIDERS.map((provider) => provider.id)

export function providerById(id: string | undefined | null): AiProvider {
  return AI_PROVIDERS.find((provider) => provider.id === id) ?? AI_PROVIDERS[0]
}
