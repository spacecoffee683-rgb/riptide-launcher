import { spawn } from 'node:child_process'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LoaderBuild, LoaderType } from '../../shared/types'
import { fetchJson } from './net'
import { cacheDir, ensureDir, mcPaths } from './paths'
import { installVersionFiles, installVanillaVersion } from './installer'
import type { TaskHandle } from './tasks'
import { ensureJavaFor, requiredJavaMajor, runCapture } from './java'
import type { JavaInfo } from '../../shared/types'
import { invalidateVersionScan, resolveVersion, scanLocalVersions, versionExists } from './versions'
import { BMCLAPI } from './net'
import { readZipText } from './unzip'
import { downloadAll } from './net'

export async function listLoaderBuilds(type: LoaderType, mcVersion: string): Promise<LoaderBuild[]> {
  if (type === 'fabric') {
    const perMc = await fetchJson<{ loader: { version: string; stable?: boolean } }[]>(
      `${BMCLAPI}/fabric-meta/v2/versions/loader/${encodeURIComponent(mcVersion)}`,
    ).catch(() => null)
    if (perMc?.length) return perMc.filter((v) => v.loader?.version).map((v) => ({ type, version: v.loader.version, mcVersion, stable: v.loader.stable }))
    const list = await fetchJson<{ version: string; stable: boolean }[]>(`${BMCLAPI}/fabric-meta/v2/versions/loader`)
    return list
      .filter((v) => v.version)
      .slice(0, 60)
      .map((v) => ({ type, version: v.version, mcVersion, stable: v.stable }))
  }
  if (type === 'quilt') {
    const perMc = await fetchJson<{ loader?: { version: string }; version?: string }[]>(
      `${BMCLAPI}/quilt-meta/v3/versions/loader/${encodeURIComponent(mcVersion)}`,
    ).catch(() => null)
    if (perMc?.length) {
      return perMc
        .map((v) => v.loader?.version ?? v.version)
        .filter((v): v is string => Boolean(v))
        .slice(0, 60)
        .map((version) => ({ type, version, mcVersion, stable: true }))
    }
    const list = await fetchJson<{ version: string; build?: number }[]>(`${BMCLAPI}/quilt-meta/v3/versions/loader`)
    return list
      .filter((v) => v.version)
      .slice(0, 60)
      .map((v) => ({ type, version: v.version, mcVersion, stable: true }))
  }
  if (type === 'forge') {
    const list = await fetchJson<{ version: string; build: number; mcversion: string }[]>(`${BMCLAPI}/forge/minecraft/${encodeURIComponent(mcVersion)}`)
    return list
      .filter((v) => v.version)
      .map((v, i) => ({ type, version: v.version, mcVersion, stable: i === 0, channel: String(v.build) }))
  }
  if (type === 'neoforge') {
    const list = await fetchJson<{ version: string; installerPath?: string }[]>(`${BMCLAPI}/neoforge/list/${encodeURIComponent(mcVersion)}`)
    return list.filter((v) => v.version).map((v) => ({ type, version: v.version, mcVersion, stable: false }))
  }
  return []
}

export async function listLoaderMcVersions(type: LoaderType): Promise<string[]> {
  if (type === 'forge') {
    const list = await fetchJson<{ version: string }[]>(`${BMCLAPI}/forge/minecraft`)
    return list.map((v) => v.version)
  }
  if (type === 'neoforge') {
    const list = await fetchJson<{ version: string }[]>(`${BMCLAPI}/neoforge/list`)
    return list.map((v) => v.version)
  }
  return []
}

function ensureLauncherProfiles(root: string): void {
  const profiles = join(root, 'launcher_profiles.json')
  if (!existsSync(profiles)) {
    writeFileSync(
      profiles,
      JSON.stringify({ profiles: {}, settings: {}, version: 3, selectedProfile: '', clientToken: '' }, null, 2),
      'utf8',
    )
  }
}

async function ensureBaseVersion(root: string, mcVersion: string, task: TaskHandle): Promise<void> {
  if (versionExists(root, mcVersion)) return
  task.log(`基础版本 ${mcVersion} 未安装，先安装原版`)
  await installVanillaVersion({ root, versionId: mcVersion, task })
}

async function installFabricLike(root: string, mcVersion: string, loader: 'fabric' | 'quilt', loaderVersion: string, task: TaskHandle): Promise<string> {
  await ensureBaseVersion(root, mcVersion, task)
  task.update({ stage: '获取加载器配置' })
  const base = loader === 'fabric' ? `${BMCLAPI}/fabric-meta/v2/versions/loader` : `${BMCLAPI}/quilt-meta/v3/versions/loader`
  const profile = await fetchJson<{ id: string; inheritsFrom: string; libraries?: unknown[] }>(
    `${base}/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`,
  )
  if (!profile?.id) throw new Error('加载器配置获取失败')
  const versionId = profile.id
  const versionDir = ensureDir(join(mcPaths(root).versions, versionId))
  writeFileSync(join(versionDir, `${versionId}.json`), JSON.stringify(profile, null, 2), 'utf8')
  invalidateVersionScan(root)
  task.update({ stage: '下载加载器依赖' })
  await installVersionFiles(root, versionId, profile as never, task, { writeJson: null, installAssets: false })
  invalidateVersionScan(root)
  return versionId
}

function spawnInstaller(javaPath: string, jarPath: string, root: string, task: TaskHandle): Promise<void> {
  return new Promise((resolve, reject) => {
    ensureLauncherProfiles(root)
    const args = ['-jar', jarPath, '--installClient', root]
    task.log(`执行安装器：${javaPath} ${args.join(' ')}`)
    const child = spawn(javaPath, args, { cwd: root, windowsHide: true })
    let tail: string[] = []
    const onData = (buf: Buffer): void => {
      const text = buf.toString('utf8')
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed) continue
        tail.push(trimmed)
        if (tail.length > 40) tail = tail.slice(-40)
        task.log(trimmed)
        if (/Downloading|Installing|Extracting|Building|Patching/i.test(trimmed)) {
          task.update({ stage: trimmed.slice(0, 90) })
        }
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    const timer = setTimeout(() => {
      task.log('安装器运行超时，已终止')
      child.kill()
      reject(new Error('安装器运行超时（15 分钟）'))
    }, 15 * 60 * 1000)
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`安装器退出码 ${code}：${tail.slice(-6).join(' | ')}`))
    })
  })
}

async function prefetchInstallerLibraries(jarPath: string, root: string, task: TaskHandle): Promise<void> {
  const libsDir = ensureDir(mcPaths(root).libraries)
  const profiles: unknown[] = []
  for (const name of ['install_profile.json', 'version.json']) {
    try {
      const text = readZipText(jarPath, name)
      if (text) profiles.push(JSON.parse(text))
    } catch {
      /* ignore */
    }
  }
  const items: { url: string; dest: string; sha1?: string; size?: number; label?: string }[] = []
  const visit = (libs: unknown): void => {
    if (!Array.isArray(libs)) return
    for (const lib of libs as { name?: string; url?: string; downloads?: { artifact?: { path?: string; url?: string; sha1?: string; size?: number } } }[]) {
      const artifact = lib?.downloads?.artifact
      if (!artifact?.url || !lib?.name) continue
      const path = artifact.path ?? lib.name
      const dest = join(libsDir, path)
      if (existsSync(dest)) continue
      items.push({ url: artifact.url, dest, sha1: artifact.sha1, size: artifact.size, label: lib.name })
    }
  }
  for (const profile of profiles as Record<string, unknown>[]) {
    visit(profile?.libraries)
    const versionInfo = profile?.versionInfo as Record<string, unknown> | undefined
    visit(versionInfo?.libraries)
  }
  if (items.length) {
    task.update({ stage: `预下载 ${items.length} 个安装器依赖` })
    task.log(`预下载安装器依赖 ${items.length} 个（镜像加速）`)
    const res = await downloadAll(items, { task })
    if (res.failed.length) task.log(`有 ${res.failed.length} 个依赖未能预下载，安装器将自行尝试`)
  }
}

function detectInstalledVersion(root: string, mcVersion: string, loader: LoaderType, before: Set<string>): string | null {
  const dirs = readdirSync(mcPaths(root).versions ?? root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
  const added = dirs.filter((d) => !before.has(d))
  const match = (name: string): boolean => {
    const lower = name.toLowerCase()
    if (loader === 'forge') return lower.includes('forge') && !lower.includes('neo')
    if (loader === 'neoforge') return lower.includes('neoforge') || lower.includes('neo-forge')
    return true
  }
  const candidates = (added.length ? added : dirs).filter(match)
  if (!candidates.length) return null
  const withJson = candidates.filter((id) => versionExists(root, id))
  return withJson[0] ?? candidates[0] ?? null
}

async function installWithInstaller(
  root: string,
  mcVersion: string,
  loader: LoaderType,
  loaderVersion: string,
  buildToken: string | undefined,
  task: TaskHandle,
): Promise<string> {
  await ensureBaseVersion(root, mcVersion, task)
  const java: JavaInfo = await ensureJavaFor(requiredJavaMajor(mcVersion), task)
  const installerDir = ensureDir(join(cacheDir(), 'installers'))
  let installerUrl: string
  let filename: string
  if (loader === 'forge') {
    const build = buildToken
    const installerVersion = `${mcVersion}-${loaderVersion}`
    filename = `forge-${installerVersion}-installer.jar`
    installerUrl = build
      ? `${BMCLAPI}/forge/download/${build}`
      : `https://maven.minecraftforge.net/net/minecraftforge/forge/${installerVersion}/forge-${installerVersion}-installer.jar`
  } else {
    filename = `neoforge-${loaderVersion}-installer.jar`
    installerUrl = `${BMCLAPI}/maven/net/neoforged/neoforge/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`
  }
  const jarPath = join(installerDir, filename)
  if (!existsSync(jarPath)) {
    task.update({ stage: '下载加载器安装器' })
    const { failed } = await downloadAll([{ url: installerUrl, dest: jarPath, label: filename }], { task })
    if (failed.length) throw new Error('加载器安装器下载失败，可能是镜像暂不支持该版本')
  }
  await prefetchInstallerLibraries(jarPath, root, task).catch((err) => task.log(`预下载依赖失败：${String((err as Error).message)}`))

  const before = new Set(
    existsSync(mcPaths(root).versions)
      ? readdirSync(mcPaths(root).versions, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name)
      : [],
  )
  task.update({ stage: '运行加载器安装器（可能需要数分钟）' })
  await spawnInstaller(java.path, jarPath, root, task)
  invalidateVersionScan(root)
  const versionId = detectInstalledVersion(root, mcVersion, loader, before)
  if (!versionId) throw new Error('安装器执行完成，但未找到生成的版本，请查看日志')
  return versionId
}

export interface InstallLoaderOptions {
  root: string
  mcVersion: string
  loader: LoaderType
  loaderVersion: string
  buildToken?: string
  task: TaskHandle
}

export async function installLoader(opts: InstallLoaderOptions): Promise<{ versionId: string; loader: LoaderType; loaderVersion: string }> {
  const { root, mcVersion, loader, loaderVersion, task } = opts
  if (loader === 'vanilla') {
    await installVanillaVersion({ root, versionId: mcVersion, task })
    return { versionId: mcVersion, loader, loaderVersion: '' }
  }
  if (loader === 'fabric' || loader === 'quilt') {
    const versionId = await installFabricLike(root, mcVersion, loader, loaderVersion, task)
    return { versionId, loader, loaderVersion }
  }
  const versionId = await installWithInstaller(root, mcVersion, loader, loaderVersion, opts.buildToken, task)
  return { versionId, loader, loaderVersion }
}

export interface LoaderVersionInfo {
  mcVersion: string
  loader: LoaderType
  loaderVersion?: string
}

export async function describeVersion(root: string, versionId: string): Promise<LoaderVersionInfo> {
  const resolved = await resolveVersion(root, versionId)
  return { mcVersion: resolved.mcVersion, loader: resolved.loader, loaderVersion: resolved.loaderVersion }
}

export async function listInstalledLoaderVersions(root: string, loader: LoaderType): Promise<string[]> {
  const list = await scanLocalVersions(root)
  return list.filter((v) => v.loader === loader).map((v) => v.mcVersion)
}
