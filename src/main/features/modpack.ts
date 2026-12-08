// Modrinth 整合包（.mrpack）解析与安装
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, normalize, resolve } from 'node:path'
import type { ModpackVersion } from '../../shared/types'
import { getProjectVersions } from '../core/mods'
import { downloadAll } from '../core/net'
import { cacheDir, ensureDir } from '../core/paths'
import type { TaskHandle } from '../core/tasks'
import { unzipTo } from '../core/unzip'
import { installVanillaVersion } from '../core/installer'
import { installLoader } from '../core/loader'
import { createInstance, updateInstance } from '../core/instances'
import type { GameRoot } from '../../shared/types'
import { versionExists } from '../core/versions'

interface MrpackIndex {
  formatVersion: number
  game: string
  versionId: string
  name: string
  summary?: string
  files: {
    path: string
    hashes?: { sha1?: string; sha512?: string }
    env?: { client?: string; server?: string }
    downloads: string[]
    fileSize: number
  }[]
  dependencies: Record<string, string>
}

const DEP_KEY_LOADER: Record<string, 'fabric' | 'quilt' | 'forge' | 'neoforge'> = {
  'fabric-loader': 'fabric',
  'quilt-loader': 'quilt',
  forge: 'forge',
  neoforge: 'neoforge',
}

export async function listModpackVersions(projectId: string): Promise<ModpackVersion[]> {
  const versions = await getProjectVersions(projectId, {})
  return versions.slice(0, 40).map((v) => {
    const file = v.files.find((f) => f.primary) ?? v.files[0]
    return {
      id: v.id,
      name: v.name,
      versionNumber: v.versionNumber,
      gameVersions: v.gameVersions,
      loaders: v.loaders,
      downloads: v.downloads,
      datePublished: v.datePublished,
      url: file?.url ?? '',
      size: file?.size ?? 0,
      filename: file?.filename ?? '',
    }
  })
}

function safeRelative(base: string, rel: string): string | null {
  const target = resolve(base, normalize(rel).replace(/^([/\\])+/, ''))
  const normalizedBase = resolve(base)
  if (!target.toLowerCase().startsWith(normalizedBase.toLowerCase())) return null
  return target
}

export interface InstallModpackOptions {
  projectId: string
  versionId: string
  root: GameRoot
  task: TaskHandle
  instanceName?: string
}

export async function installModpack(opts: InstallModpackOptions): Promise<{ instanceId: string; versionId: string }> {
  const { projectId, versionId, root, task } = opts
  task.update({ stage: '查询整合包版本' })
  const versions = await getProjectVersions(projectId, {})
  const version = versions.find((v) => v.id === versionId) ?? versions[0]
  if (!version) throw new Error('找不到整合包版本')
  const file = version.files.find((f) => f.primary) ?? version.files[0]
  if (!file) throw new Error('整合包没有可下载文件')

  const dir = ensureDir(join(cacheDir(), 'modpacks'))
  const archive = join(dir, file.filename || `${version.id}.mrpack`)
  task.update({ stage: `下载整合包 ${Math.round(file.size / 1024 / 1024)} MB` })
  const dl = await downloadAll([{ url: file.url, dest: archive, sha1: file.hashes.sha1, size: file.size, label: file.filename }], { task, concurrency: 4 })
  if (dl.failed.length) throw new Error('整合包下载失败')

  const extractDir = join(dir, `extract-${version.id}`)
  rmSync(extractDir, { recursive: true, force: true })
  mkdirSync(extractDir, { recursive: true })
  task.update({ stage: '解压整合包' })
  unzipTo(archive, extractDir)
  const indexPath = join(extractDir, 'modrinth.index.json')
  if (!existsSync(indexPath)) throw new Error('不是有效的 Modrinth 整合包（缺少 modrinth.index.json）')
  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as MrpackIndex
  const mcVersion = String(index.dependencies?.minecraft ?? '')
  if (!mcVersion) throw new Error('整合包未声明 Minecraft 版本')

  let loaderType: 'fabric' | 'quilt' | 'forge' | 'neoforge' | null = null
  let loaderVersion = ''
  for (const [key, type] of Object.entries(DEP_KEY_LOADER)) {
    if (index.dependencies[key]) {
      loaderType = type
      loaderVersion = index.dependencies[key]
      break
    }
  }

  task.update({ stage: `准备游戏版本 ${mcVersion}` })
  if (!versionExists(root.path, mcVersion)) {
    await installVanillaVersion({ root: root.path, versionId: mcVersion, task })
  }

  let versionToLaunch = mcVersion
  if (loaderType) {
    task.update({ stage: `安装 ${loaderType} ${loaderVersion}` })
    const res = await installLoader({ root: root.path, mcVersion, loader: loaderType, loaderVersion, task })
    versionToLaunch = res.versionId
  }

  task.update({ stage: '创建整合包实例' })
  const instance = createInstance({
    name: opts.instanceName || index.name || version.name || '整合包',
    versionId: versionToLaunch,
    gameRootId: root.id,
    isolated: true,
  })
  updateInstance(instance.id, {
    loader: loaderType ? { type: loaderType, version: loaderVersion } : { type: 'vanilla', version: '' },
    mcVersion,
  })
  ensureDir(instance.gameDir)

  const files = (index.files ?? []).filter((f) => f.env?.client !== 'unsupported' && f.downloads?.[0])
  task.update({ stage: `下载整合包内容（${files.length} 个文件）`, total: files.length })
  const items = files
    .map((f) => {
      const dest = safeRelative(instance.gameDir, f.path)
      if (!dest) return null
      return { url: f.downloads[0], dest, sha1: f.hashes?.sha1, size: f.fileSize, label: f.path }
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
  if (items.length) {
    const res = await downloadAll(items, { task })
    if (res.failed.length) {
      task.log(`有 ${res.failed.length} 个整合包文件下载失败，可在游戏内重新下载或手动补充`)
    }
  }

  const overrides = join(extractDir, 'overrides')
  if (existsSync(overrides)) {
    task.update({ stage: '应用整合包覆盖文件' })
    for (const entry of readdirSync(overrides)) {
      const source = join(overrides, entry)
      const dest = join(instance.gameDir, entry)
      try {
        if (statSync(source).isDirectory()) {
          copyDir(source, dest)
        } else {
          const { copyFileSync, mkdirSync } = require('node:fs') as typeof import('node:fs')
          mkdirSync(join(dest, '..'), { recursive: true })
          copyFileSync(source, dest)
        }
      } catch (err) {
        task.log(`覆盖文件失败 ${entry}：${String((err as Error).message)}`)
      }
    }
  }

  rmSync(extractDir, { recursive: true, force: true })
  task.update({ stage: '整合包安装完成' })
  return { instanceId: instance.id, versionId: versionToLaunch }
}

function copyDir(source: string, dest: string): void {
  const { cpSync } = require('node:fs') as typeof import('node:fs')
  mkdirSync(dest, { recursive: true })
  cpSync(source, dest, { recursive: true, force: true })
}
