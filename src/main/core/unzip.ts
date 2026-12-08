// 轻量 ZIP 解压（仅依赖 node:zlib），用于原生库与安装器处理
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  dataOffset: number
}

function readEntries(buf: Buffer): ZipEntry[] {
  // 查找 EOCD
  let eocd = -1
  const min = Math.max(0, buf.length - 66000)
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件')
  const total = buf.readUInt16LE(eocd + 10)
  let offset = buf.readUInt32LE(eocd + 16)
  const entries: ZipEntry[] = []
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break
    const method = buf.readUInt16LE(offset + 10)
    const compressedSize = buf.readUInt32LE(offset + 20)
    const uncompressedSize = buf.readUInt32LE(offset + 24)
    const nameLen = buf.readUInt16LE(offset + 28)
    const extraLen = buf.readUInt16LE(offset + 30)
    const commentLen = buf.readUInt16LE(offset + 32)
    const localOffset = buf.readUInt32LE(offset + 42)
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8')
    // 本地头长度
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataOffset = localOffset + 30 + localNameLen + localExtraLen
    entries.push({ name, method, compressedSize, uncompressedSize, dataOffset })
    offset += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

export interface OpenZip {
  list(): string[]
  text(name: string): string | null
  buffer(name: string): Buffer | null
}

/** 一次性读入 ZIP，供同一 jar 内多处读取（元数据 + 图标）复用 */
export function openZip(zipPath: string): OpenZip {
  const buf = readFileSync(zipPath)
  const entries = readEntries(buf)
  const index = new Map(entries.map((entry) => [entry.name, entry]))
  const read = (name: string): Buffer | null => {
    const entry = index.get(name)
    if (!entry) return null
    const data = buf.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize)
    return entry.method === 0 ? Buffer.from(data) : inflateRawSync(data)
  }
  return {
    list: () => entries.map((entry) => entry.name),
    text: (name) => {
      const data = read(name)
      return data ? data.toString('utf8') : null
    },
    buffer: read,
  }
}

export function listZip(zipPath: string): string[] {
  return openZip(zipPath).list()
}

export function readZipText(zipPath: string, entryName: string): string | null {
  return openZip(zipPath).text(entryName)
}

export function unzipTo(zipPath: string, destDir: string, opts: { exclude?: string[]; include?: (name: string) => boolean } = {}): number {
  const buf = readFileSync(zipPath)
  const entries = readEntries(buf)
  const excludes = (opts.exclude ?? []).map((e) => e.replace(/\//g, sep))
  let count = 0
  for (const entry of entries) {
    if (entry.name.endsWith('/')) continue
    const rel = normalize(entry.name).replace(/^([.][.][\\/])+/, '')
    if (rel.startsWith('META-INF/') || rel.startsWith('META-INF\\')) continue
    if (excludes.some((ex) => rel.toLowerCase().startsWith(ex.toLowerCase()))) continue
    if (opts.include && !opts.include(rel)) continue
    const dest = join(destDir, rel)
    mkdirSync(dirname(dest), { recursive: true })
    const data = buf.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize)
    const raw = entry.method === 0 ? data : inflateRawSync(data)
    writeFileSync(dest, raw)
    count++
  }
  return count
}
