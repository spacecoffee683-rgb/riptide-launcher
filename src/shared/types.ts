// 激流启动器 · 共享类型定义（主进程与渲染进程共用）

export type OsName = 'windows' | 'osx' | 'linux'

export type LoaderType = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge'

export interface JavaInfo {
  path: string
  version: string
  major: number
  vendor: string
  arch: 'x64' | 'x86' | 'arm64' | 'unknown'
  source: 'manual' | 'path' | 'registry' | 'common' | 'mojang' | 'launcher'
}

export type AccountType = 'offline' | 'authlib' | 'microsoft'

export interface Bookmark {
  id: string
  name: string
  url: string
  description?: string
  emoji?: string
  color?: string
}

export interface AiSettings {
  apiKey: string
  baseUrl: string
  model: string
  temperature: number
  systemPrompt: string
  /** 当前选择的服务商 id（deepseek / kimi / glm / openai / claude / grok / custom） */
  provider: string
  /** 接口协议：OpenAI 兼容或 Anthropic Messages */
  protocol: 'openai' | 'anthropic'
  /** 各服务商分别保存的 API Key */
  apiKeys: Record<string, string>
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChangelogBlock {
  type: 'text' | 'list'
  text?: string
  items?: string[]
}

export interface ChangelogSection {
  heading: string
  blocks: ChangelogBlock[]
}

export interface Changelog {
  version: string
  title: string
  date: string
  type: string
  summary: string
  sections: ChangelogSection[]
  imageUrl?: string
}

export interface LinkedFile {
  name: string
  path: string
  size: number
  dir: boolean
  children?: LinkedFile[]
}

export interface ScreenshotItem {
  name: string
  dataUrl: string
  modified: number
}

export interface InstanceDetail {
  instance: InstanceView
  gameDir: string
  versionPath: string
  versionJsonPath: string | null
  versionDir: string
  files: LinkedFile[]
  gameFiles: LinkedFile[]
  screenshots: ScreenshotItem[]
  changelog: Changelog | null
  loaderVersion: string
  javaLabel: string
  versionSizeMb: number
}

export interface CfProject {
  id: number
  name: string
  slug: string
  summary: string
  downloadCount: number
  logoUrl?: string
  categories: string[]
  classId: number
  dateModified: string
  authors: string[]
  websiteUrl?: string
}

export interface CfSearchResult {
  projects: CfProject[]
  total: number
}

export interface ModpackVersion {
  id: string
  name: string
  versionNumber: string
  gameVersions: string[]
  loaders: string[]
  downloads: number
  datePublished: string
  url: string
  size: number
  filename: string
}

export interface AiTokenEvent {
  id: string
  delta: string
}

export interface AiDoneEvent {
  id: string
  aborted?: boolean
  error?: string
}

export interface Account {
  id: string
  name: string
  type: AccountType
  uuid: string
  accessToken?: string
  refreshToken?: string
  /** authlib 外置登录（Yggdrasil）地址，例如 https://littleskin.cn/api/yggdrasil */
  authlibUrl?: string
  skinModel?: 'classic' | 'slim'
  /** 微软账号的皮肤地址 */
  skinUrl?: string
  /** 该微软账号是否通过旧版 Live 网页授权码流程登录（刷新令牌需走 login.live.com） */
  msWeb?: boolean
  /** 获取该微软账号令牌时使用的 Client ID */
  msClientId?: string
  expiresAt?: number
  createdAt: number
}

export interface GameRoot {
  id: string
  name: string
  path: string
  createdAt: number
  builtin?: boolean
}

export interface Instance {
  id: string
  name: string
  gameRootId: string
  versionId: string
  gameDir: string
  /** 自定义图标（本地图片路径或 data URL） */
  icon?: string | null
  javaPath?: string | null
  memoryMb?: number | null
  jvmArgs?: string
  gameArgs?: string
  width?: number | null
  height?: number | null
  fullscreen?: boolean
  createdAt: number
  lastPlayedAt?: number
  playTimeMs: number
  launchCount: number
  pinned?: boolean
  notes?: string
  loader?: { type: LoaderType; version: string } | null
  mcVersion?: string | null
}

export interface InstanceView extends Instance {
  versionName: string
  versionType: string
  modCount: number
  exists: boolean
  totalSizeMb: number
  lastLaunchAt?: number
  colorSeed: string
  javaLabel: string
}

export interface Settings {
  theme: 'dark' | 'light' | 'system'
  accent: string
  backgroundImage: string | null
  backgroundBlur: number
  panelOpacity: number
  reducedMotion: boolean
  /** 启用自定义启动界面 */
  bootAnimation: boolean
  /** 自定义启动界面素材的本地路径（由启动器复制到数据目录） */
  bootScreenPath: string | null
  bootScreenKind: 'image' | 'video' | null
  /** 图片停留秒数（视频按自身时长播放） */
  bootScreenSeconds: number
  language: 'zh-CN' | 'en'
  downloadSource: DownloadSource
  customMirror: string
  concurrency: number
  memoryAuto: boolean
  memoryMb: number
  gcPreset: 'auto' | 'g1' | 'zgc' | 'none'
  jvmArgs: string
  javaPath: string | null
  javaAuto: boolean
  width: number
  height: number
  fullscreen: boolean
  closeOnLaunch: boolean
  showLogOnLaunch: boolean
  microsoftClientId: string
  gameRoots: GameRoot[]
  activeGameRootId: string | null
  accounts: Account[]
  selectedAccountId: string | null
  /** 启动器安装位置（只读） */
  dataDir?: string
  firstRunDone: boolean
  autoCheckUpdate: boolean
  lastVersionListAt?: number
  /** 「发现」页的常用网站（可自定义） */
  bookmarks: Bookmark[]
  /** 内置 AI 助手（DeepSeek Harness）配置 */
  ai: AiSettings
}

export type DownloadSource = 'bmclapi' | 'official' | 'custom'

export interface RemoteVersion {
  id: string
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
  url: string
  time: string
  releaseTime: string
  sha1?: string
}

export interface LocalVersion {
  id: string
  gameRootId: string
  path: string
  jsonPath: string
  jarPath?: string
  type: string
  loader: LoaderType
  loaderVersion?: string
  mcVersion?: string
  sizeMb: number
  lastModified: number
  hasInstance: boolean
}

export interface LoaderBuild {
  type: LoaderType
  version: string
  mcVersion: string
  stable?: boolean
  channel?: string
}

export interface ModrinthProject {
  projectId: string
  slug: string
  title: string
  description: string
  iconUrl?: string
  downloads: number
  follows: number
  categories: string[]
  loaders: string[]
  clientSide?: string
  serverSide?: string
  dateModified: string
  projectType: string
}

export interface ModrinthVersion {
  id: string
  projectId: string
  name: string
  versionNumber: string
  versionType: 'release' | 'beta' | 'alpha'
  gameVersions: string[]
  loaders: string[]
  datePublished: string
  downloads: number
  files: {
    url: string
    filename: string
    size: number
    primary: boolean
    hashes: Record<string, string>
  }[]
  dependencies: { projectId?: string; versionId?: string; dependencyType: 'required' | 'optional' | 'incompatible' | 'embedded' }[]
}

export interface ModFile {
  name: string
  path: string
  size: number
  enabled: boolean
  modId?: string
  modName?: string
  modVersion?: string
  loader?: string
  iconUrl?: string
  description?: string
}

export interface TaskProgress {
  id: string
  title: string
  subtitle?: string
  stage: string
  current: number
  total: number
  bytes: number
  totalBytes: number
  speed: number
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  message?: string
  startedAt: number
  finishedAt?: number
  kind: 'install' | 'launch' | 'loader' | 'mod' | 'java' | 'other'
}

export interface GameProcessState {
  instanceId: string
  state: 'starting' | 'running' | 'exited'
  code?: number | null
  at: number
  pid?: number
}

export type AppEvent =
  | { type: 'task'; payload: TaskProgress }
  | { type: 'task-log'; payload: { taskId: string; line: string } }
  | { type: 'game-log'; payload: { instanceId: string; line: string } }
  | { type: 'game-state'; payload: GameProcessState }
  | { type: 'toast'; payload: { kind: 'info' | 'success' | 'error' | 'warn'; message: string } }
  | { type: 'settings'; payload: Settings }
  | { type: 'instances' }
  | { type: 'accounts' }
  | { type: 'window-state'; payload: { maximized: boolean } }
  | { type: 'ai-token'; payload: AiTokenEvent }
  | { type: 'ai-done'; payload: AiDoneEvent }
  | { type: 'progress'; payload: { id: string; label: string; value: number } }

export interface SystemInfo {
  os: OsName
  arch: string
  platform: string
  cpus: number
  cpuModel: string
  totalMemoryMb: number
  freeMemoryMb: number
  totalDiskGb: number
  freeDiskGb: number
  appVersion: string
  dataDir: string
  gpu?: string
}

export interface Bootstrap {
  settings: Settings
  system: SystemInfo
  instances: InstanceView[]
  javaList: JavaInfo[]
  build: { msClientIdBuiltIn: boolean; msClientIdTail: string }
  remoteVersionMeta?: { latest: { release: string; snapshot: string }; fetchedAt: number }
}

export interface CreateInstanceInput {
  name: string
  versionId: string
  gameRootId?: string
  memoryMb?: number
  javaPath?: string | null
  icon?: string | null
  isolated?: boolean
}

export interface InstallVersionInput {
  versionId: string
  gameRootId?: string
  createInstance?: boolean
  instanceName?: string
  loader?: { type: LoaderType; version: string } | null
}

export interface InstallLoaderInput {
  mcVersion: string
  loader: LoaderType
  loaderVersion: string
  gameRootId?: string
  createInstance?: boolean
  instanceName?: string
}

export interface CrashAnalysis {
  found: boolean
  kind: 'crash-report' | 'log' | 'exit' | 'none'
  title: string
  summary: string
  causes: { title: string; detail: string; suggestion: string }[]
  logTail: string
  filePath?: string
}

export interface LaunchResult {
  pid: number
  instanceId: string
  command: string
  javaPath: string
}
