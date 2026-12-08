import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { JavaInfo } from '../../shared/types'
import { jreDir, dataDir } from './paths'
import { spawn } from 'node:child_process'
import { downloadAll } from './net'
import { unzipTo } from './unzip'
import type { TaskHandle } from './tasks'
import { store } from './store'

const cache = new Map<string, { at: number; info: JavaInfo | null }>()

function javaExeName(): string {
  return process.platform === 'win32' ? 'java.exe' : 'java'
}

export function majorFromVersion(version: string): number {
  const parts = version.split(/[._-]/)
  if (parts[0] === '1') return Number(parts[1] ?? 0)
  return Number(parts[0] ?? 0)
}

export function runCapture(exe: string, args: string[], timeout = 8000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let done = false
    const child = spawn(exe, args, { windowsHide: true })
    const timer = setTimeout(() => {
      if (!done) {
        done = true
        try {
          child.kill()
        } catch {
          /* ignore */
        }
        resolve({ code: -1, stdout, stderr })
      }
    }, timeout)
    child.stdout?.on('data', (d: Buffer) => {
      stdout += d.toString('utf8')
      if (stdout.length > 200000) stdout = stdout.slice(-100000)
    })
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString('utf8')
      if (stderr.length > 200000) stderr = stderr.slice(-100000)
    })
    child.on('error', () => {
      if (!done) {
        done = true
        clearTimeout(timer)
        resolve({ code: -1, stdout, stderr })
      }
    })
    child.on('exit', (code) => {
      if (!done) {
        done = true
        clearTimeout(timer)
        resolve({ code: code ?? -1, stdout, stderr })
      }
    })
  })
}

export async function probeJava(path: string): Promise<JavaInfo | null> {
  if (!existsSync(path)) return null
  let mtime = 0
  try {
    mtime = statSync(path).mtimeMs
  } catch {
    mtime = 0
  }
  const hit = cache.get(path)
  if (hit && hit.at === mtime) return hit.info
  const exe = path.toLowerCase().endsWith('.exe') || process.platform !== 'win32' ? path : path
  const res = await runCapture(exe, ['-XshowSettings:properties', '-version'])
  const text = `${res.stdout}\n${res.stderr}`
  const versionMatch = text.match(/java\.version\s*=\s*([^\s]+)/) ?? text.match(/version\s+"([^"]+)"/)
  if (!versionMatch) {
    cache.set(path, { at: mtime, info: null })
    return null
  }
  const version = versionMatch[1].trim()
  const major = majorFromVersion(version)
  if (!major || major < 6) {
    cache.set(path, { at: mtime, info: null })
    return null
  }
  const archText = text.match(/os\.arch\s*=\s*([^\s]+)/)?.[1] ?? ''
  let arch: JavaInfo['arch'] = 'unknown'
  if (/aarch64|arm64/i.test(archText)) arch = 'arm64'
  else if (/amd64|x86_64|x64/i.test(archText)) arch = 'x64'
  else if (/x86|i386/i.test(archText)) arch = 'x86'

  let vendor = 'Unknown'
  if (/Temurin|Adoptium|AdoptOpenJDK/i.test(text)) vendor = 'Adoptium'
  else if (/Zulu/i.test(text)) vendor = 'Azul Zulu'
  else if (/Microsoft/i.test(text)) vendor = 'Microsoft'
  else if (/GraalVM/i.test(text)) vendor = 'GraalVM'
  else if (/Liberica|BellSoft/i.test(text)) vendor = 'BellSoft'
  else if (/Corretto|Amazon/i.test(text)) vendor = 'Amazon Corretto'
  else if (/Dragonwell|Alibaba/i.test(text)) vendor = 'Alibaba Dragonwell'
  else if (/Oracle|HotSpot.*Oracle/i.test(text)) vendor = 'Oracle'
  else if (/OpenJDK/i.test(text)) vendor = 'OpenJDK'

  const source: JavaInfo['source'] = path.includes(`${join('jre')}`) || path.includes(dataDir()) ? 'launcher' : 'manual'
  const info: JavaInfo = { path, version, major, vendor, arch, source }
  cache.set(path, { at: mtime, info })
  return info
}

function globJavaExes(base: string, maxDepth = 3): string[] {
  const out: string[] = []
  const exe = javaExeName()
  function walk(dir: string, depth: number): void {
    if (depth > maxDepth || out.length > 40) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    if (entries.some((e) => e.isFile() && e.name.toLowerCase() === exe)) {
      out.push(join(dir, exe))
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (['legal', 'conf', 'lib', 'modules', 'include', 'man', 'docs'].includes(entry.name.toLowerCase())) continue
      walk(join(dir, entry.name), depth + 1)
    }
  }
  walk(base, 0)
  return out
}

export function candidateJavaPaths(): string[] {
  const paths = new Set<string>()
  const win = process.platform === 'win32'
  const exe = javaExeName()
  const s = store.get()

  if (s.javaPath) paths.add(s.javaPath)
  if (process.env.JAVA_HOME) paths.add(join(process.env.JAVA_HOME, 'bin', exe))
  if (process.env.JDK_HOME) paths.add(join(process.env.JDK_HOME, 'bin', exe))

  for (const dir of (process.env.PATH ?? '').split(win ? ';' : ':')) {
    if (dir) paths.add(join(dir, exe))
  }

  const roots: string[] = []
  if (win) {
    const pf = process.env['ProgramFiles'] ?? 'C:\\Program Files'
    const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
    const local = process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local')
    roots.push(
      join(pf, 'Java'),
      join(pf86, 'Java'),
      join(pf, 'Eclipse Adoptium'),
      join(pf, 'Eclipse Foundation'),
      join(pf, 'Microsoft'),
      join(pf, 'Zulu'),
      join(pf, 'BellSoft'),
      join(pf, 'Amazon Corretto'),
      join(pf, 'Semeru'),
      join(pf, 'Android'),
      join(local, 'Programs', 'Eclipse Adoptium'),
      join(local, 'Programs', 'Java'),
      join(local, 'Programs', 'Microsoft'),
    )
  } else {
    roots.push('/Library/Java/JavaVirtualMachines', '/usr/lib/jvm', '/opt/java', join(homedir(), '.jdks'))
  }
  for (const root of roots) {
    if (!existsSync(root)) continue
    let entries: string[] = []
    try {
      entries = readdirSync(root, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => join(root, e.name))
    } catch {
      continue
    }
    for (const entry of entries) {
      const direct = join(entry, 'bin', exe)
      if (existsSync(direct)) paths.add(direct)
      const contents = join(entry, 'Contents', 'Home', 'bin', exe)
      if (existsSync(contents)) paths.add(contents)
      for (const nested of globJavaExes(entry, 3)) paths.add(nested)
    }
  }

  // 启动器自管理的 JRE
  const own = join(jreDir())
  if (existsSync(own)) {
    for (const child of readdirSync(own, { withFileTypes: true })) {
      if (child.isDirectory()) for (const exePath of globJavaExes(join(own, child.name), 4)) paths.add(exePath)
    }
  }

  // 官方启动器 runtime 与各游戏目录下的 runtime
  const mojangRoots = [
    join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), '.minecraft', 'runtime'),
    ...s.gameRoots.map((g) => join(g.path, 'runtime')),
  ]
  for (const runtime of mojangRoots) {
    if (!existsSync(runtime)) continue
    for (const exePath of globJavaExes(runtime, 5)) paths.add(exePath)
  }

  return [...paths].filter((p) => existsSync(p))
}

export async function detectJava(extra: string[] = []): Promise<JavaInfo[]> {
  const paths = [...new Set([...extra, ...candidateJavaPaths()])]
  const result: JavaInfo[] = []
  const limit = 6
  let cursor = 0
  async function worker(): Promise<void> {
    for (;;) {
      const i = cursor++
      if (i >= paths.length) return
      const info = await probeJava(paths[i])
      if (info) result.push(info)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, paths.length) }, () => worker()))
  const seen = new Set<string>()
  const unique: JavaInfo[] = []
  for (const info of result.sort((a, b) => b.major - a.major || a.path.localeCompare(b.path))) {
    const key = `${info.major}-${info.vendor}-${info.version}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(info)
  }
  return unique
}

export function pickJava(list: JavaInfo[], major: number): JavaInfo | null {
  if (!list.length) return null
  const exact = list.filter((j) => j.major === major)
  if (exact.length) return exact[0]
  const higher = list.filter((j) => j.major > major).sort((a, b) => a.major - b.major)
  if (higher.length) return higher[0]
  const lower = list.filter((j) => j.major < major).sort((a, b) => b.major - a.major)
  return lower[0] ?? null
}

export function requiredJavaMajor(mcVersion: string, jsonMajor?: number): number {
  if (jsonMajor && jsonMajor >= 6) return jsonMajor
  const clean = mcVersion.replace(/^.*?(?=\d)/, '')
  const match = clean.match(/^(\d+)\.(\d+)(?:\.(\d+))?/)
  if (match) {
    const minor = Number(match[2])
    const patch = Number(match[3] ?? 0)
    if (Number(match[1]) === 1) {
      if (minor <= 16) return 8
      if (minor === 17) return 16
      if (minor <= 20 && !(minor === 20 && patch >= 5)) return 17
      return 21
    }
    // 新的年份版本号（如 26.1）
    return 21
  }
  return 21
}

export async function ensureJavaFor(major: number, task?: TaskHandle): Promise<JavaInfo> {
  const list = await detectJava()
  const found = pickJava(list, major)
  // 已有不低于目标大版本的 Java 时直接复用，避免无谓的 100+ MB 下载
  if (found && found.major >= major) return found
  if (!store.get().javaAuto && found) return found
  return downloadJre(major, task)
}

// ---------------------------------------------------------------------------
// 自动下载 JRE（Adoptium / GitHub Releases）
// ---------------------------------------------------------------------------

const ADOPTIUM_REPO: Record<number, string> = {
  8: 'temurin8-binaries',
  11: 'temurin11-binaries',
  17: 'temurin17-binaries',
  21: 'temurin21-binaries',
  25: 'temurin25-binaries',
}

interface GithubRelease {
  tag_name: string
  assets: { name: string; browser_download_url: string; size: number }[]
}

function platformAssetPatterns(): RegExp[] {
  if (process.platform === 'win32') {
    return [/OpenJDK\d+U-jre_x64_windows_hotspot_.*\.zip$/i, /OpenJDK\d+U-jdk_x64_windows_hotspot_.*\.zip$/i]
  }
  if (process.platform === 'darwin') {
    return [/OpenJDK\d+U-jre_(x64|aarch64)_mac_hotspot_.*\.tar\.gz$/i, /OpenJDK\d+U-jdk_(x64|aarch64)_mac_hotspot_.*\.tar\.gz$/i]
  }
  return [/OpenJDK\d+U-jre_(x64|aarch64)_linux_hotspot_.*\.tar\.gz$/i, /OpenJDK\d+U-jdk_(x64|aarch64)_linux_hotspot_.*\.tar\.gz$/i]
}

async function fetchAdoptiumJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Riptide/0.3', Accept: 'application/vnd.github+json' } })
  if (!res.ok) throw new Error(`无法获取 Java 下载信息（HTTP ${res.status}）`)
  return res.json()
}

export async function downloadJre(major: number, task?: TaskHandle): Promise<JavaInfo> {
  const repo = ADOPTIUM_REPO[major]
  if (!repo) throw new Error(`暂不支持自动下载 Java ${major}，请手动安装后在设置中选择`)
  const targetRoot = join(jreDir(), `temurin-${major}`)
  const existing = existsSync(targetRoot) ? globJavaExes(targetRoot, 5) : []
  if (existing.length) {
    const info = await probeJava(existing[0])
    if (info && info.major >= major) return { ...info, source: 'launcher' }
  }

  task?.update({ stage: `查询 Java ${major} 下载地址` })
  const patterns = platformAssetPatterns()
  let asset: GithubRelease['assets'][number] | null = null
  try {
    // 优先在最近若干个正式版本里找 JRE（体积小），找不到再退回最新版的 JDK
    const recentRaw = (await fetchAdoptiumJson(`https://api.github.com/repos/adoptium/${repo}/releases?per_page=8`)) as unknown
    const list: GithubRelease[] = Array.isArray(recentRaw) ? (recentRaw as GithubRelease[]) : [recentRaw as GithubRelease]
    for (const release of list) {
      const match = release.assets?.find((a) => /_jre_/i.test(a.name) && patterns[0].test(a.name))
      if (match) {
        asset = match
        break
      }
    }
    if (!asset) {
      const latest = list[0] ?? ((await fetchAdoptiumJson(`https://api.github.com/repos/adoptium/${repo}/releases/latest`)) as GithubRelease)
      const fallback = latest.assets?.find((a) => patterns[1].test(a.name) && !/debugimage/i.test(a.name))
      if (fallback) asset = fallback
    }
  } catch (err) {
    throw new Error(`无法获取 Java ${major} 下载信息：${String((err as Error)?.message ?? err)}`)
  }
  if (!asset) throw new Error(`未找到适用于当前系统的 Java ${major} 安装包`)

  const archive = join(jreDir(), 'downloads', asset.name)
  task?.update({ stage: `下载 Java ${major}（${Math.round(asset.size / 1024 / 1024)} MB）`, totalBytes: asset.size })
  const { failed } = await downloadAll([{ url: asset.browser_download_url, dest: archive, size: asset.size, mirror: false, label: asset.name }], {
    task,
    concurrency: 4,
  })
  if (failed.length) throw new Error(`Java ${major} 下载失败`)
  task?.update({ stage: '解压 Java 运行时' })
  const extractDir = join(jreDir(), `extract-${major}-${Date.now()}`)
  if (asset.name.endsWith('.zip')) {
    unzipTo(archive, extractDir)
  } else {
    await new Promise<void>((resolve, reject) => {
      const child = spawn('tar', ['-xzf', archive, '-C', extractDir], { windowsHide: true })
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('解压失败'))))
      child.on('error', reject)
    })
  }
  const exes = globJavaExes(extractDir, 4)
  if (!exes.length) throw new Error('解压后未找到 java 可执行文件')
  const info = await probeJava(exes[0])
  if (!info) throw new Error('下载的 Java 无法运行')
  // 移动到 jre/temurin-<major>-<version>
  const finalDir = join(jreDir(), `temurin-${major}-${info.version}`)
  try {
    const { renameSync } = require('node:fs') as typeof import('node:fs')
    if (!existsSync(finalDir)) renameSync(extractDir, finalDir)
  } catch {
    /* 跨盘时保留原地 */
  }
  const movedExes = globJavaExes(existsSync(finalDir) ? finalDir : extractDir, 4)
  return { ...info, path: movedExes[0] ?? exes[0], source: 'launcher' }
}
