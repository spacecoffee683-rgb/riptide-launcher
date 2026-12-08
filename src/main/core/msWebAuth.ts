import { BrowserWindow } from 'electron'
import { MS_WEB_REDIRECT_URI, parseMsRedirect } from './msRedirect'

/**
 * 旧版 Live Connect 客户端 ID（Minecraft for Windows 时代公开使用）。
 * 走 login.live.com 的授权码流程，不需要自己注册 Azure 应用。
 * 注意：这是借用公开应用身份，微软条款不保证允许，存在被限制的风险。
 */
export const LEGACY_MS_CLIENT_ID = '00000000402b5328'

const SCOPE = 'XboxLive.signin offline_access'
const AUTHORIZE_URL = 'https://login.live.com/oauth20_authorize.srf'
const TOKEN_URL = 'https://login.live.com/oauth20_token.srf'

// 微软登录页对 Electron 默认 UA 可能弹环境异常，使用普通 Chrome UA
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

export interface MsWebTokens {
  accessToken: string
  refreshToken?: string
  expiresIn: number
}

function authorizeUrl(): string {
  const params = new URLSearchParams({
    client_id: LEGACY_MS_CLIENT_ID,
    response_type: 'code',
    redirect_uri: MS_WEB_REDIRECT_URI,
    scope: SCOPE,
    prompt: 'select_account',
  })
  return `${AUTHORIZE_URL}?${params.toString()}`
}

async function exchangeCode(code: string): Promise<MsWebTokens> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: LEGACY_MS_CLIENT_ID,
      redirect_uri: MS_WEB_REDIRECT_URI,
      grant_type: 'authorization_code',
      code,
      scope: SCOPE,
    }).toString(),
  })
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
    error_description?: string
  }
  if (!res.ok || !json.access_token) {
    throw new Error(`微软登录令牌交换失败：${json.error_description ?? json.error ?? `HTTP ${res.status}`}`)
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresIn: Number(json.expires_in ?? 3600),
  }
}

/** 用内置公开客户端 ID 打开微软登录窗口，捕获授权码并换取令牌 */
export function startMicrosoftWebLogin(): Promise<MsWebTokens> {
  return new Promise<MsWebTokens>((resolve, reject) => {
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const win = new BrowserWindow({
      width: 520,
      height: 780,
      parent,
      modal: Boolean(parent),
      show: true,
      title: '登录 Microsoft 账号',
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        partition: 'persist:tide-microsoft',
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    })
    win.webContents.setUserAgent(CHROME_UA)

    let settled = false
    const timer = setTimeout(() => fail(new Error('微软登录超时，请重试')), 5 * 60 * 1000)

    function cleanup(): void {
      clearTimeout(timer)
      try {
        win.destroy()
      } catch {
        /* 窗口可能已被用户关闭 */
      }
    }

    function fail(err: Error): void {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    }

    function succeed(code: string): void {
      if (settled) return
      settled = true
      cleanup()
      void exchangeCode(code).then(resolve, reject)
    }

    const check = (_event: unknown, url: string): void => {
      const result = parseMsRedirect(url)
      if (!result) return
      if (result.error) {
        fail(new Error(`微软登录失败：${result.errorDescription ?? result.error}`))
      } else if (result.code) {
        succeed(result.code)
      }
    }

    win.webContents.on('will-redirect', (event, url) => check(event, url))
    win.webContents.on('will-navigate', (event, url) => check(event, url))
    win.webContents.on('did-navigate', (_event, url) => check(_event, url))
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.on('closed', () => {
      if (!settled) fail(new Error('已取消微软登录'))
    })

    void win.loadURL(authorizeUrl()).catch((err) => fail(new Error(`无法打开微软登录页：${String((err as Error)?.message ?? err)}`)))
  })
}
