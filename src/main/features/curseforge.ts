// CurseForge 内容检索（通过 MCIM 镜像，无需 API Key）
import type { CfProject, CfSearchResult, LoaderType } from '../../shared/types'

const CF_BASE = 'https://mod.mcimirror.top/curseforge/v1'
const GAME_ID = 432

const CLASS_IDS: Record<string, number> = {
  mod: 6,
  resourcepack: 12,
  shader: 6552,
  modpack: 4471,
  world: 17,
  datapack: 6945,
}

const LOADER_IDS: Record<string, number> = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
}

const SORT_FIELDS: Record<string, number> = {
  relevance: 2,
  downloads: 6,
  newest: 11,
  updated: 3,
}

export interface CfSearchParams {
  query: string
  mcVersion?: string | null
  loader?: LoaderType | null
  projectType?: 'mod' | 'resourcepack' | 'shader' | 'modpack'
  offset?: number
  limit?: number
  sort?: 'relevance' | 'downloads' | 'newest' | 'updated'
}

interface CfMod {
  id: number
  name: string
  slug: string
  summary: string
  downloadCount: number
  classId: number
  dateModified: string
  logo?: { thumbnailUrl?: string; url?: string }
  categories?: { name: string }[]
  authors?: { name: string }[]
  links?: { websiteUrl?: string }
}

export async function searchCurseforge(params: CfSearchParams): Promise<CfSearchResult> {
  const query = new URLSearchParams({
    gameId: String(GAME_ID),
    classId: String(CLASS_IDS[params.projectType ?? 'mod'] ?? 6),
    searchFilter: params.query ?? '',
    index: String(params.offset ?? 0),
    pageSize: String(Math.min(50, params.limit ?? 20)),
    sortField: String(SORT_FIELDS[params.sort ?? 'relevance'] ?? 2),
    sortOrder: 'desc',
  })
  if (params.mcVersion) query.set('gameVersion', params.mcVersion)
  const loaderId = params.loader ? LOADER_IDS[params.loader] : undefined
  if (loaderId) query.set('modLoaderType', String(loaderId))
  const res = await fetch(`${CF_BASE}/mods/search?${query.toString()}`, {
    headers: { 'User-Agent': 'Riptide/0.3', Accept: 'application/json' },
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw new Error(`CurseForge 搜索失败（HTTP ${res.status}）`)
  const data = (await res.json()) as { data?: CfMod[]; pagination?: { totalCount?: number } }
  const projects: CfProject[] = (data.data ?? []).map((mod) => ({
    id: mod.id,
    name: mod.name,
    slug: mod.slug,
    summary: mod.summary ?? '',
    downloadCount: mod.downloadCount ?? 0,
    logoUrl: mod.logo?.thumbnailUrl ?? mod.logo?.url,
    categories: (mod.categories ?? []).map((c) => c.name).slice(0, 3),
    classId: mod.classId,
    dateModified: mod.dateModified,
    authors: (mod.authors ?? []).map((a) => a.name),
    websiteUrl: mod.links?.websiteUrl,
  }))
  return { projects, total: data.pagination?.totalCount ?? projects.length }
}

interface CfFile {
  id: number
  displayName: string
  fileName: string
  releaseType: number
  fileLength: number
  downloadUrl: string | null
  gameVersions: string[]
  dependencies?: { modId: number; relationType: number }[]
}

export interface CfInstallTarget {
  mcVersion?: string | null
  loader?: LoaderType | null
}

/** 取某个项目适配当前实例的文件（优先最新正式版） */
export async function pickCurseforgeFile(modId: number, target: CfInstallTarget): Promise<CfFile | null> {
  const query = new URLSearchParams({ pageSize: '50' })
  if (target.mcVersion) query.set('gameVersion', target.mcVersion)
  const loaderId = target.loader ? LOADER_IDS[target.loader] : undefined
  if (loaderId) query.set('modLoaderType', String(loaderId))
  const url = `${CF_BASE}/mods/${modId}/files?${query.toString()}`
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Riptide/0.3', Accept: 'application/json' },
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) return null
  const data = (await res.json()) as { data?: CfFile[] }
  const files = (data.data ?? []).filter((f) => f.downloadUrl)
  if (!files.length) return null
  files.sort((a, b) => {
    const release = (f: CfFile): number => (f.releaseType === 1 ? 3 : f.releaseType === 2 ? 2 : 1)
    return release(b) - release(a) || b.id - a.id
  })
  return files[0]
}

export { CF_BASE }
