import type {
  Account,
  AiChatMessage,
  AppEvent,
  Bootstrap,
  CfSearchResult,
  Changelog,
  CreateInstanceInput,
  CrashAnalysis,
  GameRoot,
  InstallLoaderInput,
  InstallVersionInput,
  Instance,
  InstanceDetail,
  InstanceView,
  JavaInfo,
  LaunchResult,
  LoaderBuild,
  LoaderType,
  LocalVersion,
  ModFile,
  ModpackVersion,
  ModrinthProject,
  RemoteVersion,
  Settings,
  SystemInfo,
  TaskProgress,
} from './types'

export interface SelectOption {
  label: string
  value: string
}

export interface ModrinthSearchResult {
  projects: ModrinthProject[]
  total: number
}

export interface InstallResult {
  instanceId: string
  versionId: string
}

export interface BaseApiHandlers {
  bootstrap(): Promise<Bootstrap>
  'settings.update'(patch: Partial<Settings>): Promise<Settings>
  'settings.reset'(): Promise<Settings>

  'gameRoot.pick'(): Promise<string | null>
  'gameRoot.add'(path: string): Promise<{ root: GameRoot; addedInstances: number; versions: number }>
  'gameRoot.remove'(id: string): Promise<void>
  'gameRoot.select'(id: string): Promise<void>
  'gameRoot.open'(id: string): Promise<void>

  'instances.list'(): Promise<InstanceView[]>
  'instances.create'(input: CreateInstanceInput): Promise<InstanceView>
  'instances.update'(id: string, patch: Partial<Instance>): Promise<InstanceView>
  'instances.delete'(id: string, deleteFiles: boolean): Promise<void>
  'instances.sync'(): Promise<number>
  'instances.duplicate'(id: string): Promise<InstanceView>
  'instances.openFolder'(id: string): Promise<void>
  'instances.pickIcon'(id: string): Promise<string | null>
  'instances.stats'(): Promise<{ totalPlayTimeMs: number; totalLaunches: number; instanceCount: number; modCount: number }>

  'versions.local'(gameRootId?: string): Promise<LocalVersion[]>
  'versions.remote'(force?: boolean): Promise<RemoteVersion[]>
  'versions.install'(input: InstallVersionInput): Promise<InstallResult>
  'versions.loaderBuilds'(type: LoaderType, mcVersion: string): Promise<LoaderBuild[]>
  'versions.loaderMcVersions'(type: LoaderType): Promise<string[]>
  'versions.installLoader'(input: InstallLoaderInput): Promise<InstallResult>
  'versions.delete'(gameRootId: string, versionId: string): Promise<void>
  'versions.openFolder'(gameRootId: string, versionId: string): Promise<void>

  'launch'(instanceId: string): Promise<LaunchResult>
  'launch.kill'(instanceId: string): Promise<boolean>
  'launch.running'(): Promise<{ instanceId: string; pid: number; startedAt: number }[]>

  'java.list'(): Promise<JavaInfo[]>
  'java.refresh'(): Promise<JavaInfo[]>
  'java.pick'(): Promise<string | null>
  'java.download'(major: number): Promise<JavaInfo>

  'account.addOffline'(name: string): Promise<Account>
  'account.msStart'(): Promise<{ deviceCode: string; userCode: string; verificationUri: string; expiresIn: number; interval: number }>
  'account.msPoll'(deviceCode: string): Promise<Account | 'pending'>
  'account.msWebLogin'(): Promise<Account>
  'account.addAuthlib'(url: string, username: string, password: string): Promise<Account>
  'account.remove'(id: string): Promise<void>
  'account.select'(id: string): Promise<void>
  'account.list'(): Promise<Account[]>
  'account.skinData'(id: string): Promise<string | null>

  'mods.list'(instanceId: string): Promise<ModFile[]>
  'mods.toggle'(instanceId: string, name: string): Promise<boolean>
  'mods.delete'(instanceId: string, name: string): Promise<void>
  'mods.search'(params: {
    query: string
    mcVersion?: string | null
    loader?: LoaderType | null
    projectType?: 'mod' | 'resourcepack' | 'shader' | 'modpack'
    offset?: number
    limit?: number
    sort?: 'relevance' | 'downloads' | 'newest' | 'updated'
  }): Promise<ModrinthSearchResult>
  'mods.install'(instanceId: string, projectId: string, projectType?: 'mod' | 'resourcepack' | 'shader' | 'modpack'): Promise<{ installed: string[]; skipped: string[] }>
  'mods.openFolder'(instanceId: string): Promise<void>

  'logs.list'(instanceId: string): Promise<{ name: string; path: string; size: number; modified: number }[]>
  'logs.read'(instanceId: string, path?: string): Promise<string>
  'logs.analyze'(instanceId: string): Promise<CrashAnalysis>

  'task.cancel'(id: string): Promise<void>
  'task.recent'(): Promise<TaskProgress[]>

  'system.info'(): Promise<SystemInfo>
  'system.openExternal'(url: string): Promise<void>
  'system.openPath'(path: string): Promise<void>
  'system.pickImage'(): Promise<string | null>
  'system.readImage'(path: string): Promise<string | null>
  'boot.pickMedia'(): Promise<{ path: string; kind: 'image' | 'video'; name: string } | null>
  'boot.removeMedia'(path: string): Promise<void>
  'app.quit'(): Promise<void>
  'app.relaunch'(): Promise<void>
  'window.control'(action: 'minimize' | 'maximize' | 'close'): Promise<void>
  'window.isMaximized'(): Promise<boolean>
}

// v0.2 新增能力（实例详情 / 更新日志 / CurseForge / 整合包 / AI / 皮肤 / 实验室）
export interface FeatureApiHandlers {
  'instances.detail'(id: string): Promise<InstanceDetail>
  'instances.screenshots'(id: string): Promise<{ name: string; dataUrl: string; modified: number }[]>
  'instances.refreshVersion'(id: string): Promise<InstanceView>
  'versions.changelog'(versionId: string): Promise<Changelog | null>

  'content.searchCf'(params: {
    query: string
    mcVersion?: string | null
    loader?: LoaderType | null
    projectType?: 'mod' | 'resourcepack' | 'shader' | 'modpack'
    offset?: number
    limit?: number
    sort?: 'relevance' | 'downloads' | 'newest' | 'updated'
  }): Promise<CfSearchResult>
  'content.installCf'(instanceId: string, modId: number, projectType: 'mod' | 'resourcepack' | 'shader'): Promise<{ installed: string }>
  'content.modpackVersions'(projectId: string): Promise<ModpackVersion[]>
  'content.installModpack'(projectId: string, versionId: string, name?: string): Promise<{ instanceId: string; versionId: string }>

  'ai.chat'(payload: { id: string; messages: AiChatMessage[]; apiKey: string; baseUrl: string; model: string; temperature: number; protocol?: 'openai' | 'anthropic' }): Promise<void>
  'ai.cancel'(id: string): Promise<void>
  'ai.test'(apiKey: string, baseUrl: string, protocol?: 'openai' | 'anthropic'): Promise<{ ok: boolean; models?: string[]; error?: string }>
}

export type ApiHandlers = BaseApiHandlers & FeatureApiHandlers

export type ApiMethod = keyof ApiHandlers
export type ApiArgs<M extends ApiMethod> = Parameters<ApiHandlers[M]>
export type ApiResult<M extends ApiMethod> = Awaited<ReturnType<ApiHandlers[M]>>

export interface TideBridge {
  invoke<M extends ApiMethod>(method: M, ...args: ApiArgs<M>): Promise<ApiResult<M>>
  onEvent(listener: (event: AppEvent) => void): () => void
  platform: NodeJS.Platform
  versions: { electron: string; chrome: string; node: string }
}
