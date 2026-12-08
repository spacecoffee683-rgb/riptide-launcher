/** 微软旧版 Live 授权码回调解析（纯函数，便于测试） */
export interface MsRedirectResult {
  code?: string
  error?: string
  errorDescription?: string
}

export const MS_WEB_REDIRECT_URI = 'https://login.live.com/oauth20_desktop.srf'

export function parseMsRedirect(url: string): MsRedirectResult | null {
  if (!url.toLowerCase().startsWith(MS_WEB_REDIRECT_URI)) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const code = parsed.searchParams.get('code')
  const error = parsed.searchParams.get('error')
  if (!code && !error) return null
  return {
    code: code ?? undefined,
    error: error ?? undefined,
    errorDescription: parsed.searchParams.get('error_description') ?? undefined,
  }
}
