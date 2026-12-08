// Minecraft 版本 JSON 类型与规则求值
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export interface OsRule {
  name?: 'windows' | 'osx' | 'linux' | string
  arch?: string
  version?: string
}

export interface Rule {
  action: 'allow' | 'disallow'
  os?: OsRule
  features?: Record<string, boolean>
}

export type VersionArg = string | { rules?: Rule[]; value: string | string[] }

export interface ArgsPair {
  game?: VersionArg[]
  jvm?: VersionArg[]
}

export interface LibraryArtifact {
  path?: string
  url: string
  sha1?: string
  size?: number
}

export interface Library {
  name: string
  url?: string
  downloads?: { artifact?: LibraryArtifact; classifiers?: Record<string, LibraryArtifact> }
  natives?: Record<string, string>
  extract?: { exclude?: string[] }
  rules?: Rule[]
  mmcOmit?: boolean
}

export interface AssetIndexRef {
  id: string
  sha1: string
  size: number
  totalSize: number
  url: string
}

export interface VersionJson {
  id: string
  type?: string
  inheritsFrom?: string
  mainClass?: string
  minecraftArguments?: string
  arguments?: { game?: VersionArg[]; jvm?: VersionArg[] }
  libraries?: Library[]
  downloads?: { client?: LibraryArtifact; server?: LibraryArtifact }
  assetIndex?: AssetIndexRef
  assets?: string
  javaVersion?: { component: string; majorVersion: number }
  logging?: { client?: { argument: string; file: { id: string; url: string; sha1?: string; size?: number }; type: string } }
  complianceLevel?: number
  minimumLauncherVersion?: number
  releaseTime?: string
  time?: string
  clientVersion?: string
  jar?: string
  [key: string]: unknown
}

export interface FeatureContext {
  has_custom_resolution: boolean
  is_demo_user: boolean
  has_quick_plays_support: boolean
  is_quick_play_singleplayer: boolean
  is_quick_play_multiplayer: boolean
  is_quick_play_realms: boolean
}

export function defaultFeatures(): FeatureContext {
  return {
    has_custom_resolution: false,
    is_demo_user: false,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  }
}

export function currentOs(): 'windows' | 'osx' | 'linux' {
  if (process.platform === 'win32') return 'windows'
  if (process.platform === 'darwin') return 'osx'
  return 'linux'
}

export function currentArch(): string {
  if (process.arch === 'x64') return 'x86_64'
  if (process.arch === 'ia32') return 'x86'
  if (process.arch === 'arm64') return 'arm64'
  return process.arch
}

export function ruleAllows(rules: Rule[] | undefined, features: FeatureContext, osVersion = ''): boolean {
  if (!rules || rules.length === 0) return true
  let allowed = false
  for (const rule of rules) {
    let matched = true
    if (rule.os) {
      if (rule.os.name && rule.os.name !== currentOs()) matched = false
      if (matched && rule.os.arch) {
        const arch = rule.os.arch
        const cur = currentArch()
        if (arch === 'x86') matched = currentArch() === 'x86'
        else if (arch === 'x86_64') matched = cur === 'x86_64' || cur === 'x86'
        else if (arch !== cur) matched = false
      }
      if (matched && rule.os.version) {
        try {
          if (!new RegExp(rule.os.version).test(osVersion || process.getSystemVersion?.() || '')) matched = false
        } catch {
          matched = false
        }
      }
    }
    if (matched && rule.features) {
      for (const [key, value] of Object.entries(rule.features)) {
        if ((features as unknown as Record<string, boolean>)[key] !== value) matched = false
      }
    }
    if (matched) allowed = rule.action === 'allow'
  }
  return allowed
}

/** 展开参数列表，处理 rules 与 ${} 占位符 */
export function expandArgs(args: VersionArg[] | undefined, features: FeatureContext, vars: Record<string, string>, osVersion = ''): string[] {
  if (!args) return []
  const out: string[] = []
  for (const arg of args) {
    if (typeof arg === 'string') {
      out.push(substitute(arg, vars))
      continue
    }
    if (!ruleAllows(arg.rules, features, osVersion)) continue
    const values = Array.isArray(arg.value) ? arg.value : [arg.value]
    for (const value of values) out.push(substitute(value, vars))
  }
  return out
}

export function substitute(value: string, vars: Record<string, string>): string {
  return value.replace(/\$\{([^}]+)\}/g, (whole, key: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) return vars[key]
    return whole
  })
}

/** Minecraft 原生库名 → 相对路径 group/artifact/version/artifact-version[-classifier].ext */
export function mavenToPath(name: string): string {
  const [coords, ext = 'jar'] = name.split('@')
  const parts = coords.split(':')
  const [group, artifact, version] = parts
  const classifier = parts[3] ? `-${parts[3]}` : ''
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${artifact}-${version}${classifier}.${ext}`
}

/** 库去重键：同一 group:artifact:classifier 只保留一个（子版本优先） */
export function libraryKey(lib: Library): string {
  const name = lib.name
  const [coords, ext = 'jar'] = name.split('@')
  const parts = coords.split(':')
  return `${parts[0]}:${parts[1]}:${parts[3] ?? ''}@${ext}`
}

export function findVersionJson(dir: string, versionId: string): string | null {
  const direct = join(dir, 'versions', versionId, `${versionId}.json`)
  if (existsSync(direct)) return direct
  const vdir = join(dir, 'versions', versionId)
  if (!existsSync(vdir)) return null
  const lower = versionId.toLowerCase()
  try {
    const files = readdirSync(vdir).filter((f) => f.toLowerCase().endsWith('.json'))
    const exact = files.find((f) => f.toLowerCase() === `${lower}.json`)
    if (exact) return join(vdir, exact)
    const candidates = files.filter((f) => f.toLowerCase().includes(lower) || lower.includes(f.toLowerCase().replace(/\.json$/, '')))
    if (candidates.length === 1) return join(vdir, candidates[0])
    if (files.length === 1) return join(vdir, files[0])
  } catch {
    return null
  }
  return null
}
