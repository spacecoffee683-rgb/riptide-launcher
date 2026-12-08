import { existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join, basename } from 'node:path'
import type { Instance, LoaderType, ModFile, ModrinthProject, ModrinthVersion } from '../../shared/types'
import { downloadAll, fetchJson } from './net'
import { ensureDir } from './paths'
import type { TaskHandle } from './tasks'
import { openZip, type OpenZip } from './unzip'
import { gameRootById } from './instances'
import { scanLocalVersions } from './versions'

const MODRINTH = 'https://api.modrinth.com/v2'
const MODRINTH_MIRROR = 'https://mod.mcimirror.top/modrinth/v2'

interface CacheEntry {
  mtime: number
  data: Partial<ModFile>
}

const metaCache = new Map<string, CacheEntry>()

type ModMeta = Partial<ModFile> & { iconRaw?: string }

function parseFabricJson(text: string): ModMeta {
  const json = JSON.parse(text) as { id?: string; name?: string; version?: string; description?: string; icon?: string | Record<string, string> }
  let icon: string | undefined
  if (typeof json.icon === 'string') icon = json.icon
  else if (json.icon && typeof json.icon === 'object') icon = Object.values(json.icon)[0]
  return { modId: json.id, modName: json.name ?? json.id, modVersion: json.version, description: json.description, iconRaw: icon, loader: 'fabric' }
}

function parseQuiltJson(text: string): ModMeta {
  const json = JSON.parse(text) as {
    quilt_loader?: { id?: string; version?: string; metadata?: { name?: string; description?: string; icon?: string | Record<string, string> } }
  }
  const q = json.quilt_loader ?? {}
  let icon: string | undefined
  if (typeof q.metadata?.icon === 'string') icon = q.metadata.icon
  else if (q.metadata?.icon && typeof q.metadata.icon === 'object') icon = Object.values(q.metadata.icon)[0]
  return { modId: q.id, modName: q.metadata?.name ?? q.id, modVersion: q.version, description: q.metadata?.description, iconRaw: icon, loader: 'quilt' }
}

function parseModsToml(text: string): ModMeta {
  const block = text.split(/\[\[mods\]\]/i)[1] ?? text
  const modId = block.match(/^\s*modId\s*=\s*"([^"]+)"/m)?.[1]
  const displayName = block.match(/^\s*displayName\s*=\s*"([^"]+)"/m)?.[1]
  const version = block.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1]
  const description = block.match(/^\s*description\s*=\s*"""([\s\S]*?)"""/m)?.[1]?.trim() ?? block.match(/^\s*description\s*=\s*"([^"]+)"/m)?.[1]
  const logoFile = block.match(/^\s*logoFile\s*=\s*"([^"]+)"/m)?.[1]
  return { modId, modName: displayName ?? modId, modVersion: version, description, iconRaw: logoFile, loader: 'forge' }
}

function parseMcmodInfo(text: string): ModMeta {
  const json = JSON.parse(text) as { modid?: string; name?: string; version?: string; description?: string; logoFile?: string }[] | { modList?: { modid?: string; name?: string; version?: string; description?: string; logoFile?: string }[] }
  const item = Array.isArray(json) ? json[0] : json.modList?.[0]
  if (!item) return {}
  return { modId: item.modid, modName: item.name ?? item.modid, modVersion: item.version, description: item.description, iconRaw: item.logoFile, loader: 'forge' }
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i

/** 把 jar 内相对路径的图标读成 data URL；同时支持 http(s) 图标地址 */
function resolveIcon(zip: OpenZip, raw: string | undefined, modId?: string): string | undefined {
  const entries = zip.list()
  const byLower = new Map(entries.map((entry) => [entry.toLowerCase(), entry]))
  const candidates: string[] = []
  const value = raw?.trim()
  if (value) {
    if (/^data:/i.test(value)) return value
    if (/^https?:\/\//i.test(value)) return value
    const clean = value.replace(/\\/g, '/').replace(/^\.?\//, '')
    candidates.push(clean)
    if (!clean.includes('/')) {
      if (modId) candidates.push(`assets/${modId}/${clean}`)
      const suffix = `/${clean.toLowerCase()}`
      const matches = entries.filter((entry) => entry.toLowerCase().endsWith(suffix)).sort((a, b) => a.length - b.length)
      if (matches[0]) candidates.push(matches[0])
    } else if (!clean.toLowerCase().startsWith('assets/')) {
      candidates.push(`assets/${clean}`)
    }
  }
  // 作者没在元数据里声明图标时，尝试常见的 logo/icon 位置
  if (modId) {
    candidates.push(
      `assets/${modId}/textures/logo.png`,
      `assets/${modId}/logo.png`,
      `assets/${modId}/icon.png`,
      `assets/${modId}/textures/icon.png`,
    )
  }

  for (const candidate of candidates) {
    if (!candidate || !IMAGE_EXT.test(candidate)) continue
    const hit = byLower.get(candidate.toLowerCase())
    if (!hit) continue
    const data = zip.buffer(hit)
    if (!data || data.length === 0 || data.length > 512 * 1024) continue
    const ext = hit.split('.').pop()?.toLowerCase() ?? 'png'
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
    return `data:${mime};base64,${data.toString('base64')}`
  }
  return undefined
}

export function readModMeta(jarPath: string): Partial<ModFile> {
  let mtime = 0
  try {
    mtime = statSync(jarPath).mtimeMs
  } catch {
    return {}
  }
  const cached = metaCache.get(jarPath)
  if (cached && cached.mtime === mtime) return cached.data
  let data: Partial<ModFile> = {}
  try {
    const zip = openZip(jarPath)
    const entries = zip.list()
    let meta: ModMeta = {}
    if (entries.includes('fabric.mod.json')) {
      meta = parseFabricJson(zip.text('fabric.mod.json') ?? '{}')
    } else if (entries.includes('quilt.mod.json')) {
      meta = parseQuiltJson(zip.text('quilt.mod.json') ?? '{}')
    } else if (entries.includes('META-INF/mods.toml')) {
      meta = parseModsToml(zip.text('META-INF/mods.toml') ?? '')
    } else if (entries.includes('mcmod.info')) {
      meta = parseMcmodInfo(zip.text('mcmod.info') ?? '')
    } else if (entries.includes('META-INF/neoforge.mods.toml')) {
      meta = parseModsToml(zip.text('META-INF/neoforge.mods.toml') ?? '')
    }
    if (meta.modVersion?.includes('${')) {
      // Forge 的 ${file.jarVersion} 在运行时才替换，这里从 MANIFEST 取实际版本
      const manifest = zip.text('META-INF/MANIFEST.MF') ?? ''
      const impl = manifest.match(/^Implementation-Version:\s*(.+)$/im)?.[1]?.trim()
      if (impl) meta.modVersion = impl
    }
    const { iconRaw, ...rest } = meta
    data = { ...rest, iconUrl: resolveIcon(zip, iconRaw, meta.modId) }
  } catch {
    data = {}
  }
  metaCache.set(jarPath, { mtime, data })
  return data
}

export function listMods(instance: Instance): ModFile[] {
  const modsDir = join(instance.gameDir, 'mods')
  if (!existsSync(modsDir)) return []
  const out: ModFile[] = []
  for (const name of readdirSync(modsDir)) {
    if (!/\.jar(\.disabled)?$/i.test(name)) continue
    const path = join(modsDir, name)
    const enabled = !name.toLowerCase().endsWith('.disabled')
    const meta = readModMeta(path)
    out.push({
      name: enabled ? name : name.replace(/\.disabled$/i, ''),
      path,
      size: statSync(path).size,
      enabled,
      modId: meta.modId,
      modName: meta.modName ?? (enabled ? name : name.replace(/\.disabled$/i, '')),
      modVersion: meta.modVersion,
      loader: meta.loader,
      iconUrl: meta.iconUrl,
      description: meta.description,
    })
  }
  return out.sort((a, b) => (a.modName ?? '').localeCompare(b.modName ?? ''))
}

export function toggleMod(instance: Instance, name: string): boolean {
  const modsDir = join(instance.gameDir, 'mods')
  const enabledPath = join(modsDir, name)
  const disabledPath = `${enabledPath}.disabled`
  if (existsSync(enabledPath)) {
    renameSync(enabledPath, disabledPath)
    return false
  }
  if (existsSync(disabledPath)) {
    renameSync(disabledPath, enabledPath)
    return true
  }
  throw new Error('模组文件不存在')
}

export function deleteMod(instance: Instance, name: string): void {
  const modsDir = join(instance.gameDir, 'mods')
  for (const candidate of [name, `${name}.disabled`]) {
    const path = join(modsDir, candidate)
    if (existsSync(path)) rmSync(path, { force: true })
  }
}

export interface ModrinthSearchParams {
  query: string
  mcVersion?: string | null
  loader?: LoaderType | null
  projectType?: 'mod' | 'resourcepack' | 'shader' | 'modpack' | 'datapack'
  offset?: number
  limit?: number
  categories?: string[]
  sort?: 'relevance' | 'downloads' | 'newest' | 'updated'
}

function loaderCategory(loader: LoaderType | null | undefined): string | null {
  if (!loader || loader === 'vanilla') return null
  return loader === 'neoforge' ? 'neoforge' : loader
}

export async function searchModrinth(params: ModrinthSearchParams): Promise<{ projects: ModrinthProject[]; total: number }> {
  const facets: string[][] = [[`project_type:${params.projectType ?? 'mod'}`]]
  if (params.mcVersion) facets.push([`versions:${params.mcVersion}`])
  const loader = loaderCategory(params.loader)
  if (loader) facets.push([`categories:${loader}`])
  for (const cat of params.categories ?? []) facets.push([`categories:${cat}`])
  const query = new URLSearchParams({
    query: params.query ?? '',
    limit: String(params.limit ?? 20),
    offset: String(params.offset ?? 0),
    index: params.sort ?? 'relevance',
    facets: JSON.stringify(facets),
  })
  const url = `${MODRINTH_MIRROR}/search?${query.toString()}`
  const data = await fetchJson<{
    hits: Record<string, unknown>[]
    total_hits: number
  }>(url, { mirror: false })
  const projects: ModrinthProject[] = (data.hits ?? []).map((hit) => ({
    projectId: String(hit.project_id ?? hit.id ?? ''),
    slug: String(hit.slug ?? ''),
    title: String(hit.title ?? ''),
    description: String(hit.description ?? ''),
    iconUrl: hit.icon_url ? String(hit.icon_url) : undefined,
    downloads: Number(hit.downloads ?? 0),
    follows: Number(hit.follows ?? 0),
    categories: Array.isArray(hit.categories) ? (hit.categories as string[]) : [],
    loaders: Array.isArray(hit.categories) ? (hit.categories as string[]).filter((c) => ['fabric', 'forge', 'neoforge', 'quilt', 'liteloader', 'rift'].includes(c)) : [],
    clientSide: hit.client_side ? String(hit.client_side) : undefined,
    serverSide: hit.server_side ? String(hit.server_side) : undefined,
    dateModified: String(hit.date_modified ?? ''),
    projectType: String(hit.project_type ?? 'mod'),
  }))
  return { projects, total: Number(data.total_hits ?? projects.length) }
}

export async function getProjectVersions(
  projectId: string,
  opts: { mcVersion?: string | null; loader?: LoaderType | null } = {},
): Promise<ModrinthVersion[]> {
  const query = new URLSearchParams()
  const loader = loaderCategory(opts.loader)
  const loaders: string[] = []
  if (loader) loaders.push(loader)
  if (opts.mcVersion) query.set('game_versions', JSON.stringify([opts.mcVersion]))
  if (loaders.length) query.set('loaders', JSON.stringify(loaders))
  const url = `${MODRINTH_MIRROR}/project/${encodeURIComponent(projectId)}/version${query.toString() ? `?${query.toString()}` : ''}`
  const data = await fetchJson<Record<string, unknown>[]>(url, { mirror: false })
  return (data ?? []).map((v) => ({
    id: String(v.id),
    projectId: String(v.project_id),
    name: String(v.name ?? ''),
    versionNumber: String(v.version_number ?? ''),
    versionType: (v.version_type as ModrinthVersion['versionType']) ?? 'release',
    gameVersions: (v.game_versions as string[]) ?? [],
    loaders: (v.loaders as string[]) ?? [],
    datePublished: String(v.date_published ?? ''),
    downloads: Number(v.downloads ?? 0),
    files: ((v.files as Record<string, unknown>[]) ?? []).map((f) => ({
      url: String(f.url),
      filename: String(f.filename),
      size: Number(f.size ?? 0),
      primary: Boolean(f.primary),
      hashes: (f.hashes as Record<string, string>) ?? {},
    })),
    dependencies: ((v.dependencies as Record<string, unknown>[]) ?? []).map((d) => ({
      projectId: d.project_id ? String(d.project_id) : undefined,
      versionId: d.version_id ? String(d.version_id) : undefined,
      dependencyType: (d.dependency_type as ModrinthVersion['dependencies'][number]['dependencyType']) ?? 'required',
    })),
  }))
}

function targetDir(instance: Instance, projectType: string): string {
  const base = instance.gameDir
  if (projectType === 'resourcepack') return ensureDir(join(base, 'resourcepacks'))
  if (projectType === 'shader') return ensureDir(join(base, 'shaderpacks'))
  if (projectType === 'datapack') return ensureDir(join(base, 'datapacks'))
  return ensureDir(join(base, 'mods'))
}

export interface InstallProjectResult {
  installed: { name: string; path: string; title: string }[]
  skipped: string[]
}

export async function installModrinthProject(
  projectId: string,
  instance: Instance,
  task: TaskHandle,
  opts: { projectType?: 'mod' | 'resourcepack' | 'shader' | 'modpack' | 'datapack'; installDependencies?: boolean; depth?: number } = {},
): Promise<InstallProjectResult> {
  const depth = opts.depth ?? 0
  const root = gameRootById(instance.gameRootId)
  let mcVersion = instance.mcVersion ?? null
  let loader = instance.loader?.type ?? null
  if (!mcVersion && root) {
    const versions = await scanLocalVersions(root.path)
    const found = versions.find((v) => v.id === instance.versionId)
    mcVersion = found?.mcVersion ?? null
    loader = loader ?? (found?.loader as LoaderType) ?? null
  }
  task.update({ stage: '查询可用版本' })
  let versions = await getProjectVersions(projectId, { mcVersion, loader })
  if (!versions.length && mcVersion) versions = await getProjectVersions(projectId, { mcVersion })
  if (!versions.length) versions = await getProjectVersions(projectId, {})
  if (!versions.length) throw new Error('该项目没有可用的下载版本')
  const version = versions.find((v) => v.versionType === 'release') ?? versions[0]
  const file = version.files.find((f) => f.primary) ?? version.files[0]
  if (!file) throw new Error('该版本没有可下载的文件')
  const dir = targetDir(instance, opts.projectType ?? 'mod')
  const dest = join(dir, file.filename)
  task.update({ stage: `下载 ${file.filename}` })
  const { failed } = await downloadAll([{ url: file.url, dest, size: file.size, sha1: file.hashes.sha1, label: file.filename }], { task })
  if (failed.length) throw new Error(`下载失败：${file.filename}`)
  const installed: InstallProjectResult['installed'] = [{ name: file.filename, path: dest, title: version.name || basename(file.filename) }]
  const skipped: string[] = []

  if (opts.installDependencies !== false && depth < 2) {
    for (const dep of version.dependencies) {
      if (dep.dependencyType !== 'required' || !dep.projectId) continue
      try {
        task.update({ stage: `安装前置依赖` })
        const res = await installModrinthProject(dep.projectId, instance, task, { projectType: opts.projectType, installDependencies: true, depth: depth + 1 })
        installed.push(...res.installed)
      } catch (err) {
        skipped.push(String((err as Error).message))
      }
    }
  }
  return { installed, skipped }
}

export async function searchProjectsFallback(params: ModrinthSearchParams): Promise<{ projects: ModrinthProject[]; total: number }> {
  try {
    return await searchModrinth(params)
  } catch (err) {
    const query = new URLSearchParams({
      query: params.query ?? '',
      limit: String(params.limit ?? 20),
      offset: String(params.offset ?? 0),
      facets: JSON.stringify([[`project_type:${params.projectType ?? 'mod'}`]]),
    })
    const data = await fetchJson<{ hits: Record<string, unknown>[]; total_hits: number }>(`${MODRINTH}/search?${query.toString()}`)
    return {
      projects: (data.hits ?? []).map((hit) => ({
        projectId: String(hit.project_id ?? ''),
        slug: String(hit.slug ?? ''),
        title: String(hit.title ?? ''),
        description: String(hit.description ?? ''),
        iconUrl: hit.icon_url ? String(hit.icon_url) : undefined,
        downloads: Number(hit.downloads ?? 0),
        follows: Number(hit.follows ?? 0),
        categories: (hit.categories as string[]) ?? [],
        loaders: [],
        dateModified: String(hit.date_modified ?? ''),
        projectType: String(hit.project_type ?? 'mod'),
      })),
      total: Number(data.total_hits ?? 0),
    }
  }
}
