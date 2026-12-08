import { existsSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { CreateInstanceInput, GameRoot, Instance, InstanceView, LoaderType } from '../../shared/types'
import { dataDir, ensureDir, mcPaths } from './paths'
import { store } from './store'
import { scanLocalVersions, versionExists } from './versions'

interface InstanceFile {
  instances: Instance[]
}

let cache: Instance[] | null = null
let saveTimer: NodeJS.Timeout | null = null

function instancesPath(): string {
  return join(dataDir(), 'instances.json')
}

export function loadInstances(): Instance[] {
  if (cache) return cache
  try {
    if (existsSync(instancesPath())) {
      const raw = JSON.parse(readFileSync(instancesPath(), 'utf8')) as InstanceFile
      cache = (raw.instances ?? []).filter((i) => i && i.id && i.versionId && i.gameRootId)
    } else {
      cache = []
    }
  } catch {
    cache = []
  }
  return cache!
}

export function saveInstances(): void {
  if (!cache) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    try {
      ensureDir(dataDir())
      writeFileSync(instancesPath(), JSON.stringify({ instances: cache }, null, 2), 'utf8')
    } catch (err) {
      console.error('[instances] 保存失败', err)
    }
  }, 150)
}

export function instanceById(id: string): Instance | null {
  return loadInstances().find((i) => i.id === id) ?? null
}

export function gameRootById(id: string): GameRoot | null {
  return store.get().gameRoots.find((g) => g.id === id) ?? null
}

export function rootPathFor(instance: Instance): string | null {
  return gameRootById(instance.gameRootId)?.path ?? null
}

function hashColor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360
  return String(h)
}

function countMods(gameDir: string): number {
  const mods = join(gameDir, 'mods')
  if (!existsSync(mods)) return 0
  try {
    return readdirSync(mods).filter((f) => /\.jar(\.disabled)?$/i.test(f)).length
  } catch {
    return 0
  }
}

function sizeOfGameDir(gameDir: string): number {
  let bytes = 0
  const addDir = (dir: string, depth: number): void => {
    if (depth > 1) return
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile()) {
          try {
            bytes += statSync(join(dir, entry.name)).size
          } catch {
            /* ignore */
          }
        } else if (entry.isDirectory() && depth < 1) {
          addDir(join(dir, entry.name), depth + 1)
        }
      }
    } catch {
      /* ignore */
    }
  }
  addDir(gameDir, 0)
  return Math.round(bytes / 1024 / 1024)
}

export async function listInstanceViews(force = false): Promise<InstanceView[]> {
  const roots = store.get().gameRoots
  const scanCache = new Map<string, Awaited<ReturnType<typeof scanLocalVersions>>>()
  for (const root of roots) {
    if (!scanCache.has(root.id)) {
      try {
        scanCache.set(root.id, await scanLocalVersions(root.path, force))
      } catch {
        scanCache.set(root.id, [])
      }
    }
  }
  const views: InstanceView[] = []
  for (const inst of loadInstances()) {
    const root = gameRootById(inst.gameRootId)
    const versions = root ? scanCache.get(root.id) ?? [] : []
    const version = versions.find((v) => v.id === inst.versionId)
    const detectedLoader = version?.loader ?? 'vanilla'
    // 旧实例可能把 Forge/NeoForge 误记成原版：以版本 JSON 的实时检测结果为准
    const storedLoader = inst.loader?.type
    const useStored = Boolean(storedLoader && !(storedLoader === 'vanilla' && detectedLoader !== 'vanilla'))
    const loader = useStored ? storedLoader! : detectedLoader
    const loaderVersion = (useStored ? inst.loader?.version : version?.loaderVersion) ?? version?.loaderVersion ?? ''
    const mcVersion = inst.mcVersion ?? version?.mcVersion ?? inst.versionId
    views.push({
      ...inst,
      versionName: version?.id ?? inst.versionId,
      versionType: version?.type ?? 'release',
      loader: { type: loader, version: loaderVersion },
      mcVersion,
      modCount: countMods(inst.gameDir),
      exists: Boolean(root && versionExists(root.path, inst.versionId)),
      totalSizeMb: sizeOfGameDir(inst.gameDir) + (version?.sizeMb ?? 0),
      colorSeed: hashColor(`${mcVersion}-${loader}`),
      javaLabel: inst.javaPath ? inst.javaPath.split(/[\\/]/).slice(-3).join('/') : '自动选择',
    })
  }
  views.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
    return (b.lastPlayedAt ?? b.createdAt) - (a.lastPlayedAt ?? a.createdAt)
  })
  return views
}

function looksIsolated(versionDir: string): boolean {
  for (const probe of ['mods', 'saves', 'options.txt', 'config', 'resourcepacks', 'shaderpacks']) {
    if (existsSync(join(versionDir, probe))) return true
  }
  return false
}

export function createInstance(input: CreateInstanceInput): Instance {
  const roots = store.get().gameRoots
  let root = input.gameRootId ? roots.find((g) => g.id === input.gameRootId) : undefined
  if (!root) root = roots.find((g) => g.id === store.get().activeGameRootId) ?? roots[0]
  if (!root) throw new Error('没有可用的游戏目录，请先在设置中添加')
  const versionDir = join(mcPaths(root.path).versions, input.versionId)
  const isolated = input.isolated ?? true
  let gameDir: string
  if (isolated) {
    gameDir = ensureDir(join(dataDir(), 'instances', `${input.versionId.replace(/[\\/:*?"<>|]/g, '_')}-${Date.now().toString(36)}`))
  } else {
    gameDir = root.path
  }
  const instance: Instance = {
    id: randomUUID(),
    name: input.name || input.versionId,
    gameRootId: root.id,
    versionId: input.versionId,
    gameDir,
    javaPath: input.javaPath ?? null,
    memoryMb: input.memoryMb ?? null,
    createdAt: Date.now(),
    playTimeMs: 0,
    launchCount: 0,
    icon: input.icon ?? null,
    jvmArgs: '',
    gameArgs: '',
    width: null,
    height: null,
    fullscreen: false,
    loader: null,
    mcVersion: null,
  }
  loadInstances().push(instance)
  saveInstances()
  void ensureDir(versionDir)
  return instance
}

export function updateInstance(id: string, patch: Partial<Instance>): Instance {
  const list = loadInstances()
  const idx = list.findIndex((i) => i.id === id)
  if (idx < 0) throw new Error('实例不存在')
  const next = { ...list[idx], ...patch, id }
  list[idx] = next
  saveInstances()
  return next
}

export function deleteInstance(id: string, deleteFiles: boolean): void {
  const list = loadInstances()
  const idx = list.findIndex((i) => i.id === id)
  if (idx < 0) return
  const inst = list[idx]
  list.splice(idx, 1)
  saveInstances()
  if (!deleteFiles) return
  // 仅删除启动器自己创建（位于 data/instances 下）的游戏目录；
  // 导入的共享/版本目录可能包含玩家存档，绝不自动删除。
  const managedRoot = join(dataDir(), 'instances')
  const normalized = inst.gameDir.replace(/[\\/]+$/, '')
  if (normalized.toLowerCase().startsWith(managedRoot.toLowerCase())) {
    try {
      require('node:fs').rmSync(normalized, { recursive: true, force: true })
    } catch (err) {
      console.error('[instances] 删除实例目录失败', err)
    }
  } else {
    console.log('[instances] 游戏目录不在启动器管理范围内，已保留文件：', inst.gameDir)
  }
}

/** 为游戏目录中尚未登记的版本自动建立实例（导入已有 .minecraft 用） */
export async function syncInstancesForRoot(root: GameRoot): Promise<number> {
  const versions = await scanLocalVersions(root.path, true)
  const list = loadInstances()
  const existing = new Set(list.filter((i) => i.gameRootId === root.id).map((i) => i.versionId))
  let added = 0
  for (const version of versions) {
    if (existing.has(version.id)) continue
    const isolated = looksIsolated(version.dir)
    const instance: Instance = {
      id: randomUUID(),
      name: version.id,
      gameRootId: root.id,
      versionId: version.id,
      gameDir: isolated ? version.dir : root.path,
      javaPath: null,
      memoryMb: null,
      createdAt: Date.now(),
      playTimeMs: 0,
      launchCount: 0,
      icon: null,
      jvmArgs: '',
      gameArgs: '',
      width: null,
      height: null,
      fullscreen: false,
      loader: { type: version.loader as LoaderType, version: version.loaderVersion ?? '' },
      mcVersion: version.mcVersion,
    }
    list.push(instance)
    added++
  }
  if (added) saveInstances()
  return added
}

export function setInstanceIcon(id: string, iconPath: string | null): void {
  updateInstance(id, { icon: iconPath })
}

export function touchInstance(id: string, playTimeMs: number, launchCount = 1): void {
  const inst = instanceById(id)
  if (!inst) return
  updateInstance(id, {
    lastPlayedAt: Date.now(),
    playTimeMs: (inst.playTimeMs ?? 0) + Math.max(0, playTimeMs),
    launchCount: (inst.launchCount ?? 0) + launchCount,
  })
}

export function renameSyncSafe(from: string, to: string): void {
  renameSync(from, to)
}
