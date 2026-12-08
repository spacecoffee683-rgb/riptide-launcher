import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import type { Account, Instance, JavaInfo, LaunchResult, LoaderType } from '../../shared/types'
import { currentOs, defaultFeatures, expandArgs, substitute, type FeatureContext } from './mcTypes'
import { ensureDir, logsDir, mcPaths } from './paths'
import { installVersionFiles, resolveLibraries } from './installer'
import { downloadAll } from './net'
import type { TaskHandle } from './tasks'
import { resolveVersion, type ResolvedVersion } from './versions'

export interface BuiltLaunch {
  argv: string[]
  jvmArgs: string[]
  gameArgs: string[]
  classpath: string[]
  mainClass: string
  javaPath: string
  nativesDir: string
  cwd: string
  logPath: string
  display: string
  versionId: string
}

export interface BuildOptions {
  root: string
  versionId: string
  gameDir: string
  java: JavaInfo
  account: Account | null
  memoryMb: number
  jvmArgsExtra?: string
  gameArgsExtra?: string
  width?: number | null
  height?: number | null
  authlibJar?: string | null
  authlibUrl?: string | null
  gcPreset?: 'auto' | 'g1' | 'zgc' | 'none'
  launcherVersion?: string
}

const AIKAR_FLAGS = [
  '-XX:+UseG1GC',
  '-XX:+ParallelRefProcEnabled',
  '-XX:MaxGCPauseMillis=200',
  '-XX:+UnlockExperimentalVMOptions',
  '-XX:+DisableExplicitGC',
  '-XX:+AlwaysPreTouch',
  '-XX:G1NewSizePercent=30',
  '-XX:G1MaxNewSizePercent=40',
  '-XX:G1HeapRegionSize=8M',
  '-XX:G1ReservePercent=20',
  '-XX:G1HeapWastePercent=5',
  '-XX:G1MixedGCCountTarget=4',
  '-XX:InitiatingHeapOccupancyPercent=15',
  '-XX:G1MixedGCLiveThresholdPercent=90',
  '-XX:G1RSetUpdatingPauseTimePercent=5',
  '-XX:SurvivorRatio=32',
  '-XX:+PerfDisableSharedMem',
  '-XX:MaxTenuringThreshold=1',
  '-Dusing.aikars.flags=https://mcflags.emc.gs',
  '-Daikars.new.flags=true',
]

/** 拆分用户输入的 JVM 参数（支持引号） */
export function splitArgs(input: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch as '"' | "'"
    } else if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur)
        cur = ''
      }
    } else {
      cur += ch
    }
  }
  if (cur) out.push(cur)
  return out
}

export function emptyAccount(name = 'Player'): Account {
  return { id: 'offline', name, type: 'offline', uuid: '00000000000000000000000000000000', createdAt: 0 }
}

export function buildLaunchOptions(resolved: ResolvedVersion, opts: BuildOptions): BuiltLaunch {
  const paths = mcPaths(opts.root)
  const account = opts.account ?? emptyAccount()
  const uuid = account.uuid.replace(/-/g, '')
  const versionId = opts.versionId
  const nativesDir = ensureDir(join(paths.versions, versionId, `${versionId}-natives`))
  const gameDir = ensureDir(opts.gameDir)

  const libs = resolveLibraries(resolved.libraries)
  const classpath = libs.classpath.map((lib) => join(paths.libraries, lib.path))
  // Forge / NeoForge（1.17+）通过 libraries 中的 client-srg / client-extra 提供游戏代码，
  // 不能再把原版 client jar 放进 classpath，否则 BootstrapLauncher 会创建重复模块。
  const needsClientJar = !(resolved.loader === 'forge' || resolved.loader === 'neoforge') || Boolean(resolved.raw.jar)
  if (needsClientJar && resolved.jarPath) classpath.push(resolved.jarPath)

  const features: FeatureContext = {
    ...defaultFeatures(),
    has_custom_resolution: Boolean(opts.width && opts.height),
  }

  const vars: Record<string, string> = {
    auth_player_name: account.name,
    version_name: versionId,
    game_directory: gameDir,
    assets_root: paths.assets,
    assets_index_name: resolved.assetIndex?.id ?? resolved.assets ?? 'legacy',
    auth_uuid: uuid,
    auth_access_token: account.accessToken ?? '0'.repeat(32),
    auth_session: account.accessToken ? `token:${account.accessToken}` : '-',
    clientid: '',
    auth_xuid: '',
    user_type: account.type === 'microsoft' ? 'msa' : account.type === 'authlib' ? 'mojang' : 'legacy',
    user_properties: '{}',
    version_type: resolved.type ?? 'release',
    natives_directory: nativesDir,
    launcher_name: 'Riptide',
    launcher_version: opts.launcherVersion ?? '0.1.0',
    classpath: classpath.join(delimiter),
    classpath_separator: delimiter,
    library_directory: paths.libraries,
    resolution_width: String(opts.width ?? 854),
    resolution_height: String(opts.height ?? 480),
    game_assets: paths.assets,
    path: resolved.logging?.client?.file?.id ? join(paths.assets, 'log_configs', resolved.logging.client.file.id) : '',
  }

  const memory = Math.max(512, Math.round(opts.memoryMb))
  const jvm: string[] = [`-Xmx${memory}M`, `-Xms${Math.min(1024, Math.floor(memory / 2))}M`]

  if (opts.gcPreset !== 'none') {
    if (opts.gcPreset === 'zgc' && opts.java.major >= 21) {
      jvm.push('-XX:+UseZGC', ...(opts.java.major >= 23 ? ['-XX:+ZGenerational'] : []))
    } else if (opts.gcPreset === 'g1') {
      jvm.push('-XX:+UseG1GC', '-XX:MaxGCPauseMillis=100', '-XX:+ParallelRefProcEnabled')
    } else if (opts.gcPreset === 'auto' || opts.gcPreset === undefined) {
      jvm.push(...AIKAR_FLAGS)
    }
  }

  jvm.push('-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8', '-Dminecraft.launcher.brand=Riptide')
  if (opts.java.major < 19) jvm.push('-Djava.locale.providers=COMPAT,CLDR')
  if (opts.authlibJar && opts.authlibUrl) {
    jvm.push(`-javaagent:${opts.authlibJar}=${opts.authlibUrl}`, '-Dauthlibinjector.side=client')
  }

  const versionJvm = expandArgs(resolved.arguments?.jvm, features, vars)
  if (versionJvm.length) {
    jvm.push(...versionJvm)
    // Forge / NeoForge 的版本 JSON 不提供 -cp（由 BootstrapLauncher 读取 java.class.path），
    // 因此需要主动补上完整 classpath。
    const hasClasspathArg = versionJvm.some((arg) => arg === '-cp' || arg === '--class-path' || arg === '-classpath')
    if (!hasClasspathArg) jvm.push('-cp', classpath.join(delimiter))
  } else {
    jvm.push(`-Djava.library.path=${nativesDir}`, '-cp', classpath.join(delimiter))
  }

  if (opts.jvmArgsExtra) jvm.push(...splitArgs(opts.jvmArgsExtra))

  let game: string[]
  if (resolved.arguments?.game?.length) {
    game = expandArgs(resolved.arguments.game, features, vars)
  } else if (resolved.minecraftArguments) {
    game = splitArgs(resolved.minecraftArguments).map((arg) => substitute(arg, vars))
  } else {
    game = [
      '--username',
      account.name,
      '--version',
      versionId,
      '--gameDir',
      gameDir,
      '--assetsDir',
      paths.assets,
      '--assetIndex',
      vars.assets_index_name,
      '--uuid',
      uuid,
      '--accessToken',
      vars.auth_access_token,
      '--userType',
      vars.user_type,
      '--versionType',
      vars.version_type,
    ]
  }

  if (opts.width && opts.height) {
    const hasWidth = game.includes('--width')
    if (!hasWidth) game.push('--width', String(opts.width), '--height', String(opts.height))
  }
  if (opts.gameArgsExtra) game.push(...splitArgs(opts.gameArgsExtra))

  const argv = [...jvm, resolved.mainClass ?? 'net.minecraft.client.main.Main', ...game]
  const display = [opts.java.path, ...argv]
    .map((a) => (/\s/.test(a) ? `"${a}"` : a))
    .join(' ')
    .replace(/(--accessToken\s+)\S+/g, '$1***')

  return {
    argv,
    jvmArgs: jvm,
    gameArgs: game,
    classpath,
    mainClass: resolved.mainClass ?? 'net.minecraft.client.main.Main',
    javaPath: opts.java.path,
    nativesDir,
    cwd: gameDir,
    logPath: join(logsDir(), `game-${Date.now()}.log`),
    display,
    versionId,
  }
}

export interface PreparedLaunch {
  built: BuiltLaunch
  resolved: ResolvedVersion
  instance: Instance
}

/** 完整准备一次启动（校验/补齐文件 → 生成参数） */
export async function prepareLaunch(
  instance: Instance,
  opts: {
    root: string
    java: JavaInfo
    account: Account | null
    memoryMb: number
    jvmArgsExtra?: string
    gameArgsExtra?: string
    width?: number | null
    height?: number | null
    authlibJar?: string | null
    authlibUrl?: string | null
    gcPreset?: 'auto' | 'g1' | 'zgc' | 'none'
    task: TaskHandle
  },
): Promise<PreparedLaunch> {
  let resolved = await resolveVersion(opts.root, instance.versionId)
  opts.task.update({ stage: '校验游戏文件' })

  // 客户端 JAR 缺失时补下到它所属的版本目录（通常是父版本）
  if (!resolved.jarPath && resolved.raw.downloads?.client?.url) {
    const base = resolved.chain[resolved.chain.length - 1]
    const dest = join(base.dir, `${base.id}.jar`)
    opts.task.log(`下载缺失的客户端 JAR 到 ${base.id}`)
    const { failed } = await downloadAll(
      [{ url: resolved.raw.downloads.client.url, dest, sha1: resolved.raw.downloads.client.sha1, size: resolved.raw.downloads.client.size, label: '客户端 JAR' }],
      { task: opts.task },
    )
    if (!failed.length) resolved = await resolveVersion(opts.root, instance.versionId)
  }

  const skipClientJar = Boolean(resolved.jarPath && resolved.chain.length > 1)
  await installVersionFiles(opts.root, instance.versionId, resolved.raw, opts.task, { writeJson: null, installAssets: true, skipClientJar })
  const built = buildLaunchOptions(resolved, {
    root: opts.root,
    versionId: instance.versionId,
    gameDir: instance.gameDir,
    java: opts.java,
    account: opts.account,
    memoryMb: opts.memoryMb,
    jvmArgsExtra: opts.jvmArgsExtra,
    gameArgsExtra: opts.gameArgsExtra,
    width: opts.width,
    height: opts.height,
    authlibJar: opts.authlibJar,
    authlibUrl: opts.authlibUrl,
    gcPreset: opts.gcPreset,
  })
  return { built, resolved, instance }
}

export interface RunningGame {
  instanceId: string
  child: ChildProcess
  startedAt: number
  logPath: string
  stream: ReturnType<typeof createWriteStream>
  pid: number
  lastLines: string[]
}

export function spawnGame(prepared: PreparedLaunch, onLog: (line: string) => void): RunningGame {
  const { built, instance } = prepared
  const stream = createWriteStream(built.logPath, { flags: 'w' })
  const env = { ...process.env }
  delete env.JAVA_TOOL_OPTIONS
  delete env._JAVA_OPTIONS
  const child = spawn(built.javaPath, built.argv, {
    cwd: built.cwd,
    windowsHide: true,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const lastLines: string[] = []
  const handle = (buf: Buffer): void => {
    const text = buf.toString('utf8')
    stream.write(text)
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      lastLines.push(line)
      if (lastLines.length > 400) lastLines.shift()
      onLog(line)
    }
  }
  child.stdout?.on('data', handle)
  child.stderr?.on('data', handle)
  return {
    instanceId: instance.id,
    child,
    startedAt: Date.now(),
    logPath: built.logPath,
    stream,
    pid: child.pid ?? -1,
    lastLines,
  }
}

export interface GameEvents {
  onLog: (instanceId: string, line: string) => void
  onExit: (instanceId: string, code: number | null, running: RunningGame) => void
}

const running = new Map<string, RunningGame>()

export function getRunning(instanceId: string): RunningGame | undefined {
  return running.get(instanceId)
}

export function listRunning(): { instanceId: string; pid: number; startedAt: number }[] {
  return [...running.values()].map((g) => ({ instanceId: g.instanceId, pid: g.pid, startedAt: g.startedAt }))
}

export function launchPrepared(prepared: PreparedLaunch, events: GameEvents): RunningGame {
  const game = spawnGame(prepared, (line) => events.onLog(prepared.instance.id, line))
  running.set(prepared.instance.id, game)
  let exited = false
  game.child.on('error', (err) => {
    if (exited) return
    exited = true
    events.onLog(prepared.instance.id, `[启动器] 进程启动失败：${err.message}`)
    running.delete(prepared.instance.id)
    events.onExit(prepared.instance.id, -1, game)
  })
  game.child.on('exit', (code) => {
    if (exited) return
    exited = true
    game.stream.end()
    running.delete(prepared.instance.id)
    events.onExit(prepared.instance.id, code, game)
  })
  return game
}

export function killGame(instanceId: string): boolean {
  const game = running.get(instanceId)
  if (!game) return false
  try {
    if (process.platform === 'win32' && game.pid > 0) {
      spawn('taskkill', ['/pid', String(game.pid), '/t', '/f'], { windowsHide: true })
    } else {
      game.child.kill('SIGTERM')
    }
    return true
  } catch {
    return false
  }
}

export function isVersionJarPresent(root: string, versionId: string, resolved: ResolvedVersion): boolean {
  if (resolved.jarPath) return existsSync(resolved.jarPath)
  return false
}

export function loaderLabel(loader: LoaderType): string {
  return { vanilla: '原版', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' }[loader]
}

export function platformClasspathSeparator(): string {
  return currentOs() === 'windows' ? ';' : ':'
}

export type { LaunchResult }
