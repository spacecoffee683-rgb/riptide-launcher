import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Account } from '../../shared/types'
import { authlibDir } from './paths'
import { store } from './store'
import { BUILT_IN_MS_CLIENT_ID } from './buildInfo'
import { LEGACY_MS_CLIENT_ID, startMicrosoftWebLogin } from './msWebAuth'
import { downloadAll, fetchJson } from './net'
import type { TaskHandle } from './tasks'

// ---------------------------------------------------------------------------
// 离线账号
// ---------------------------------------------------------------------------

export function offlineUuid(name: string): string {
  const hash = createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest()
  hash[6] = (hash[6] & 0x0f) | 0x30
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createOfflineAccount(name: string): Account {
  const trimmed = name.trim() || 'Steve'
  return {
    id: randomUUID(),
    name: trimmed,
    type: 'offline',
    uuid: offlineUuid(trimmed),
    accessToken: '0'.repeat(32),
    createdAt: Date.now(),
  }
}

// ---------------------------------------------------------------------------
// 微软账号（OAuth 设备代码流 + Xbox Live + Minecraft Services）
// ---------------------------------------------------------------------------

const MS_SCOPE = 'XboxLive.signin offline_access'

export interface DeviceCodeInfo {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

function clientId(): string {
  const custom = store.get().microsoftClientId?.trim()
  const id = custom || BUILT_IN_MS_CLIENT_ID
  if (!id) {
    throw new Error('尚未配置 Microsoft 客户端 ID。请在「设置 → 账号」中填写 Azure 应用（公共客户端）的客户端 ID，或使用内置了 ID 的构建版本。')
  }
  return id
}

async function postForm(url: string, body: Record<string, string>, headers: Record<string, string> = {}): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(body).toString(),
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { status: res.status, json }
}

export async function msStartDeviceCode(): Promise<DeviceCodeInfo> {
  const { status, json } = await postForm('https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode', {
    client_id: clientId(),
    scope: MS_SCOPE,
  })
  if (status >= 400) throw new Error(`微软登录初始化失败：${String(json.error_description ?? json.error ?? status)}`)
  return {
    deviceCode: String(json.device_code),
    userCode: String(json.user_code),
    verificationUri: String(json.verification_uri),
    expiresIn: Number(json.expires_in ?? 900),
    interval: Number(json.interval ?? 5) * 1000,
  }
}

async function xboxAuthenticate(accessToken: string): Promise<{ token: string; uhs: string }> {
  const res = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${accessToken}` },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    }),
  })
  const json = (await res.json()) as { Token?: string; DisplayClaims?: { xui?: { uhs: string }[] }; [k: string]: unknown }
  if (!res.ok || !json.Token) throw new Error(`Xbox Live 认证失败：${String((json as { [k: string]: unknown }).message ?? res.status)}`)
  return { token: json.Token, uhs: json.DisplayClaims?.xui?.[0]?.uhs ?? '' }
}

async function xstsAuthorize(xblToken: string): Promise<{ token: string; uhs: string }> {
  const res = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    }),
  })
  const json = (await res.json()) as { Token?: string; DisplayClaims?: { xui?: { uhs: string }[] }; XErr?: number; [k: string]: unknown }
  if (json.XErr === 2148916233) throw new Error('该微软账号尚未创建 Xbox 档案，请先在 xbox.com 登录一次')
  if (json.XErr === 2148916238) throw new Error('该账号属于未成年人的家庭组，需要成人账号同意')
  if (!res.ok || !json.Token) throw new Error(`Xbox 安全令牌获取失败（${String(json.XErr ?? res.status)}）`)
  return { token: json.Token, uhs: json.DisplayClaims?.xui?.[0]?.uhs ?? '' }
}

async function minecraftLogin(xsts: { token: string; uhs: string }): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await fetch('https://api.minecraftservices.com/authentication/login_with_xbox', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identityToken: `XBL3.0 x=${xsts.uhs};${xsts.token}` }),
  })
  const json = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!res.ok || !json.access_token) throw new Error(`Minecraft 服务登录失败（HTTP ${res.status}）`)
  return { accessToken: json.access_token, expiresIn: json.expires_in ?? 86400 }
}

async function fetchProfile(accessToken: string): Promise<{ id: string; name: string; skins?: { url: string; state: string }[] }> {
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  })
  if (res.status === 404) throw new Error('该微软账号未拥有 Minecraft Java 版')
  if (!res.ok) throw new Error(`获取 Minecraft 档案失败（HTTP ${res.status}）`)
  return (await res.json()) as { id: string; name: string; skins?: { url: string; state: string }[] }
}

function dashUuid(id: string): string {
  const clean = id.replace(/-/g, '')
  if (clean.length !== 32) return id
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`
}

async function completeMicrosoftLogin(accessToken: string, refreshToken?: string, extra: Partial<Account> = {}): Promise<Account> {
  const xbl = await xboxAuthenticate(accessToken)
  const xsts = await xstsAuthorize(xbl.token)
  const mc = await minecraftLogin(xsts)
  const profile = await fetchProfile(mc.accessToken)
  const skin = profile.skins?.find((s) => s.state === 'ACTIVE')
  return {
    id: randomUUID(),
    name: profile.name,
    type: 'microsoft',
    uuid: dashUuid(profile.id),
    accessToken: mc.accessToken,
    refreshToken,
    skinUrl: skin?.url,
    expiresAt: Date.now() + mc.expiresIn * 1000,
    createdAt: Date.now(),
    ...extra,
  }
}

/** 旧版 Live 授权码 + 内嵌登录窗口（无需注册 Azure） */
export async function loginMicrosoftWeb(): Promise<Account> {
  const tokens = await startMicrosoftWebLogin()
  return completeMicrosoftLogin(tokens.accessToken, tokens.refreshToken, {
    msWeb: true,
    msClientId: LEGACY_MS_CLIENT_ID,
  })
}

/** 轮询设备代码登录结果；pending 表示用户尚未完成 */
export async function msPollDeviceCode(deviceCode: string): Promise<Account | 'pending'> {
  const { status, json } = await postForm('https://login.microsoftonline.com/consumers/oauth2/v2.0/token', {
    client_id: clientId(),
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    device_code: deviceCode,
  })
  if (status >= 400) {
    if (json.error === 'authorization_pending') return 'pending'
    if (json.error === 'slow_down') return 'pending'
    throw new Error(`微软登录失败：${String(json.error_description ?? json.error ?? status)}`)
  }
  if (!json.access_token) return 'pending'
  return completeMicrosoftLogin(String(json.access_token), json.refresh_token ? String(json.refresh_token) : undefined, {
    msWeb: false,
    msClientId: clientId(),
  })
}

export async function refreshMicrosoft(account: Account): Promise<Account> {
  if (!account.refreshToken) return account
  const client = account.msClientId?.trim() || clientId()
  const endpoint = account.msWeb
    ? 'https://login.live.com/oauth20_token.srf'
    : 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
  const { status, json } = await postForm(endpoint, {
    client_id: client,
    grant_type: 'refresh_token',
    refresh_token: account.refreshToken,
    scope: MS_SCOPE,
  })
  if (status >= 400 || !json.access_token) throw new Error('微软账号令牌刷新失败，请重新登录')
  const fresh = await completeMicrosoftLogin(String(json.access_token), json.refresh_token ? String(json.refresh_token) : account.refreshToken, {
    msWeb: account.msWeb,
    msClientId: client,
  })
  return { ...fresh, id: account.id, createdAt: account.createdAt }
}

// ---------------------------------------------------------------------------
// 外置登录（Authlib-Injector / Yggdrasil）
// ---------------------------------------------------------------------------

export const AUTHLIB_PRESETS = [
  { name: 'LittleSkin', url: 'https://littleskin.cn/api/yggdrasil' },
  { name: 'Blessing Skin', url: 'https://skin.prinzeugen.net/api/yggdrasil' },
]

export async function authlibLogin(url: string, username: string, password: string, task?: TaskHandle): Promise<Account> {
  const base = url.replace(/\/+$/, '')
  task?.update({ stage: '验证外置账号' })
  const res = await fetch(`${base}/authserver/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'Riptide/0.3' },
    body: JSON.stringify({
      username,
      password,
      clientToken: randomUUID(),
      agent: { name: 'Minecraft', version: 1 },
      requestUser: true,
    }),
  })
  const json = (await res.json().catch(() => ({}))) as {
    accessToken?: string
    clientToken?: string
    selectedProfile?: { id: string; name: string }
    availableProfiles?: { id: string; name: string }[]
    errorMessage?: string
  }
  if (!res.ok || !json.accessToken) throw new Error(json.errorMessage ?? `外置登录失败（HTTP ${res.status}）`)
  const profile = json.selectedProfile ?? json.availableProfiles?.[0]
  if (!profile) throw new Error('该账号没有可用的角色')
  return {
    id: randomUUID(),
    name: profile.name,
    type: 'authlib',
    uuid: dashUuid(profile.id),
    accessToken: json.accessToken,
    authlibUrl: base,
    createdAt: Date.now(),
  }
}

export async function refreshAuthlib(account: Account): Promise<Account> {
  if (!account.authlibUrl || !account.accessToken) return account
  const res = await fetch(`${account.authlibUrl.replace(/\/+$/, '')}/authserver/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'Riptide/0.3' },
    body: JSON.stringify({ accessToken: account.accessToken, clientToken: randomUUID(), requestUser: true }),
  })
  if (!res.ok) return account
  const json = (await res.json().catch(() => ({}))) as { accessToken?: string; selectedProfile?: { id: string; name: string } }
  if (!json.accessToken) return account
  return {
    ...account,
    accessToken: json.accessToken,
    name: json.selectedProfile?.name ?? account.name,
    uuid: json.selectedProfile ? dashUuid(json.selectedProfile.id) : account.uuid,
  }
}

/** 确保 authlib-injector 可用，返回 jar 路径 */
export async function ensureAuthlibInjector(task?: TaskHandle): Promise<string> {
  const dir = authlibDir()
  const cached = require('node:fs').readdirSync(dir).filter((f: string) => /^authlib-injector.*\.jar$/i.test(f)) as string[]
  if (cached.length) return join(dir, cached.sort().pop()!)
  task?.update({ stage: '下载 authlib-injector' })
  const release = await fetchJson<{ tag_name: string; assets: { name: string; browser_download_url: string; size: number }[] }>(
    'https://api.github.com/repos/yushijinhun/authlib-injector/releases/latest',
    { mirror: false },
  )
  const asset = release.assets.find((a) => /\.jar$/i.test(a.name) && !/sources|javadoc/i.test(a.name))
  if (!asset) throw new Error('无法获取 authlib-injector 下载地址')
  const dest = join(dir, `authlib-injector-${release.tag_name}.jar`)
  if (!existsSync(dest)) {
    const { failed } = await downloadAll([{ url: asset.browser_download_url, dest, size: asset.size, mirror: false, label: 'authlib-injector' }], { task })
    if (failed.length) throw new Error('authlib-injector 下载失败')
  }
  return dest
}
