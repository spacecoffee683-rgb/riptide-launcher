// 实例详情：文件、截图与官方更新日志
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { InstanceDetail, InstanceView, LinkedFile, ScreenshotItem } from '../../shared/types'
import { findVersionJson } from '../core/mcTypes'
import { gameRootById, instanceById, listInstanceViews } from '../core/instances'
import { mcPaths } from '../core/paths'

export function readImageDataUrl(path: string, maxBytes = 1_800_000): string | null {
  try {
    const ext = extname(path).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : null
    if (!mime) return null
    const stat = statSync(path)
    if (stat.size > maxBytes) return null
    return `data:${mime};base64,${readFileSync(path).toString('base64')}`
  } catch {
    return null
  }
}

function listDir(dir: string, depth = 0, maxEntries = 40): LinkedFile[] {
  if (!existsSync(dir)) return []
  const out: LinkedFile[] = []
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= maxEntries) break
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        let size = 0
        try {
          for (const child of readdirSync(path, { withFileTypes: true })) {
            if (child.isFile()) {
              try {
                size += statSync(join(path, child.name)).size
              } catch {
                /* ignore */
              }
            }
          }
        } catch {
          /* ignore */
        }
        out.push({
          name: entry.name,
          path,
          size,
          dir: true,
          children: depth === 0 ? listDir(path, 1, 12) : undefined,
        })
      } else {
        let size = 0
        try {
          size = statSync(path).size
        } catch {
          /* ignore */
        }
        out.push({ name: entry.name, path, size, dir: false })
      }
    }
  } catch {
    /* ignore */
  }
  return out.sort((a, b) => Number(b.dir) - Number(a.dir) || b.size - a.size)
}

function collectScreenshots(instance: InstanceView, versionDir: string): ScreenshotItem[] {
  const dirs = [join(instance.gameDir, 'screenshots'), join(versionDir, 'screenshots')]
  const seen = new Set<string>()
  const items: ScreenshotItem[] = []
  for (const dir of dirs) {
    if (!existsSync(dir)) continue
    let files: string[] = []
    try {
      files = readdirSync(dir).filter((name) => /\.(png|jpe?g)$/i.test(name))
    } catch {
      continue
    }
    const sorted = files
      .map((name) => ({ name, path: join(dir, name), mtime: statSync(join(dir, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 16)
    for (const file of sorted) {
      if (seen.has(file.name)) continue
      const dataUrl = readImageDataUrl(file.path)
      if (!dataUrl) continue
      seen.add(file.name)
      items.push({ name: file.name, dataUrl, modified: file.mtime })
    }
  }
  return items
}

export async function buildInstanceDetail(id: string, instanceViewOverride?: InstanceView): Promise<InstanceDetail> {
  const instance = instanceById(id)
  if (!instance) throw new Error('实例不存在')
  const root = gameRootById(instance.gameRootId)
  const views = instanceViewOverride ? [instanceViewOverride] : await listInstanceViews()
  const view = views.find((v) => v.id === id) ?? (await listInstanceViews()).find((v) => v.id === id)
  if (!view) throw new Error('实例视图不存在')
  const versionDir = root ? join(mcPaths(root.path).versions, instance.versionId) : ''
  const versionJsonPath = root ? findVersionJson(root.path, instance.versionId) : null
  const files = versionDir && existsSync(versionDir) ? listDir(versionDir) : []
  const gameFiles = existsSync(instance.gameDir) ? listDir(instance.gameDir) : []
  const screenshots = collectScreenshots(view, versionDir)
  const mcVersion = view.mcVersion || instance.versionId
  const changelog = null
  let versionSizeMb = 0
  try {
    const jar = files.find((f) => f.name.toLowerCase().endsWith('.jar'))
    versionSizeMb = Math.round((jar?.size ?? 0) / 1024 / 1024)
  } catch {
    /* ignore */
  }
  return {
    instance: view,
    gameDir: instance.gameDir,
    versionPath: versionDir,
    versionJsonPath,
    versionDir,
    files,
    gameFiles,
    screenshots,
    changelog,
    loaderVersion: view.loader?.version ?? '',
    javaLabel: view.javaLabel,
    versionSizeMb,
  }
}
