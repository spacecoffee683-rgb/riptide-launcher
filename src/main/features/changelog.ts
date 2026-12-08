// Mojang 官方更新日志（launchercontent 接口）
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Changelog, ChangelogBlock, ChangelogSection } from '../../shared/types'
import { readJsonFile, writeJsonFile } from '../core/net'
import { cacheDir } from '../core/paths'

interface PatchNoteEntry {
  title: string
  version: string
  type: string
  image?: { url?: string }
  contentPath: string
  id: string
  date: string
  shortText?: string
}

interface PatchNotesIndex {
  version: number
  entries: PatchNoteEntry[]
}

let indexCache: { at: number; data: PatchNotesIndex } | null = null
const changelogCache = new Map<string, Changelog | null>()

function cachePath(): string {
  return join(cacheDir(), 'javaPatchNotes.json')
}

async function loadIndex(): Promise<PatchNotesIndex | null> {
  if (indexCache && Date.now() - indexCache.at < 6 * 60 * 60 * 1000) return indexCache.data
  const disk = await readJsonFile<{ at: number; data: PatchNotesIndex }>(cachePath())
  if (disk?.data?.entries?.length && Date.now() - disk.at < 6 * 60 * 60 * 1000) {
    indexCache = { at: disk.at, data: disk.data }
    return disk.data
  }
  try {
    const res = await fetch('https://launchercontent.mojang.com/v2/javaPatchNotes.json', {
      headers: { 'User-Agent': 'Riptide/0.3', Accept: 'application/json' },
      signal: AbortSignal.timeout(30000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as PatchNotesIndex
    if (!data?.entries?.length) throw new Error('空数据')
    indexCache = { at: Date.now(), data }
    await writeJsonFile(cachePath(), { at: Date.now(), data })
    return data
  } catch {
    if (disk?.data?.entries?.length) {
      indexCache = { at: disk.at, data: disk.data }
      return disk.data
    }
    return null
  }
}

function decodeEntities(text: string): string {
  const map: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&ndash;': '–',
    '&mdash;': '—',
    '&hellip;': '…',
    '&rsquo;': '’',
    '&lsquo;': '‘',
    '&ldquo;': '“',
    '&rdquo;': '”',
  }
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&[a-z]+;/gi, (entity) => map[entity.toLowerCase()] ?? entity)
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\r/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  )
}

/** 将 Mojang 的变更日志 HTML 转成结构化章节 */
export function htmlToSections(html: string): ChangelogSection[] {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<img[^>]*>/gi, '')
  const sections: ChangelogSection[] = []
  let current: ChangelogSection = { heading: '更新内容', blocks: [] }
  const push = (): void => {
    if (current.blocks.length) sections.push(current)
  }

  const tokenRegex = /<(h[1-4])[^>]*>([\s\S]*?)<\/\1>|<ul[^>]*>([\s\S]*?)<\/ul>|<ol[^>]*>([\s\S]*?)<\/ol>|<p[^>]*>([\s\S]*?)<\/p>/gi
  let match: RegExpExecArray | null
  let matchCount = 0
  while ((match = tokenRegex.exec(cleaned))) {
    matchCount++
    if (match[1]) {
      const heading = stripTags(match[2]).replace(/\n+/g, ' ').trim()
      if (heading) {
        push()
        current = { heading, blocks: [] }
      }
    } else if (match[3] !== undefined || match[4] !== undefined) {
      // Mojang 的变更日志中 <li> 常常不闭合，按 <li> 切分而不是匹配 </li>
      const raw = match[3] ?? match[4] ?? ''
      const items = raw
        .split(/<li[^>]*>/i)
        .slice(1)
        .map((part) => stripTags(part.split(/<\/li>/i)[0]).replace(/\n+/g, ' ').trim())
        .filter(Boolean)
      if (items.length) {
        const block: ChangelogBlock = { type: 'list', items: items.slice(0, 80) }
        current.blocks.push(block)
      }
    } else if (match[5] !== undefined) {
      const text = stripTags(match[5]).trim()
      if (text) {
        current.blocks.push({ type: 'text', text })
      }
    }
    if (sections.length > 40) break
  }
  push()
  if (process.env.TIDE_DEBUG_CHANGELOG) console.log('[changelog] matches', matchCount, 'sections', sections.length, 'len', cleaned.length)
  return sections.slice(0, 40)
}

export async function getChangelog(version: string): Promise<Changelog | null> {
  const key = version.trim()
  if (changelogCache.has(key)) return changelogCache.get(key) ?? null
  const index = await loadIndex()
  if (!index) {
    changelogCache.set(key, null)
    return null
  }
  const entry = index.entries.find((e) => e.version === key)
  if (!entry) {
    changelogCache.set(key, null)
    return null
  }
  let sections: ChangelogSection[] = []
  try {
    const contentUrl = `https://launchercontent.mojang.com/v2/${entry.contentPath}`
    const res = await fetch(contentUrl, {
      headers: { 'User-Agent': 'Riptide/0.3', Accept: 'application/json' },
      signal: AbortSignal.timeout(30000),
    })
    if (process.env.TIDE_DEBUG_CHANGELOG) console.log('[changelog]', contentUrl, res.status)
    if (res.ok) {
      const body = (await res.json()) as { body?: string }
      if (process.env.TIDE_DEBUG_CHANGELOG) console.log('[changelog] body length', body?.body?.length ?? 0)
      if (body?.body) sections = htmlToSections(body.body)
      if (process.env.TIDE_DEBUG_CHANGELOG) console.log('[changelog] sections', sections.length)
    }
  } catch (err) {
    if (process.env.TIDE_DEBUG_CHANGELOG) console.log('[changelog] error', String((err as Error)?.message ?? err))
  }
  const summary = (entry.shortText ?? '').replace(/â/g, '"').trim()
  const changelog: Changelog = {
    version: entry.version,
    title: entry.title,
    date: entry.date,
    type: entry.type,
    summary,
    sections,
    imageUrl: entry.image?.url ? `https://launchercontent.mojang.com${entry.image.url}` : undefined,
  }
  changelogCache.set(key, changelog)
  return changelog
}

export function clearChangelogCache(): void {
  changelogCache.clear()
  if (existsSync(cachePath())) {
    try {
      require('node:fs').rmSync(cachePath())
    } catch {
      /* ignore */
    }
  }
}
