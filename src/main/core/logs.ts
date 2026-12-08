import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { CrashAnalysis } from '../../shared/types'

function readTail(path: string, maxBytes = 300_000): string {
  try {
    const size = statSync(path).size
    const fd = require('node:fs').openSync(path, 'r')
    const readBytes = Math.min(size, maxBytes)
    const buffer = Buffer.alloc(readBytes)
    require('node:fs').readSync(fd, buffer, 0, readBytes, Math.max(0, size - readBytes))
    require('node:fs').closeSync(fd)
    return buffer.toString('utf8')
  } catch {
    return ''
  }
}

export function latestCrashReport(gameDir: string): string | null {
  const dir = join(gameDir, 'crash-reports')
  if (!existsSync(dir)) return null
  try {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.txt'))
      .map((f) => ({ f, m: statSync(join(dir, f)).mtimeMs }))
      .sort((a, b) => b.m - a.m)
    return files.length ? join(dir, files[0].f) : null
  } catch {
    return null
  }
}

export function latestGameLog(gameDir: string): string | null {
  const log = join(gameDir, 'logs', 'latest.log')
  return existsSync(log) ? log : null
}

interface Cause {
  title: string
  detail: string
  suggestion: string
  match: RegExp[]
}

const CAUSES: Cause[] = [
  {
    title: '内存不足',
    detail: '游戏在分配内存时失败（OutOfMemoryError），通常是因为分配的内存太小或模组过多。',
    suggestion: '在实例设置中把内存提高到 4096 MB 以上（大型整合包建议 6144–8192 MB），并关闭后台占用内存的程序。',
    match: [/java\.lang\.OutOfMemoryError/i, /Java heap space/i, /GC overhead limit exceeded/i, /out of memory/i],
  },
  {
    title: 'Java 版本不匹配',
    detail: '游戏或模组使用的 Java 版本与当前 Java 不符（类文件版本错误 / UnsupportedClassVersionError）。',
    suggestion: '在「设置 → 游戏」或实例设置中选择与版本匹配的 Java：1.16 及以下用 Java 8，1.17–1.20.4 用 Java 17，1.20.5 及以上用 Java 21。',
    match: [/UnsupportedClassVersionError/i, /class file version \d+/i, /compiled by a more recent version/i, /requires Java (\d+)/i, /has been compiled by a more recent version/i],
  },
  {
    title: '模组依赖缺失或冲突',
    detail: '检测到模组之间缺少依赖或版本不兼容，加载器在启动阶段终止了游戏。',
    suggestion: '查看日志中的 "Missing or unsupported mandatory dependencies" 段落，补装对应模组的前置，或暂时移除最近添加的模组。',
    match: [
      /Missing or unsupported mandatory dependencies/i,
      /requires .* of mod/i,
      /Incompatible mod set/i,
      /Mod resolution failed/i,
      /Mod ID: '.*', Requested by/i,
      /net\.fabricmc\.loader\.discovery\.ModResolutionException/i,
    ],
  },
  {
    title: '模组重复安装',
    detail: '同一个模组存在多个版本文件，加载器无法决定使用哪一个。',
    suggestion: '打开实例的「模组」页面，删除重复或旧版本的模组文件（通常文件名中版本号不同）。',
    match: [/Duplicate mods found/i, /duplicate mod/i, /Found duplicate mod/i, /two or more mods with the same id/i],
  },
  {
    title: 'Mixin 注入失败',
    detail: '某个模组在向游戏代码注入时失败，常见于模组版本与游戏/加载器版本不匹配。',
    suggestion: '升级或移除最近安装的模组，确认模组支持当前的 Minecraft 与加载器版本。',
    match: [/Mixin apply failed/i, /MixinTransformerError/i, /org\.spongepowered\.asm\.mixin/i, /Critical injection failure/i, /InvalidMixinException/i],
  },
  {
    title: '显卡 / OpenGL 问题',
    detail: '游戏无法创建图形窗口或初始化 OpenGL 上下文，可能是显卡驱动过旧或远程桌面环境限制。',
    suggestion: '更新显卡驱动；确认不是通过远程桌面（RDP）运行；双显卡笔记本请强制使用独立显卡运行 javaw.exe。',
    match: [/Pixel format not accelerated/i, /GLFW error/i, /Failed to create window/i, /OpenGL.*(not supported|error)/i, /WGL: Failed to find a suitable pixel format/i],
  },
  {
    title: '游戏崩溃（信号异常）',
    detail: 'Java 进程被系统强制终止，通常是显卡驱动、内存或杀毒软件拦截导致。',
    suggestion: '尝试降低内存分配、更新显卡驱动、把游戏目录加入杀毒软件白名单。',
    match: [/EXCEPTION_ACCESS_VIOLATION/i, /A fatal error has been detected by the Java Runtime Environment/i, /SIGSEGV/i, /ntdll\.dll/i],
  },
  {
    title: '模组文件损坏或缺失',
    detail: '加载器读取模组或游戏文件时失败，可能是下载不完整或文件被占用。',
    suggestion: '在启动器中重新下载游戏文件，或删除最近安装的模组后重试。',
    match: [/zip file closed/i, /Invalid or corrupt jarfile/i, /java\.util\.zip\.ZipException/i, /FileNotFoundException.*\.jar/i, /The game crashed whilst/i],
  },
  {
    title: '登录会话失效',
    detail: '游戏服务器拒绝了登录会话，可能是账号令牌过期或使用了外置登录但未正确加载 authlib-injector。',
    suggestion: '重新登录账号；外置登录请确认认证服务器地址正确且角色已创建。',
    match: [/Invalid session/i, /Failed to verify username/i, /AuthenticationException/i, /authlib-injector/i],
  },
]

function extractCrashSections(text: string): { description?: string; causedBy?: string[]; stackTop?: string[] } {
  const description = text.match(/Description:\s*(.+)/)?.[1]?.trim()
  const causedBy = [...text.matchAll(/Caused by:\s*(.+)/g)].map((m) => m[1].trim()).slice(0, 4)
  const stackTop = text
    .split(/\r?\n/)
    .filter((line) => /^\s+at [\w$.]+\(/.test(line))
    .slice(0, 6)
    .map((l) => l.trim())
  return { description, causedBy, stackTop }
}

export function analyzeCrash(gameDir: string, exitCode: number | null): CrashAnalysis {
  const crashPath = latestCrashReport(gameDir)
  const logPath = latestGameLog(gameDir)
  const source = crashPath && existsSync(crashPath) ? readTail(crashPath, 400_000) : logPath ? readTail(logPath, 300_000) : ''
  const found = Boolean(source)
  const causes: CrashAnalysis['causes'] = []
  if (source) {
    for (const cause of CAUSES) {
      if (cause.match.some((re) => re.test(source))) {
        causes.push({ title: cause.title, detail: cause.detail, suggestion: cause.suggestion })
      }
    }
  }
  const sections = source ? extractCrashSections(source) : {}
  const tail = source.split(/\r?\n/).filter(Boolean).slice(-60).join('\n')

  let title = '游戏异常退出'
  let summary = `游戏进程返回退出码 ${exitCode ?? '未知'}。`
  if (causes.length) {
    title = causes[0].title
    summary = causes[0].detail
  } else if (sections.description) {
    title = '游戏崩溃'
    summary = `崩溃报告描述：${sections.description}`
  } else if (exitCode === 0) {
    title = '游戏正常退出'
    summary = '游戏进程已正常结束。'
  }

  return {
    found,
    kind: crashPath ? 'crash-report' : logPath ? 'log' : 'exit',
    title,
    summary,
    causes,
    logTail: tail,
    filePath: crashPath ?? logPath ?? undefined,
  }
}

/** 粗略解析日志中的关键信息（用于主页展示） */
export function summarizeLog(text: string): { mods: number; warnings: number; errors: number } {
  const lines = text.split(/\r?\n/)
  let errors = 0
  let warnings = 0
  for (const line of lines) {
    if (/\/ERROR\]/.test(line)) errors++
    else if (/\/WARN\]/.test(line)) warnings++
  }
  const mods = (text.match(/Loading \d+ mods?:/i)?.[0] ?? '').match(/\d+/)?.[0]
  return { mods: Number(mods ?? 0), warnings, errors }
}

export function readLogFile(path: string, maxBytes = 400_000): string {
  if (!existsSync(path)) return ''
  return readTail(path, maxBytes)
}

export function findInstanceLogs(gameDir: string): { name: string; path: string; size: number; modified: number }[] {
  const dir = join(gameDir, 'logs')
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.log') || f.endsWith('.gz'))
      .map((f) => {
        const p = join(dir, f)
        const st = statSync(p)
        return { name: f, path: p, size: st.size, modified: st.mtimeMs }
      })
      .sort((a, b) => b.modified - a.modified)
      .slice(0, 20)
  } catch {
    return []
  }
}

export function readFileSafe(path: string, maxBytes = 400_000): string {
  if (!existsSync(path)) return ''
  return readTail(path, maxBytes)
}

export { readFileSync }
