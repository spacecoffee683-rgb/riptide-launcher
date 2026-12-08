import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { basename, extname, join, resolve as resolvePath } from 'node:path'
import { cpus, freemem, homedir, totalmem } from 'node:os'
import { randomUUID } from 'node:crypto'
import type { ApiHandlers, BaseApiHandlers } from '../shared/api'
import type {
  Account,
  AppEvent,
  Bootstrap,
  GameRoot,
  JavaInfo,
  LoaderType,
  LocalVersion,
  Settings,
  SystemInfo,
  TaskProgress,
} from '../shared/types'
import { store } from './core/store'
import { dataDir, ensureDir, mcPaths } from './core/paths'
import { tasks } from './core/tasks'
import { detectJava, downloadJre, pickJava, probeJava, requiredJavaMajor } from './core/java'
import { installVanillaVersion } from './core/installer'
import { installLoader, listLoaderBuilds, listLoaderMcVersions } from './core/loader'
import { invalidateVersionScan, resolveVersion, scanLocalVersions } from './core/versions'
import {
  createInstance,
  deleteInstance,
  gameRootById,
  instanceById,
  listInstanceViews,
  loadInstances,
  syncInstancesForRoot,
  touchInstance,
  updateInstance,
} from './core/instances'
import { analyzeCrash, findInstanceLogs, readFileSafe } from './core/logs'
import { killGame, launchPrepared, listRunning, prepareLaunch, loaderLabel } from './core/launcher'
import {
  authlibLogin,
  createOfflineAccount,
  ensureAuthlibInjector,
  loginMicrosoftWeb,
  msPollDeviceCode,
  msStartDeviceCode,
  refreshAuthlib,
  refreshMicrosoft,
} from './core/auth'
import { deleteMod, installModrinthProject, listMods, searchProjectsFallback, toggleMod } from './core/mods'
import { featureHandlers } from './features/handlers'
import { BUILT_IN_MS_CLIENT_ID, HAS_BUILT_IN_MS_CLIENT_ID } from './core/buildInfo'

let mainWindow: BrowserWindow | null = null
const lastExitCode = new Map<string, number | null>()
const javaCache: { at: number; list: JavaInfo[] } = { at: 0, list: [] }
const skinCache = new Map<string, string>()

export function setMainWindow(win: BrowserWindow | null): void {
  mainWindow = win
}

function emit(event: AppEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tide:event', event)
  }
}

function emitToast(kind: 'info' | 'success' | 'error' | 'warn', message: string): void {
  emit({ type: 'toast', payload: { kind, message } })
}

tasks.on('task', (progress: TaskProgress) => emit({ type: 'task', payload: progress }))
tasks.on('task-log', (payload: { taskId: string; line: string }) => emit({ type: 'task-log', payload }))

function openDialog(options: Electron.OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> {
  return mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options)
}

function rootFor(gameRootId?: string): GameRoot {
  const s = store.get()
  const root = gameRootId
    ? s.gameRoots.find((g) => g.id === gameRootId)
    : s.gameRoots.find((g) => g.id === s.activeGameRootId) ?? s.gameRoots[0]
  if (!root) throw new Error('尚未设置游戏目录，请先在设置中导入 .minecraft 文件夹')
  return root
}

function toLocalVersion(root: GameRoot, version: Awaited<ReturnType<typeof scanLocalVersions>>[number], instanceKeys: Set<string>): LocalVersion {
  return {
    id: version.id,
    gameRootId: root.id,
    path: version.dir,
    jsonPath: version.jsonPath,
    jarPath: version.jarPath,
    type: version.type,
    loader: version.loader,
    loaderVersion: version.loaderVersion,
    mcVersion: version.mcVersion,
    sizeMb: version.sizeMb,
    lastModified: version.lastModified,
    hasInstance: instanceKeys.has(`${root.id}:${version.id}`),
  }
}

function autoMemoryMb(): number {
  const total = Math.round(totalmem() / 1024 / 1024)
  return Math.max(2048, Math.min(12288, Math.floor(total / 4 / 512) * 512))
}

function systemInfo(): SystemInfo {
  let totalDiskGb = 0
  let freeDiskGb = 0
  try {
    const statfs = require('node:fs').statfsSync(dataDir()) as { bsize: number; blocks: number; bavail: number }
    totalDiskGb = Math.round((statfs.blocks * statfs.bsize) / 1024 / 1024 / 1024)
    freeDiskGb = Math.round((statfs.bavail * statfs.bsize) / 1024 / 1024 / 1024)
  } catch {
    /* ignore */
  }
  const cpuList = cpus()
  return {
    os: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux',
    arch: process.arch,
    platform: `${process.platform} ${process.getSystemVersion?.() ?? ''}`.trim(),
    cpus: cpuList.length,
    cpuModel: cpuList[0]?.model?.trim() ?? 'Unknown CPU',
    totalMemoryMb: Math.round(totalmem() / 1024 / 1024),
    freeMemoryMb: Math.round(freemem() / 1024 / 1024),
    totalDiskGb,
    freeDiskGb,
    appVersion: app.getVersion(),
    dataDir: dataDir(),
  }
}

async function javaList(force = false): Promise<JavaInfo[]> {
  if (!force && javaCache.list.length && Date.now() - javaCache.at < 60_000) return javaCache.list
  const list = await detectJava()
  javaCache.at = Date.now()
  javaCache.list = list
  return list
}

function readImageAsDataUrl(path: string): string | null {
  try {
    const ext = path.toLowerCase().split('.').pop() ?? ''
    const mime = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : null
    if (!mime) return null
    const data = readFileSync(path)
    if (data.length > 2.5 * 1024 * 1024) return null
    return `data:${mime};base64,${data.toString('base64')}`
  } catch {
    return null
  }
}

function suggestRootName(target: string): string {
  const base = basename(target)
  const parent = basename(resolvePath(target, '..'))
  if (base.toLowerCase() === '.minecraft') {
    if (parent.toLowerCase() === 'roaming') return '官方 .minecraft'
    return parent ? `${parent} · .minecraft` : '游戏目录'
  }
  return base || '游戏目录'
}

async function ensureInitialGameRoots(): Promise<void> {
  const s = store.get()
  if (s.gameRoots.length) return
  const candidates: string[] = []
  const appData = process.env.APPDATA
  if (appData) candidates.push(join(appData, '.minecraft'))
  candidates.push(join(homedir(), '.minecraft'))
  const drives: string[] = []
  for (let c = 67; c <= 90; c++) {
    const drive = `${String.fromCharCode(c)}:\\`
    if (existsSync(drive)) drives.push(drive)
  }
  const knownSubdirs = ['.minecraft', join('mc', '.minecraft'), join('Minecraft', '.minecraft'), join('Games', '.minecraft'), join('HMCL', '.minecraft'), join('PCL', '.minecraft')]
  for (const drive of drives) {
    for (const sub of knownSubdirs) candidates.push(join(drive, sub))
    try {
      for (const entry of readdirSync(drive, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const nested = join(drive, entry.name, '.minecraft')
        if (existsSync(nested)) candidates.push(nested)
      }
    } catch {
      /* 无权限则忽略 */
    }
  }
  const valid: { path: string; count: number }[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    const versionsDir = join(candidate, 'versions')
    if (!existsSync(versionsDir)) continue
    let count = 0
    try {
      count = readdirSync(versionsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).length
    } catch {
      count = 0
    }
    const key = resolvePath(candidate).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    valid.push({ path: resolvePath(candidate), count })
  }
  valid.sort((a, b) => b.count - a.count)
  for (const item of valid.slice(0, 4)) {
    store.addGameRoot({
      id: randomUUID(),
      name: suggestRootName(item.path),
      path: item.path,
      createdAt: Date.now(),
    })
  }
  if (!store.get().gameRoots.length) {
    const fallback = join(dataDir(), 'minecraft')
    mkdirSync(join(fallback, 'versions'), { recursive: true })
    store.addGameRoot({ id: randomUUID(), name: '游戏目录 1', path: fallback, createdAt: Date.now(), builtin: true })
  }
  const active = store.get().gameRoots[0]
  if (active) {
    store.update({ activeGameRootId: active.id, firstRunDone: true })
    for (const root of store.get().gameRoots) {
      if (root.builtin) continue
      try {
        await syncInstancesForRoot(root)
      } catch (err) {
        console.error('[init] 导入实例失败', err)
      }
    }
  }
}

export function createHandlers(): ApiHandlers {
  const base: BaseApiHandlers = {
    async bootstrap() {
      const settings = store.get()
      const instances = await listInstanceViews()
      return {
        settings,
        system: systemInfo(),
        instances,
        javaList: javaCache.list,
        build: {
          msClientIdBuiltIn: HAS_BUILT_IN_MS_CLIENT_ID,
          msClientIdTail: HAS_BUILT_IN_MS_CLIENT_ID ? BUILT_IN_MS_CLIENT_ID.slice(-4) : '',
        },
      } as Bootstrap
    },

    async 'settings.update'(patch) {
      const next = store.update(patch)
      emit({ type: 'settings', payload: next })
      return next
    },

    async 'settings.reset'() {
      const { defaultSettings } = require('./core/store') as typeof import('./core/store')
      const current = store.get()
      return store.update({
        ...defaultSettings(),
        gameRoots: current.gameRoots,
        activeGameRootId: current.activeGameRootId,
        accounts: current.accounts,
        selectedAccountId: current.selectedAccountId,
        firstRunDone: true,
      })
    },

    async 'gameRoot.pick'() {
      const result = await openDialog({
        title: '选择 Minecraft 游戏目录（包含 versions 文件夹的 .minecraft 文件夹）',
        properties: ['openDirectory'],
      })
      return result.canceled ? null : result.filePaths[0] ?? null
    },

    async 'gameRoot.add'(path) {
      const target = resolvePath(path)
      if (!existsSync(target)) throw new Error('目录不存在')
      if (!existsSync(join(target, 'versions'))) mkdirSync(join(target, 'versions'), { recursive: true })
      const existing = store.get().gameRoots.find((g) => g.path.toLowerCase() === target.toLowerCase())
      const root = existing ?? store.addGameRoot({ id: randomUUID(), name: suggestRootName(target), path: target, createdAt: Date.now() })
      const addedInstances = await syncInstancesForRoot(root)
      const versions = await scanLocalVersions(root.path, true)
      emit({ type: 'instances' })
      return { root, addedInstances, versions: versions.length }
    },

    async 'gameRoot.remove'(id) {
      store.removeGameRoot(id)
      emit({ type: 'instances' })
    },

    async 'gameRoot.select'(id) {
      store.update({ activeGameRootId: id })
    },

    async 'gameRoot.open'(id) {
      const root = rootFor(id)
      await shell.openPath(root.path)
    },

    async 'instances.list'() {
      return listInstanceViews()
    },

    async 'instances.create'(input) {
      const instance = createInstance(input)
      try {
        const root = rootFor(instance.gameRootId)
        const resolved = await resolveVersion(root.path, instance.versionId)
        updateInstance(instance.id, {
          loader: { type: resolved.loader, version: resolved.loaderVersion ?? '' },
          mcVersion: resolved.mcVersion,
        })
      } catch {
        /* 版本信息解析失败时保留原始记录 */
      }
      emit({ type: 'instances' })
      const list = await listInstanceViews()
      return list.find((v) => v.id === instance.id)!
    },

    async 'instances.update'(id, patch) {
      updateInstance(id, patch)
      emit({ type: 'instances' })
      const list = await listInstanceViews()
      return list.find((v) => v.id === id)!
    },

    async 'instances.delete'(id, deleteFiles) {
      deleteInstance(id, deleteFiles)
      emit({ type: 'instances' })
    },

    async 'instances.sync'() {
      let total = 0
      for (const root of store.get().gameRoots) total += await syncInstancesForRoot(root)
      emit({ type: 'instances' })
      return total
    },

    async 'instances.duplicate'(id) {
      const source = instanceById(id)
      if (!source) throw new Error('实例不存在')
      const created = createInstance({
        name: `${source.name} 副本`,
        versionId: source.versionId,
        gameRootId: source.gameRootId,
        memoryMb: source.memoryMb ?? undefined,
        javaPath: source.javaPath,
      })
      updateInstance(created.id, { loader: source.loader, mcVersion: source.mcVersion })
      emit({ type: 'instances' })
      const list = await listInstanceViews()
      return list.find((v) => v.id === created.id)!
    },

    async 'instances.openFolder'(id) {
      const instance = instanceById(id)
      if (!instance) throw new Error('实例不存在')
      ensureDir(instance.gameDir)
      await shell.openPath(instance.gameDir)
    },

    async 'instances.pickIcon'(id) {
      const result = await openDialog({
        title: '选择实例图标',
        properties: ['openFile'],
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
      })
      if (result.canceled || !result.filePaths[0]) return null
      const dataUrl = readImageAsDataUrl(result.filePaths[0])
      if (!dataUrl) throw new Error('图片无法读取或大于 2.5 MB')
      updateInstance(id, { icon: dataUrl })
      emit({ type: 'instances' })
      return dataUrl
    },

    async 'instances.stats'() {
      const list = loadInstances()
      const views = await listInstanceViews()
      return {
        totalPlayTimeMs: list.reduce((a, b) => a + (b.playTimeMs ?? 0), 0),
        totalLaunches: list.reduce((a, b) => a + (b.launchCount ?? 0), 0),
        instanceCount: list.length,
        modCount: views.reduce((a, b) => a + b.modCount, 0),
      }
    },

    async 'versions.local'(gameRootId) {
      const root = rootFor(gameRootId)
      const versions = await scanLocalVersions(root.path, true)
      const keys = new Set(loadInstances().map((i) => `${i.gameRootId}:${i.versionId}`))
      return versions.map((v) => toLocalVersion(root, v, keys))
    },

    async 'versions.remote'(force) {
      const { getVersionManifest } = await import('./core/versions')
      const manifest = await getVersionManifest(force)
      return manifest.versions
    },

    async 'versions.install'(input) {
      const root = rootFor(input.gameRootId)
      const title =
        input.loader && input.loader.type !== 'vanilla'
          ? `安装 ${input.versionId} + ${loaderLabel(input.loader.type)}`
          : `安装 ${input.versionId}`
      const task = tasks.create({ title, kind: 'install' })
      try {
        await installVanillaVersion({ root: root.path, versionId: input.versionId, task })
        let versionId = input.versionId
        let loader: LoaderType = 'vanilla'
        let loaderVersion = ''
        if (input.loader && input.loader.type !== 'vanilla') {
          const res = await installLoader({
            root: root.path,
            mcVersion: input.versionId,
            loader: input.loader.type,
            loaderVersion: input.loader.version,
            task,
          })
          versionId = res.versionId
          loader = res.loader
          loaderVersion = res.loaderVersion
        }
        task.update({ stage: '创建实例' })
        const instance = createInstance({ name: input.instanceName || versionId, versionId, gameRootId: root.id, isolated: true })
        updateInstance(instance.id, { loader: { type: loader, version: loaderVersion }, mcVersion: input.versionId })
        invalidateVersionScan(root.path)
        task.done('安装完成')
        emitToast('success', `${versionId} 安装完成`)
        emit({ type: 'instances' })
        return { instanceId: instance.id, versionId }
      } catch (err) {
        task.fail(String((err as Error)?.message ?? err))
        throw err
      }
    },

    async 'versions.loaderBuilds'(type, mcVersion) {
      return listLoaderBuilds(type, mcVersion)
    },

    async 'versions.loaderMcVersions'(type) {
      return listLoaderMcVersions(type)
    },

    async 'versions.installLoader'(input) {
      const root = rootFor(input.gameRootId)
      const task = tasks.create({ title: `安装 ${loaderLabel(input.loader)} ${input.loaderVersion}`, kind: 'loader' })
      try {
        if (!existsSync(join(mcPaths(root.path).versions, input.mcVersion))) {
          await installVanillaVersion({ root: root.path, versionId: input.mcVersion, task })
        }
        const res = await installLoader({ root: root.path, mcVersion: input.mcVersion, loader: input.loader, loaderVersion: input.loaderVersion, task })
        const instance = createInstance({ name: input.instanceName || res.versionId, versionId: res.versionId, gameRootId: root.id, isolated: true })
        updateInstance(instance.id, { loader: { type: res.loader, version: res.loaderVersion }, mcVersion: input.mcVersion })
        task.done('安装完成')
        emitToast('success', `${res.versionId} 安装完成`)
        emit({ type: 'instances' })
        return { instanceId: instance.id, versionId: res.versionId }
      } catch (err) {
        task.fail(String((err as Error)?.message ?? err))
        throw err
      }
    },

    async 'versions.delete'(gameRootId, versionId) {
      const root = rootFor(gameRootId)
      const dir = join(mcPaths(root.path).versions, versionId)
      if (!existsSync(dir)) return
      const { rmSync } = require('node:fs') as typeof import('node:fs')
      rmSync(dir, { recursive: true, force: true })
      invalidateVersionScan(root.path)
      emit({ type: 'instances' })
    },

    async 'versions.openFolder'(gameRootId, versionId) {
      const root = rootFor(gameRootId)
      const dir = join(mcPaths(root.path).versions, versionId)
      ensureDir(dir)
      await shell.openPath(dir)
    },

    async 'launch'(instanceId) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      if (listRunning().some((r) => r.instanceId === instanceId)) throw new Error('该实例已在运行')
      const root = gameRootById(instance.gameRootId)
      if (!root) throw new Error('游戏目录不存在')
      const settings = store.get()
      const task = tasks.create({ title: `启动 ${instance.name}`, kind: 'launch' })
      try {
        task.update({ stage: '解析版本' })
        const resolved = await resolveVersion(root.path, instance.versionId)
        const required = resolved.javaVersion?.majorVersion ?? requiredJavaMajor(resolved.mcVersion)
        task.log(`目标版本 ${instance.versionId}，需要 Java ${required}`)

        let javaInfo: JavaInfo | null = null
        if (instance.javaPath) {
          javaInfo = await probeJava(instance.javaPath)
          if (!javaInfo) task.log(`实例指定的 Java 不可用：${instance.javaPath}`)
        }
        if (!javaInfo) {
          let list = await javaList()
          let picked = pickJava(list, required)
          const acceptable = picked && (picked.major === required || (picked.major > required && required >= 16))
          if (!acceptable) {
            list = await detectJava()
            picked = pickJava(list.filter((j) => j.major === required), required) ?? pickJava(list, required)
          }
          javaInfo = picked
        }
        if (!javaInfo || javaInfo.major < required) {
          javaInfo = await downloadJre(required, task)
        }
        if (!javaInfo) throw new Error(`未找到可用的 Java ${required}`)
        task.log(`使用 Java：${javaInfo.path}（${javaInfo.version}）`)

        let account: Account | null = store.selectedAccount()
        if (account?.type === 'microsoft') {
          try {
            account = await refreshMicrosoft(account)
            store.upsertAccount(account)
          } catch (err) {
            task.log(`微软令牌刷新失败：${String((err as Error).message)}`)
          }
        } else if (account?.type === 'authlib') {
          account = await refreshAuthlib(account)
          store.upsertAccount(account, true)
        }
        let authlibJar: string | null = null
        if (account?.type === 'authlib') {
          authlibJar = await ensureAuthlibInjector(task)
          task.log(`外置登录：${account.authlibUrl}`)
        }
        if (!account) {
          account = createOfflineAccount('Player')
          store.upsertAccount(account, true)
        }

        const memory = instance.memoryMb ?? (settings.memoryAuto ? autoMemoryMb() : settings.memoryMb)
        const prepared = await prepareLaunch(instance, {
          root: root.path,
          java: javaInfo,
          account,
          memoryMb: memory,
          jvmArgsExtra: [settings.jvmArgs, instance.jvmArgs].filter(Boolean).join(' '),
          gameArgsExtra: instance.gameArgs,
          width: instance.width ?? settings.width,
          height: instance.height ?? settings.height,
          authlibJar,
          authlibUrl: account.authlibUrl,
          gcPreset: settings.gcPreset,
          task,
        })
        task.update({ stage: '启动游戏进程' })
        const game = launchPrepared(prepared, {
          onLog: (id, line) => emit({ type: 'game-log', payload: { instanceId: id, line } }),
          onExit: (id, code, running) => {
            lastExitCode.set(id, code)
            touchInstance(id, Date.now() - running.startedAt)
            emit({ type: 'game-state', payload: { instanceId: id, state: 'exited', code, at: Date.now() } })
            emit({ type: 'instances' })
            if (code !== 0) {
              const inst = instanceById(id)
              if (inst) {
                const analysis = analyzeCrash(inst.gameDir, code)
                emitToast('error', `${inst.name} 异常退出：${analysis.title}`)
              }
            }
          },
        })
        emit({ type: 'game-state', payload: { instanceId, state: 'starting', at: Date.now(), pid: game.pid } })
        setTimeout(() => emit({ type: 'game-state', payload: { instanceId, state: 'running', at: Date.now(), pid: game.pid } }), 2500)
        task.done(`已启动（PID ${game.pid}）`)
        if (settings.closeOnLaunch) mainWindow?.minimize()
        return { pid: game.pid, instanceId, command: prepared.built.display, javaPath: prepared.built.javaPath }
      } catch (err) {
        task.fail(String((err as Error)?.message ?? err))
        emitToast('error', `启动失败：${String((err as Error)?.message ?? err)}`)
        throw err
      }
    },

    async 'launch.kill'(instanceId) {
      return killGame(instanceId)
    },

    async 'launch.running'() {
      return listRunning()
    },

    async 'java.list'() {
      return javaCache.list.length ? javaCache.list : javaList()
    },

    async 'java.refresh'() {
      return javaList(true)
    },

    async 'java.pick'() {
      const result = await openDialog({
        title: '选择 java.exe / javaw.exe',
        properties: ['openFile'],
        filters: [{ name: 'Java', extensions: ['exe'] }],
      })
      if (result.canceled || !result.filePaths[0]) return null
      const info = await probeJava(result.filePaths[0])
      if (!info) throw new Error('该文件不是可用的 Java')
      javaCache.list = [...javaCache.list.filter((j) => j.path !== info.path), info]
      javaCache.at = Date.now()
      return info.path
    },

    async 'java.download'(major) {
      const task = tasks.create({ title: `下载 Java ${major}`, kind: 'java' })
      try {
        const info = await downloadJre(major, task)
        javaCache.list = [...javaCache.list.filter((j) => j.path !== info.path), info]
        javaCache.at = Date.now()
        task.done()
        emitToast('success', `Java ${info.major} 已就绪`)
        return info
      } catch (err) {
        task.fail(String((err as Error)?.message ?? err))
        throw err
      }
    },

    async 'account.addOffline'(name) {
      const account = createOfflineAccount(name)
      store.upsertAccount(account, true)
      emit({ type: 'accounts' })
      return account
    },

    async 'account.msStart'() {
      return msStartDeviceCode()
    },

    async 'account.msWebLogin'() {
      const account = await loginMicrosoftWeb()
      store.upsertAccount(account, true)
      emit({ type: 'accounts' })
      return account
    },

    async 'account.msPoll'(deviceCode) {
      const result = await msPollDeviceCode(deviceCode)
      if (result !== 'pending') {
        store.upsertAccount(result, true)
        emit({ type: 'accounts' })
      }
      return result
    },

    async 'account.addAuthlib'(url, username, password) {
      const account = await authlibLogin(url, username, password)
      store.upsertAccount(account, true)
      emit({ type: 'accounts' })
      return account
    },

    async 'account.remove'(id) {
      store.removeAccount(id)
      emit({ type: 'accounts' })
    },

    async 'account.select'(id) {
      store.selectAccount(id)
      emit({ type: 'accounts' })
    },

    async 'account.list'() {
      return store.get().accounts
    },

    async 'account.skinData'(id) {
      const account = store.get().accounts.find((a) => a.id === id)
      if (!account || account.type === 'offline') return null
      const key = `${id}:${account.name}`
      const hit = skinCache.get(key)
      if (hit) return hit
      let skinUrl = account.skinUrl
      if (!skinUrl && account.authlibUrl && account.accessToken) {
        try {
          const res = await fetch(`${account.authlibUrl.replace(/\/+$/, '')}/sessionserver/session/minecraft/profile/${account.uuid.replace(/-/g, '')}`, {
            headers: { 'User-Agent': 'Riptide/0.3' },
          })
          if (res.ok) {
            const json = (await res.json()) as { textures?: { SKIN?: { url?: string } } }
            skinUrl = json.textures?.SKIN?.url
          }
        } catch {
          /* ignore */
        }
      }
      if (!skinUrl) return null
      try {
        const res = await fetch(skinUrl)
        if (!res.ok) return null
        const buffer = Buffer.from(await res.arrayBuffer())
        const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`
        skinCache.set(key, dataUrl)
        return dataUrl
      } catch {
        return null
      }
    },

    async 'mods.list'(instanceId) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      return listMods(instance)
    },

    async 'mods.toggle'(instanceId, name) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      const enabled = toggleMod(instance, name)
      emit({ type: 'instances' })
      return enabled
    },

    async 'mods.delete'(instanceId, name) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      deleteMod(instance, name)
      emit({ type: 'instances' })
    },

    async 'mods.search'(params) {
      return searchProjectsFallback(params)
    },

    async 'mods.install'(instanceId, projectId, projectType) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      const task = tasks.create({ title: '安装项目', kind: 'mod' })
      try {
        const res = await installModrinthProject(projectId, instance, task, { projectType: projectType ?? 'mod' })
        task.done(`已安装 ${res.installed.length} 个文件`)
        emitToast('success', `已安装 ${res.installed.map((i) => i.name).join('、')}`)
        return { installed: res.installed.map((i) => i.name), skipped: res.skipped }
      } catch (err) {
        task.fail(String((err as Error)?.message ?? err))
        throw err
      }
    },

    async 'mods.openFolder'(instanceId) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      await shell.openPath(ensureDir(join(instance.gameDir, 'mods')))
    },

    async 'logs.list'(instanceId) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      return findInstanceLogs(instance.gameDir)
    },

    async 'logs.read'(instanceId, path) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      if (path) return readFileSafe(path)
      return readFileSafe(join(instance.gameDir, 'logs', 'latest.log'))
    },

    async 'logs.analyze'(instanceId) {
      const instance = instanceById(instanceId)
      if (!instance) throw new Error('实例不存在')
      return analyzeCrash(instance.gameDir, lastExitCode.get(instanceId) ?? null)
    },

    async 'task.cancel'(id) {
      tasks.cancel(id)
    },

    async 'task.recent'() {
      return tasks.recent()
    },

    async 'system.info'() {
      return systemInfo()
    },

    async 'system.openExternal'(url) {
      await shell.openExternal(url)
    },

    async 'system.openPath'(path) {
      await shell.openPath(path)
    },

    async 'system.pickImage'() {
      const result = await openDialog({
        title: '选择背景图片',
        properties: ['openFile'],
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      })
      if (result.canceled || !result.filePaths[0]) return null
      const dataUrl = readImageAsDataUrl(result.filePaths[0])
      if (!dataUrl) throw new Error('图片无法读取或大于 2.5 MB')
      return dataUrl
    },

    async 'system.readImage'(path) {
      return readImageAsDataUrl(path)
    },

    async 'boot.pickMedia'() {
      const result = await openDialog({
        title: '选择启动界面素材',
        properties: ['openFile'],
        filters: [
          { name: '图片或视频', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] },
          { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
          { name: '视频', extensions: ['mp4', 'webm'] },
        ],
      })
      if (result.canceled || !result.filePaths[0]) return null
      const source = result.filePaths[0]
      const ext = extname(source).toLowerCase()
      const imageExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif']
      const videoExt = ['.mp4', '.webm']
      const kind: 'image' | 'video' | null = imageExt.includes(ext) ? 'image' : videoExt.includes(ext) ? 'video' : null
      if (!kind) throw new Error('只支持 PNG / JPG / WebP / GIF 图片，或 MP4 / WebM 视频')
      if (statSync(source).size > 300 * 1024 * 1024) throw new Error('素材不能超过 300 MB')
      const dir = ensureDir(join(dataDir(), 'boot'))
      const safe = basename(source).replace(/[^\w.\-\u4e00-\u9fa5]+/g, '_').slice(-60)
      const dest = join(dir, `${Date.now()}-${safe}`)
      copyFileSync(source, dest)
      return { path: dest, kind, name: basename(source) }
    },

    async 'boot.removeMedia'(path) {
      const dir = resolvePath(join(dataDir(), 'boot'))
      const target = resolvePath(path)
      if (!target.startsWith(dir)) return
      if (existsSync(target)) unlinkSync(target)
    },

    async 'app.quit'() {
      app.quit()
    },

    async 'app.relaunch'() {
      app.relaunch()
      app.exit(0)
    },

    async 'window.control'(action) {
      if (!mainWindow) return
      if (action === 'minimize') mainWindow.minimize()
      else if (action === 'close') mainWindow.close()
      else if (mainWindow.isMaximized()) mainWindow.unmaximize()
      else mainWindow.maximize()
    },

    async 'window.isMaximized'() {
      return mainWindow?.isMaximized() ?? false
    },
  }

  return {
    ...base,
    ...featureHandlers({
      emit,
      toast: emitToast,
      openDialog,
      rootFor,
    }),
  } as ApiHandlers
}

let activeHandlers: ApiHandlers | null = null

export function currentHandlers(): ApiHandlers {
  if (!activeHandlers) activeHandlers = createHandlers()
  return activeHandlers
}

export function registerIpc(): void {
  activeHandlers = createHandlers()
  ipcMain.handle('tide:rpc', async (_event, method: string, args: unknown[]) => {
    const fn = (activeHandlers as unknown as Record<string, (...a: unknown[]) => unknown>)[method]
    if (typeof fn !== 'function') throw new Error(`未知的接口：${method}`)
    return fn(...args)
  })
}

export { ensureInitialGameRoots, emit, emitToast }
export type { Settings }
