import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { DownloadSource } from '../../shared/types'
import { store } from './store'
import type { TaskHandle } from './tasks'

// ---------------------------------------------------------------------------
// 下载源 URL 重写
// ---------------------------------------------------------------------------

const BMCLAPI = 'https://bmclapi2.bangbang93.com'

// 只有元数据接口在国内不可达，其余（依赖库 / 资源 / 日志配置）优先直连官方 CDN。
const OFFICIAL_TO_BMCLAPI: [RegExp, string][] = [
  [/^https:\/\/piston-meta\.mojang\.com/i, BMCLAPI],
  [/^https:\/\/launchermeta\.mojang\.com/i, BMCLAPI],
  [/^https:\/\/launcher\.mojang\.com/i, BMCLAPI],
  [/^https:\/\/maven\.fabricmc\.net/i, `${BMCLAPI}/maven`],
  [/^https:\/\/meta\.fabricmc\.net/i, `${BMCLAPI}/fabric-meta`],
  [/^https:\/\/meta\.quiltmc\.org/i, `${BMCLAPI}/quilt-meta`],
  [/^https:\/\/maven\.minecraftforge\.net/i, `${BMCLAPI}/maven`],
  [/^https:\/\/files\.minecraftforge\.net\/maven/i, `${BMCLAPI}/maven`],
  [/^https:\/\/maven\.neoforged\.net\/releases/i, `${BMCLAPI}/maven`],
  [/^https:\/\/api\.modrinth\.com/i, 'https://mod.mcimirror.top/modrinth'],
]

const BMCLAPI_TO_OFFICIAL: [RegExp, string][] = [
  [/^https:\/\/bmclapi2?\.bangbang93\.com\/assets/i, 'https://resources.download.minecraft.net'],
  [/^https:\/\/bmclapi2?\.bangbang93\.com\/maven/i, 'https://libraries.minecraft.net'],
  [/^https:\/\/bmclapi2?\.bangbang93\.com\/fabric-meta/i, 'https://meta.fabricmc.net'],
  [/^https:\/\/bmclapi2?\.bangbang93\.com\/quilt-meta/i, 'https://meta.quiltmc.org'],
  [/^https:\/\/bmclapi2?\.bangbang93\.com\/modrinth/i, 'https://api.modrinth.com'],
  [/^https:\/\/bmclapi2?\.bangbang93\.com/i, 'https://launchermeta.mojang.com'],
]

export interface MirrorOptions {
  source?: DownloadSource
  custom?: string
}

function currentMirror(): MirrorOptions {
  const s = store.get()
  return { source: s.downloadSource, custom: s.customMirror }
}

export function rewriteUrl(url: string, opts: MirrorOptions = currentMirror()): string {
  const source = opts.source ?? 'bmclapi'
  if (source === 'official') {
    let out = url
    for (const [re, rep] of BMCLAPI_TO_OFFICIAL) out = out.replace(re, rep)
    return out
  }
  if (source === 'custom' && opts.custom) {
    const base = opts.custom.replace(/\/+$/, '')
    if (/bangbang93|mojang|minecraft\.net|fabricmc|modrinth/i.test(url)) {
      // 自定义镜像：把官方域名整体替换为镜像根
      return url
        .replace(/^https:\/\/(piston-meta|launchermeta|launcher|piston-data)\.mojang\.com/i, base)
        .replace(/^https:\/\/resources\.download\.minecraft\.net/i, `${base}/assets`)
        .replace(/^https:\/\/libraries\.minecraft\.net/i, `${base}/maven`)
        .replace(/^https:\/\/api\.modrinth\.com/i, `${base}/modrinth`)
    }
    return url
  }
  let out = url
  for (const [re, rep] of OFFICIAL_TO_BMCLAPI) out = out.replace(re, rep)
  return out
}

export function alternateUrl(url: string): string | null {
  const s = store.get()
  if (s.downloadSource === 'bmclapi') {
    for (const [re, rep] of BMCLAPI_TO_OFFICIAL) {
      if (re.test(url)) return url.replace(re, rep)
    }
  } else if (s.downloadSource === 'official') {
    for (const [re, rep] of OFFICIAL_TO_BMCLAPI) {
      if (re.test(url)) return url.replace(re, rep)
    }
  }
  return null
}

function mavenPathFrom(url: string): string | null {
  const match = url.match(/^https:\/\/(?:libraries\.minecraft\.net|bmclapi2?\.bangbang93\.com\/maven)\/(.+)$/i)
  return match ? match[1] : null
}

/** 官方 CDN → 国内镜像的备用地址 */
function bmclapiFallback(url: string): string | null {
  if (/^https:\/\/libraries\.minecraft\.net/i.test(url)) return url.replace(/^https:\/\/libraries\.minecraft\.net/i, `${BMCLAPI}/maven`)
  if (/^https:\/\/resources\.download\.minecraft\.net/i.test(url)) return url.replace(/^https:\/\/resources\.download\.minecraft\.net/i, `${BMCLAPI}/assets`)
  if (/^https:\/\/piston-data\.mojang\.com/i.test(url)) return url.replace(/^https:\/\/piston-data\.mojang\.com/i, BMCLAPI)
  if (/^https:\/\/maven\.minecraftforge\.net/i.test(url)) return url.replace(/^https:\/\/maven\.minecraftforge\.net/i, `${BMCLAPI}/maven`)
  return null
}

/** 一次下载可尝试的镜像候选（顺序：首选地址 → Maven Central 镜像 → 官方/备用） */
export function downloadCandidates(url: string, allowMirror = true): string[] {
  const out: string[] = [rewriteUrl(url)]
  const mavenPath = mavenPathFrom(url)
  if (allowMirror && mavenPath) {
    out.push(`https://maven.aliyun.com/repository/public/${mavenPath}`)
  }
  if (allowMirror) {
    // Forge / NeoForge 官方 Maven 在国内很慢，优先尝试镜像，再回退官方
    if (/^(https:\/\/maven\.minecraftforge\.net|https:\/\/files\.minecraftforge\.net\/maven|https:\/\/maven\.neoforged\.net\/releases)/i.test(url)) {
      out.push(url)
    }
    const fallback = bmclapiFallback(url)
    if (fallback) out.push(fallback)
  }
  return [...new Set(out)]
}

// ---------------------------------------------------------------------------
// JSON 请求
// ---------------------------------------------------------------------------

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': 'Riptide/0.3 (Minecraft launcher)',
  Accept: 'application/json',
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export async function fetchText(url: string, opts: { timeout?: number; retries?: number; mirror?: boolean } = {}): Promise<string> {
  const timeout = opts.timeout ?? 20000
  const retries = opts.retries ?? 2
  let lastErr: unknown
  const urls = [rewriteUrl(url)]
  if (opts.mirror !== false) {
    const alt = alternateUrl(url)
    if (alt) urls.push(alt)
  }
  for (let attempt = 0; attempt <= retries; attempt++) {
    for (let i = 0; i < urls.length; i++) {
      const target = urls[i]
      const ctrl = new AbortController()
      const perTry = i === 0 ? timeout : Math.min(timeout, 12000)
      const timer = setTimeout(() => ctrl.abort(), perTry)
      try {
        const res = await fetch(target, { headers: DEFAULT_HEADERS, signal: ctrl.signal, redirect: 'follow' })
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
        return await res.text()
      } catch (err) {
        lastErr = err
      } finally {
        clearTimeout(timer)
      }
    }
    if (attempt < retries) await sleep(400 * (attempt + 1))
  }
  throw new Error(`请求失败：${url}（${String((lastErr as Error)?.message ?? lastErr)}）`)
}

export async function fetchJson<T>(url: string, opts: { timeout?: number; retries?: number; mirror?: boolean } = {}): Promise<T> {
  const text = await fetchText(url, opts)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`返回内容不是合法 JSON：${url}`)
  }
}

// ---------------------------------------------------------------------------
// 文件下载
// ---------------------------------------------------------------------------

export interface DownloadItem {
  url: string
  dest: string
  sha1?: string
  size?: number
  /** 允许换源重试 */
  mirror?: boolean
  label?: string
}

export interface DownloadStats {
  done: number
  total: number
  bytes: number
  totalBytes: number
}

export function sha1File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha1')
    const { createReadStream } = require('node:fs') as typeof import('node:fs')
    const stream = createReadStream(path)
    stream.on('data', (d) => hash.update(d))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

async function verifyFile(item: DownloadItem): Promise<boolean> {
  if (!existsSync(item.dest)) return false
  if (!item.sha1) {
    try {
      return statSync(item.dest).size > 0
    } catch {
      return false
    }
  }
  try {
    const actual = await sha1File(item.dest)
    return actual.toLowerCase() === item.sha1.toLowerCase()
  } catch {
    return false
  }
}

async function downloadOne(item: DownloadItem, signal: AbortSignal, onBytes: (n: number) => void): Promise<void> {
  const tmp = `${item.dest}.tide-tmp`
  mkdirSync(dirname(item.dest), { recursive: true })
  const urls = downloadCandidates(item.url, item.mirror !== false)
  let lastErr: unknown = null
  for (const target of urls) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) throw new Error('已取消')
      const ctrl = new AbortController()
      const onAbort = (): void => ctrl.abort()
      signal.addEventListener('abort', onAbort, { once: true })
      let idleTimer: NodeJS.Timeout | null = null
      let totalTimer: NodeJS.Timeout | null = null
      const armIdle = (): void => {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => ctrl.abort(), 30_000)
      }
      armIdle()
      totalTimer = setTimeout(() => ctrl.abort(), 8 * 60 * 1000)
      try {
        const res = await fetch(target, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': DEFAULT_HEADERS['User-Agent'] } })
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
        await new Promise<void>((resolve, reject) => {
          const ws = createWriteStream(tmp)
          const reader = res.body!.getReader()
          const pump = (): void => {
            reader
              .read()
              .then(({ done, value }) => {
                if (done) {
                  ws.end(() => resolve())
                  return
                }
                armIdle()
                onBytes(value.byteLength)
                if (!ws.write(Buffer.from(value))) ws.once('drain', pump)
                else pump()
              })
              .catch((err) => {
                ws.destroy()
                reject(err)
              })
          }
          ws.on('error', reject)
          pump()
        })
        if (item.sha1) {
          const actual = await sha1File(tmp)
          if (actual.toLowerCase() !== item.sha1.toLowerCase()) throw new Error('SHA1 校验失败')
        }
        try {
          rmSync(item.dest, { force: true })
        } catch {
          /* ignore */
        }
        renameSync(tmp, item.dest)
        return
      } catch (err) {
        lastErr = err
        try {
          rmSync(tmp, { force: true })
        } catch {
          /* ignore */
        }
      } finally {
        if (idleTimer) clearTimeout(idleTimer)
        if (totalTimer) clearTimeout(totalTimer)
        signal.removeEventListener('abort', onAbort)
      }
    }
  }
  throw lastErr ?? new Error('下载失败')
}

export interface DownloadOptions {
  concurrency?: number
  task?: TaskHandle
  onProgress?: (stats: DownloadStats) => void
  signal?: AbortSignal
  /** 跳过校验直接下载 */
  force?: boolean
}

export async function downloadAll(items: DownloadItem[], opts: DownloadOptions = {}): Promise<{ failed: DownloadItem[] }> {
  const concurrency = Math.max(1, Math.min(32, opts.concurrency ?? store.get().concurrency ?? 8))
  const totalBytes = items.reduce((a, b) => a + (b.size ?? 0), 0)
  const stats: DownloadStats = { done: 0, total: items.length, bytes: 0, totalBytes }
  const task = opts.task
  task?.setTotal(items.length)
  task?.update({ totalBytes })

  const queue = [...items]
  const failed: DownloadItem[] = []
  const ctrl = new AbortController()
  opts.signal?.addEventListener('abort', () => ctrl.abort())
  let completedCount = 0

  async function worker(): Promise<void> {
    for (;;) {
      const item = queue.shift()
      if (!item) return
      if (ctrl.signal.aborted) return
      const ok = await verifyFile(item)
      if (ok) {
        completedCount++
        stats.done++
        if (item.size) stats.bytes += item.size
        task?.addCurrent(1)
        opts.onProgress?.(stats)
        continue
      }
      try {
        await downloadOne(item, ctrl.signal, (n) => {
          stats.bytes += n
          task?.addBytes(n)
          opts.onProgress?.(stats)
        })
        completedCount++
        stats.done++
        task?.addCurrent(1)
        opts.onProgress?.(stats)
      } catch (err) {
        if (ctrl.signal.aborted) return
        failed.push(item)
        console.error('[download] 失败', item.label ?? item.url, String((err as Error)?.message ?? err))
        task?.log(`下载失败 ${item.label ?? item.url}：${String((err as Error)?.message ?? err)}`)
        task?.addCurrent(1)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()))

  // 失败重试一轮（降低并发，减少限流）
  if (failed.length && !ctrl.signal.aborted) {
    const retryItems = failed.splice(0, failed.length)
    task?.log(`有 ${retryItems.length} 个文件下载失败，正在重试…`)
    for (const item of retryItems) {
      try {
        await downloadOne(item, ctrl.signal, (n) => {
          stats.bytes += n
          task?.addBytes(n)
          opts.onProgress?.(stats)
        })
        stats.done++
        task?.addCurrent(1)
      } catch {
        failed.push(item)
      }
      await sleep(120)
    }
  }

  return { failed }
}

export async function ensureFileFromUrl(url: string, dest: string, sha1?: string, task?: TaskHandle): Promise<void> {
  const { failed } = await downloadAll([{ url, dest, sha1, label: dest.split(/[\\/]/).pop() }], { task })
  if (failed.length) throw new Error(`下载失败：${url}`)
}

/** 简单并发映射（用于解析/扫描等异步任务） */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const i = cursor++
      if (i >= items.length) return
      out[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return out
}

export async function readJsonFile<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return null
  }
}

export async function writeJsonFile(path: string, data: unknown): Promise<void> {
  mkdirSync(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(data, null, 2), 'utf8')
}

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

export { BMCLAPI }
export { sleep }
export const urlJoin = joinUrl
