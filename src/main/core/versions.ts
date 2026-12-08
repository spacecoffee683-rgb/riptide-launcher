import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { LoaderType, RemoteVersion } from '../../shared/types'
import type { ArgsPair, Library, VersionJson } from './mcTypes'
import { findVersionJson, libraryKey } from './mcTypes'
import { fetchJson, readJsonFile, sleep, writeJsonFile } from './net'
import { cacheDir } from './paths'

const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'

export interface VersionManifest {
  latest: { release: string; snapshot: string }
  versions: RemoteVersion[]
}

let manifestCache: { data: VersionManifest; at: number } | null = null
let refreshing = false

/** 后台静默刷新版本列表（不阻塞启动/安装） */
async function refreshManifestInBackground(): Promise<void> {
  if (refreshing) return
  refreshing = true
  try {
    const data = await fetchJson<VersionManifest>(VERSION_MANIFEST, { timeout: 120000, retries: 1 })
    if (data?.versions?.length) {
      manifestCache = { data, at: Date.now() }
      await writeJsonFile(join(cacheDir(), 'version_manifest_v2.json'), { at: Date.now(), data })
    }
  } catch {
    /* 静默失败，继续使用缓存 */
  } finally {
    refreshing = false
  }
}

export async function getVersionManifest(force = false): Promise<VersionManifest> {
  const now = Date.now()
  const diskCache = join(cacheDir(), 'version_manifest_v2.json')
  if (!force && manifestCache && now - manifestCache.at < 10 * 60 * 1000) return manifestCache.data

  // 优先读磁盘缓存：安装流程不必等待慢速镜像
  if (!force || !manifestCache) {
    const cached = await readJsonFile<{ at: number; data: VersionManifest }>(diskCache)
    if (cached?.data?.versions?.length) {
      manifestCache = { data: cached.data, at: cached.at }
      if (now - cached.at > 60 * 60 * 1000) void refreshManifestInBackground()
      return cached.data
    }
  }

  try {
    const data = await fetchJson<VersionManifest>(VERSION_MANIFEST, { timeout: 120000, retries: 1 })
    if (!data?.versions?.length) throw new Error('版本列表为空')
    manifestCache = { data, at: now }
    await writeJsonFile(diskCache, { at: now, data })
    return data
  } catch (err) {
    const cached = await readJsonFile<{ at: number; data: VersionManifest }>(diskCache)
    if (cached?.data?.versions?.length) {
      manifestCache = { data: cached.data, at: cached.at }
      return cached.data
    }
    throw err
  }
}

export async function getVersionDetail(version: RemoteVersion | string): Promise<{ json: VersionJson; url: string }> {
  let url = typeof version === 'string' ? version : version.url
  const versionId = typeof version === 'string' ? version : version.id
  const manifest = await getVersionManifest()
  if (typeof version === 'string') {
    const found = manifest.versions.find((v) => v.id === version)
    if (!found) throw new Error(`版本列表中找不到 ${version}`)
    url = found.url
  }
  if (!url) throw new Error('无法确定版本清单地址')

  const diskCache = join(cacheDir(), 'versions', `${versionId}.json`)
  try {
    const json = await fetchJson<VersionJson>(url, { timeout: 120000, retries: 1 })
    if (!json?.id) throw new Error('版本 JSON 无效')
    await writeJsonFile(diskCache, json)
    return { json, url }
  } catch (err) {
    const cached = await readJsonFile<VersionJson>(diskCache)
    if (cached?.id) return { json: cached, url }
    throw err
  }
}

// ---------------------------------------------------------------------------
// 本地版本解析（含 inheritsFrom 合并）
// ---------------------------------------------------------------------------

export interface VersionEntry {
  id: string
  dir: string
  json: VersionJson
}

export interface ResolvedVersion {
  id: string
  type: string
  mainClass: string
  minecraftArguments?: string
  arguments?: ArgsPair
  libraries: Library[]
  assetIndex?: VersionJson['assetIndex']
  assets: string
  javaVersion?: { component: string; majorVersion: number }
  logging?: VersionJson['logging']
  jarPath: string | null
  jarVersionDir: string | null
  chain: VersionEntry[]
  raw: VersionJson
  loader: LoaderType
  loaderVersion?: string
  mcVersion: string
}

const entriesCache = new Map<string, { mtime: number; entry: VersionEntry }>()

function readEntry(root: string, versionId: string): VersionEntry | null {
  const jsonPath = findVersionJson(root, versionId)
  if (!jsonPath) return null
  const dir = join(jsonPath, '..')
  let mtime = 0
  try {
    mtime = statSync(jsonPath).mtimeMs
  } catch {
    mtime = 0
  }
  const cached = entriesCache.get(jsonPath)
  if (cached && cached.mtime === mtime) return cached.entry
  let json: VersionJson
  try {
    // 同步读取（版本 JSON 很小）
    const raw = require('node:fs').readFileSync(jsonPath, 'utf8') as string
    json = JSON.parse(raw) as VersionJson
  } catch {
    return null
  }
  const entry: VersionEntry = { id: versionId, dir, json }
  entriesCache.set(jsonPath, { mtime, entry })
  return entry
}

function mergeArgs(parent: ArgsPair | undefined, child: ArgsPair | undefined): ArgsPair | undefined {
  if (!parent && !child) return undefined
  return {
    game: [...(parent?.game ?? []), ...(child?.game ?? [])],
    jvm: [...(parent?.jvm ?? []), ...(child?.jvm ?? [])],
  }
}

export function detectLoader(entries: VersionEntry[]): { loader: LoaderType; loaderVersion?: string; mcVersion: string } {
  let loader: LoaderType = 'vanilla'
  let loaderVersion: string | undefined
  for (const entry of entries) {
    for (const lib of entry.json.libraries ?? []) {
      const coord = lib.name.split('@')[0].split(':')
      const groupArtifact = `${coord[0]}:${coord[1]}`
      if (groupArtifact === 'net.fabricmc:fabric-loader' && !loaderVersion) {
        loader = 'fabric'
        loaderVersion = coord[2]
      } else if (groupArtifact === 'org.quiltmc:quilt-loader' && !loaderVersion) {
        loader = 'quilt'
        loaderVersion = coord[2]
      } else if (groupArtifact === 'net.minecraftforge:forge' && loader === 'vanilla') {
        loader = 'forge'
        loaderVersion = coord[2]
      } else if (groupArtifact === 'net.neoforged:neoforge' && loader === 'vanilla') {
        loader = 'neoforge'
        loaderVersion = coord[2]
      }
    }
  }
  const base = entries[entries.length - 1]
  const mcVersion = base?.json.clientVersion ?? base?.id ?? entries[0]?.id ?? ''
  if (loader === 'vanilla' && /fabric/i.test(entries[0]?.id ?? '')) loader = 'fabric'
  if (loader === 'vanilla' && /forge/i.test(entries[0]?.id ?? '')) loader = /neo/i.test(entries[0]?.id ?? '') ? 'neoforge' : 'forge'

  // 整合包自带的版本 JSON 常常没有 inheritsFrom，需要按依赖库/主类识别加载器
  const libs = entries.flatMap((entry) => (entry.json.libraries ?? []).map((lib) => lib.name))
  if (loader === 'vanilla') {
    const neoforged = libs.find((name) => name.startsWith('net.neoforged:'))
    const minecraftforge = libs.find((name) => name.startsWith('net.minecraftforge:'))
    const bootstrap = entries.some((entry) => /BootstrapLauncher/i.test(entry.json.mainClass ?? ''))
    if (neoforged) loader = 'neoforge'
    else if (minecraftforge || bootstrap) loader = 'forge'
  }
  if (!loaderVersion && loader !== 'vanilla') {
    const fml = libs.find((name) => /^net\.(minecraftforge|neoforged):(fmlloader|forge|neoforge):/.test(name))
    if (fml) {
      const raw = fml.split(':')[2] ?? ''
      // net.minecraftforge:fmlloader:1.20.1-47.3.22 → 47.3.22
      loaderVersion = raw.includes('-') ? raw.split('-').slice(1).join('-') : raw
    }
  }
  return { loader, loaderVersion, mcVersion }
}

export async function resolveVersion(root: string, versionId: string): Promise<ResolvedVersion> {
  const chain: VersionEntry[] = []
  let current = versionId
  const seen = new Set<string>()
  for (let i = 0; i < 8; i++) {
    if (seen.has(current)) break
    seen.add(current)
    const entry = readEntry(root, current)
    if (!entry) {
      if (i === 0) throw new Error(`找不到版本 ${current} 的 JSON 文件`)
      break
    }
    chain.push(entry)
    const parent = entry.json.inheritsFrom
    if (!parent) break
    current = parent
  }
  if (!chain.length) throw new Error(`版本 ${versionId} 不存在`)

  // 自底向上合并
  let merged: Partial<VersionJson> = {}
  for (let i = chain.length - 1; i >= 0; i--) {
    const json = chain[i].json
    // 子版本优先：子库放在前面，重复坐标由 resolveLibraries 在规则过滤后去重
    const libs: Library[] = [...(json.libraries ?? []), ...(merged.libraries ?? [])]
    merged = {
      ...merged,
      ...json,
      downloads: { ...(merged.downloads ?? {}), ...(json.downloads ?? {}) },
      libraries: libs,
      arguments: mergeArgs(merged.arguments, json.arguments) ?? undefined,
      minecraftArguments: json.minecraftArguments ?? merged.minecraftArguments,
      javaVersion: json.javaVersion ?? merged.javaVersion,
      assetIndex: json.assetIndex ?? merged.assetIndex,
      assets: json.assets ?? merged.assets,
      logging: json.logging ?? merged.logging,
      mainClass: json.mainClass ?? merged.mainClass,
      inheritsFrom: undefined,
      id: versionId,
    }
  }

  let jarPath: string | null = null
  let jarVersionDir: string | null = null
  const explicitJar = typeof merged.jar === 'string' ? merged.jar : null
  const jarDirs: { id: string; dir: string }[] = explicitJar
    ? [{ id: explicitJar, dir: join(root, 'versions', explicitJar) }]
    : chain.map((entry) => ({ id: entry.id, dir: entry.dir }))
  for (const entry of jarDirs) {
    const candidate = join(entry.dir, `${entry.id}.jar`)
    if (existsSync(candidate)) {
      jarPath = candidate
      jarVersionDir = entry.dir
      break
    }
    try {
      const jars = readdirSync(entry.dir).filter((f) => f.toLowerCase().endsWith('.jar'))
      if (jars.length) {
        jarPath = join(entry.dir, jars[0])
        jarVersionDir = entry.dir
        break
      }
    } catch {
      /* ignore */
    }
  }

  const info = detectLoader(chain)
  return {
    id: versionId,
    type: merged.type ?? 'release',
    mainClass: merged.mainClass ?? 'net.minecraft.client.main.Main',
    minecraftArguments: merged.minecraftArguments,
    arguments: merged.arguments,
    libraries: merged.libraries ?? [],
    assetIndex: merged.assetIndex,
    assets: merged.assets ?? 'legacy',
    javaVersion: merged.javaVersion,
    logging: merged.logging,
    jarPath,
    jarVersionDir,
    chain,
    raw: merged as VersionJson,
    loader: info.loader,
    loaderVersion: info.loaderVersion,
    mcVersion: info.mcVersion,
  }
}

export interface ScannedVersion {
  id: string
  dir: string
  jsonPath: string
  jarPath?: string
  type: string
  loader: LoaderType
  loaderVersion?: string
  mcVersion: string
  lastModified: number
  sizeMb: number
}

const scanCache = new Map<string, { at: number; versions: ScannedVersion[] }>()

export async function scanLocalVersions(root: string, force = false): Promise<ScannedVersion[]> {
  const cached = scanCache.get(root)
  if (!force && cached && Date.now() - cached.at < 15000) return cached.versions
  const versionsDir = join(root, 'versions')
  if (!existsSync(versionsDir)) return []
  const out: ScannedVersion[] = []
  let dirs: string[] = []
  try {
    dirs = readdirSync(versionsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  } catch {
    return []
  }
  for (const id of dirs) {
    const entry = readEntry(root, id)
    if (!entry) continue
    const jsonPath = findVersionJson(root, id)
    if (!jsonPath) continue
    let jarPath: string | undefined
    try {
      const files = readdirSync(entry.dir)
      const jar = files.find((f) => f.toLowerCase() === `${id.toLowerCase()}.jar`) ?? files.find((f) => f.toLowerCase().endsWith('.jar'))
      if (jar) jarPath = join(entry.dir, jar)
    } catch {
      /* ignore */
    }
    let sizeMb = 0
    try {
      if (jarPath) sizeMb = Math.round(statSync(jarPath).size / 1024 / 1024)
    } catch {
      /* ignore */
    }
    const chain: VersionEntry[] = [entry]
    let parent = entry.json.inheritsFrom
    let guard = 0
    while (parent && guard++ < 8) {
      const p = readEntry(root, parent)
      if (!p) break
      chain.push(p)
      parent = p.json.inheritsFrom
    }
    const info = detectLoader(chain)
    out.push({
      id,
      dir: entry.dir,
      jsonPath,
      jarPath,
      type: entry.json.type ?? 'release',
      loader: info.loader,
      loaderVersion: info.loaderVersion,
      mcVersion: info.mcVersion,
      lastModified: statSync(entry.dir).mtimeMs,
      sizeMb,
    })
  }
  out.sort((a, b) => b.lastModified - a.lastModified)
  scanCache.set(root, { at: Date.now(), versions: out })
  return out
}

export function invalidateVersionScan(root?: string): void {
  if (root) scanCache.delete(root)
  else scanCache.clear()
  entriesCache.clear()
}

/** 供外部判断版本 JSON 是否存在 */
export function versionExists(root: string, versionId: string): boolean {
  return findVersionJson(root, versionId) !== null
}

export async function waitFor(cond: () => boolean, timeoutMs = 5000, interval = 120): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (cond()) return true
    await sleep(interval)
  }
  return cond()
}
