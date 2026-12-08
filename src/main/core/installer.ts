import { existsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Library, VersionJson } from './mcTypes'
import { currentOs, defaultFeatures, libraryKey, mavenToPath, ruleAllows } from './mcTypes'
import { downloadAll, readJsonFile, type DownloadItem } from './net'
import { ensureDir, mcPaths } from './paths'
import type { TaskHandle } from './tasks'
import { unzipTo } from './unzip'
import { getVersionDetail, getVersionManifest, invalidateVersionScan } from './versions'

const ASSET_BASE = 'https://resources.download.minecraft.net'

export interface LibraryResolverResult {
  /** 需要加入 classpath 的本地路径（相对 libraries 目录） */
  classpath: { name: string; path: string; url?: string; sha1?: string; size?: number }[]
  natives: { name: string; path: string; url: string; sha1?: string; size?: number; exclude?: string[] }[]
}

/** 解析版本库列表：区分 classpath 与原生库 */
export function resolveLibraries(libraries: Library[], features = undefined): LibraryResolverResult {
  const result: LibraryResolverResult = { classpath: [], natives: [] }
  const osName = currentOs()
  const seenKeys = new Set<string>()
  const seenPaths = new Set<string>()
  const nativeSeen = new Set<string>()
  for (const lib of libraries) {
    if (!ruleAllows(lib.rules, defaultFeatures())) continue
    if (lib.mmcOmit) continue
    const name = lib.name
    const artifact = lib.downloads?.artifact
    const path = artifact?.path ?? mavenToPath(name)
    const url = artifact?.url ?? (lib.url ? new URL(path.replace(/\\/g, '/'), lib.url.endsWith('/') ? lib.url : lib.url + '/').toString() : undefined)
    const sha1 = artifact?.sha1 ?? (lib as unknown as { sha1?: string }).sha1
    const size = artifact?.size ?? (lib as unknown as { size?: number }).size

    // 原生库（旧版格式：natives 映射 + classifiers）
    if (lib.natives) {
      const classifierTemplate = lib.natives[osName]
      if (classifierTemplate) {
        const classifier = classifierTemplate.replace('${arch}', process.arch === 'ia32' ? '32' : '64')
        const nativeArtifact = lib.downloads?.classifiers?.[classifier]
        const nativePath = nativeArtifact?.path ?? mavenToPath(`${name.split('@')[0]}:${classifier}`)
        const nativeUrl = nativeArtifact?.url ?? (lib.url ? new URL(nativePath, lib.url).toString() : undefined)
        if (nativeUrl && !nativeSeen.has(nativePath)) {
          nativeSeen.add(nativePath)
          result.natives.push({
            name,
            path: nativePath,
            url: nativeUrl,
            sha1: nativeArtifact?.sha1,
            size: nativeArtifact?.size,
            exclude: lib.extract?.exclude,
          })
        }
      }
    }

    if (!url) continue
    // 规则过滤后再按坐标去重：同一坐标（如不同系统的 LWJGL）只保留第一个可用项
    const key = libraryKey(lib)
    if (seenKeys.has(key) || seenPaths.has(path)) continue
    seenKeys.add(key)
    seenPaths.add(path)
    result.classpath.push({ name, path, url, sha1, size })
  }
  return result
}

function assetObjects(index: { objects: Record<string, { hash: string; size: number }> }): { hash: string; size: number }[] {
  const map = new Map<string, { hash: string; size: number }>()
  for (const obj of Object.values(index.objects ?? {})) {
    if (obj?.hash && !map.has(obj.hash)) map.set(obj.hash, obj)
  }
  return [...map.values()]
}

export interface InstallProgressHooks {
  task: TaskHandle
}

export async function installVersionFiles(
  root: string,
  versionId: string,
  json: VersionJson,
  task: TaskHandle,
  opts: { writeJson?: string | null; installAssets?: boolean; skipClientJar?: boolean } = {},
): Promise<void> {
  const paths = mcPaths(root)
  const versionDir = ensureDir(join(paths.versions, versionId))
  ensureDir(paths.libraries)
  ensureDir(paths.assetObjects)
  ensureDir(paths.assetIndexes)

  if (opts.writeJson) {
    writeFileSync(join(versionDir, `${versionId}.json`), opts.writeJson, 'utf8')
  }

  task.update({ stage: '解析版本文件' })
  const files: DownloadItem[] = []

  // 客户端 JAR
  const client = json.downloads?.client
  const jarPath = join(versionDir, `${versionId}.jar`)
  if (client?.url && !opts.skipClientJar) {
    files.push({ url: client.url, dest: jarPath, sha1: client.sha1, size: client.size, label: '客户端 JAR' })
  } else if (client?.url && opts.skipClientJar) {
    task.log('客户端 JAR 由父版本提供，跳过')
  } else {
    // 继承版本：尝试复用父版本 jar（无需额外文件）
    const parentId = json.inheritsFrom
    if (parentId && existsSync(join(paths.versions, parentId, `${parentId}.jar`))) {
      task.log(`复用 ${parentId} 的客户端 JAR`)
    }
  }

  // 依赖库
  const libs = resolveLibraries(json.libraries ?? [])
  for (const lib of libs.classpath) {
    files.push({ url: lib.url!, dest: join(paths.libraries, lib.path), sha1: lib.sha1, size: lib.size, label: lib.name })
  }
  for (const native of libs.natives) {
    files.push({ url: native.url, dest: join(paths.libraries, native.path), sha1: native.sha1, size: native.size, label: native.name })
  }

  // 资源索引
  const assetIndex = json.assetIndex
  if (assetIndex?.url) {
    files.push({ url: assetIndex.url, dest: join(paths.assetIndexes, `${assetIndex.id}.json`), sha1: assetIndex.sha1, label: '资源索引' })
  }

  // 日志配置（log4j，可选：缺失时游戏会退回默认日志格式）
  const optional: DownloadItem[] = []
  const loggingFile = json.logging?.client?.file
  if (loggingFile?.url) {
    optional.push({
      url: loggingFile.url,
      dest: join(root, 'assets', 'log_configs', loggingFile.id),
      sha1: loggingFile.sha1,
      size: loggingFile.size,
      label: '日志配置',
    })
  }

  task.update({ stage: '下载核心文件' })
  const first = await downloadAll(files, { task })
  if (first.failed.length) {
    throw new Error(`核心文件下载失败：${first.failed.slice(0, 3).map((f) => f.label ?? f.url).join('、')}${first.failed.length > 3 ? ' 等' : ''}`)
  }
  if (optional.length) {
    const res = await downloadAll(optional, { task })
    if (res.failed.length) task.log('日志配置文件获取失败，将使用游戏默认日志格式')
  }

  // 资源文件
  if (assetIndex && opts.installAssets !== false) {
    task.update({ stage: '读取资源索引' })
    const indexPath = join(paths.assetIndexes, `${assetIndex.id}.json`)
    const index = await readJsonFile<{ objects: Record<string, { hash: string; size: number }> }>(indexPath)
    if (index?.objects) {
      const all = assetObjects(index)
      const missing: DownloadItem[] = []
      let exist = 0
      for (const obj of all) {
        const sub = obj.hash.slice(0, 2)
        const dest = join(paths.assetObjects, sub, obj.hash)
        if (existsSync(dest)) {
          try {
            if (obj.size && statSync(dest).size === obj.size) {
              exist++
              continue
            }
          } catch {
            /* ignore */
          }
        }
        missing.push({ url: `${ASSET_BASE}/${sub}/${obj.hash}`, dest, sha1: obj.hash, size: obj.size, label: `资源 ${obj.hash.slice(0, 8)}` })
      }
      task.update({ stage: `下载资源文件（已有 ${exist} / ${all.length}）` })
      if (missing.length) {
        const res = await downloadAll(missing, { task })
        if (res.failed.length) {
          task.log(`有 ${res.failed.length} 个资源文件下载失败，游戏仍可启动但可能出现音效/贴图缺失`)
        }
      }
    }
  }

  // 解压原生库
  if (libs.natives.length) {
    const nativesDir = ensureDir(join(versionDir, `${versionId}-natives`))
    task.update({ stage: '解压原生库' })
    for (const native of libs.natives) {
      const archive = join(paths.libraries, native.path)
      if (!existsSync(archive)) continue
      try {
        const exclusions = (native.exclude ?? []).map((e) => e.replace(/\//g, '\\'))
        unzipTo(archive, nativesDir, { exclude: ['META-INF', ...exclusions] })
      } catch (err) {
        task.log(`解压 ${native.path} 失败：${String((err as Error).message)}`)
      }
    }
  }

  invalidateVersionScan(root)
}

export interface InstallVanillaOptions {
  root: string
  versionId: string
  task: TaskHandle
  installAssets?: boolean
  /** 如果版本已存在则跳过 JSON 写入 */
  overwrite?: boolean
}

/** 安装原版版本（JSON + JAR + 依赖库 + 资源） */
export async function installVanillaVersion(opts: InstallVanillaOptions): Promise<{ versionId: string; jsonPath: string }> {
  const { root, versionId, task } = opts
  const paths = mcPaths(root)
  ensureDir(paths.versions)
  task.update({ stage: '获取版本清单' })
  const manifest = await getVersionManifest()
  const remote = manifest.versions.find((v) => v.id === versionId)
  if (!remote) throw new Error(`版本列表中找不到 ${versionId}`)
  task.update({ stage: `读取 ${versionId} 版本信息` })
  const { json } = await getVersionDetail(remote)
  await installVersionFiles(root, versionId, json, task, {
    writeJson: JSON.stringify(json, null, 2),
    installAssets: opts.installAssets,
  })
  task.update({ stage: '安装完成' })
  return { versionId, jsonPath: join(paths.versions, versionId, `${versionId}.json`) }
}

export interface LocalIntegrityReport {
  ready: boolean
  missingFiles: number
  missingAssets: number
  hasJar: boolean
  hasJson: boolean
}

/** 快速检查本地版本完整性（不下载） */
export async function checkIntegrity(root: string, versionId: string, json: VersionJson): Promise<LocalIntegrityReport> {
  const paths = mcPaths(root)
  let missingFiles = 0
  let missingAssets = 0
  const hasJson = existsSync(join(paths.versions, versionId, `${versionId}.json`))
  const hasJar = existsSync(join(paths.versions, versionId, `${versionId}.jar`)) || Boolean(json.inheritsFrom)
  const libs = resolveLibraries(json.libraries ?? [])
  for (const lib of libs.classpath) if (!existsSync(join(paths.libraries, lib.path))) missingFiles++
  for (const native of libs.natives) if (!existsSync(join(paths.libraries, native.path))) missingFiles++
  if (json.assetIndex) {
    const index = await readJsonFile<{ objects: Record<string, { hash: string }> }>(join(paths.assetIndexes, `${json.assetIndex.id}.json`))
    if (index?.objects) {
      for (const obj of new Set(Object.values(index.objects).map((o) => o.hash))) {
        if (!existsSync(join(paths.assetObjects, obj.slice(0, 2), obj))) missingAssets++
      }
    }
  }
  return {
    ready: hasJar && missingFiles === 0 && missingAssets === 0,
    missingFiles,
    missingAssets,
    hasJar,
    hasJson,
  }
}
