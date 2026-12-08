import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

let cached: string | null = null

const APP_DIR_NAME = 'Riptide'
/** 旧版本使用的数据目录，升级时自动迁移 */
const LEGACY_DIR_NAMES = ['TideLauncher']

function migrateLegacy(base: string, target: string): void {
  // 新目录可能已被 Chromium 缓存创建，以 config.json 是否存在判断是否已迁移
  if (existsSync(join(target, 'config.json'))) return
  for (const legacyName of LEGACY_DIR_NAMES) {
    const legacy = join(base, legacyName)
    if (!existsSync(legacy) || resolve(legacy) === resolve(target)) continue
    for (const entry of readdirSync(legacy)) {
      const from = join(legacy, entry)
      const to = join(target, entry)
      if (existsSync(to)) continue
      try {
        renameSync(from, to)
      } catch {
        /* 单个条目被占用时保留在原目录，下次再试 */
      }
    }
    try {
      if (readdirSync(legacy).length === 0) rmdirSync(legacy)
    } catch {
      /* 旧目录非空时保留 */
    }
  }
}

export function dataDir(): string {
  if (cached) return cached
  const override = process.env.TIDE_DATA_DIR
  if (override && override.trim()) {
    cached = override
  } else {
    const base = app.getPath('appData')
    const target = join(base, APP_DIR_NAME)
    migrateLegacy(base, target)
    cached = target
  }
  ensureDir(cached)
  return cached
}

export function ensureDir(dir: string): string {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function file(name: string, ...rest: string[]): string {
  return join(dataDir(), name, ...rest)
}

export interface McPaths {
  root: string
  versions: string
  libraries: string
  assets: string
  assetIndexes: string
  assetObjects: string
}

export function mcPaths(root: string): McPaths {
  return {
    root,
    versions: join(root, 'versions'),
    libraries: join(root, 'libraries'),
    assets: join(root, 'assets'),
    assetIndexes: join(root, 'assets', 'indexes'),
    assetObjects: join(root, 'assets', 'objects'),
  }
}

/** 启动器自身管理的 JRE */
export function jreDir(): string {
  return ensureDir(file('jre'))
}

export function instancesDir(): string {
  return ensureDir(file('instances'))
}

export function cacheDir(): string {
  return ensureDir(file('cache'))
}

export function logsDir(): string {
  return ensureDir(file('logs'))
}

export function authlibDir(): string {
  return ensureDir(file('authlib'))
}

export function toPosix(p: string): string {
  return p.replace(/\\/g, '/')
}
