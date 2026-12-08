import { create } from 'zustand'
import type {
  Account,
  AppEvent,
  CrashAnalysis,
  GameProcessState,
  InstanceView,
  JavaInfo,
  Settings,
  SystemInfo,
  TaskProgress,
} from '../../shared/types'
import { api } from './lib/bridge'

export type PageKey = 'home' | 'instances' | 'instance' | 'downloads' | 'content' | 'discover' | 'assistant' | 'settings'

export interface ToastItem {
  id: number
  kind: 'info' | 'success' | 'error' | 'warn'
  message: string
}

export const FALLBACK_SETTINGS: Settings = {
  theme: 'dark',
  accent: '#4cc9f0',
  backgroundImage: null,
  backgroundBlur: 24,
  panelOpacity: 48,
  reducedMotion: false,
  bootAnimation: false,
  bootScreenPath: null,
  bootScreenKind: null,
  bootScreenSeconds: 3,
  language: 'zh-CN',
  downloadSource: 'bmclapi',
  customMirror: '',
  concurrency: 8,
  memoryAuto: true,
  memoryMb: 4096,
  gcPreset: 'auto',
  jvmArgs: '',
  javaPath: null,
  javaAuto: true,
  width: 1280,
  height: 780,
  fullscreen: false,
  closeOnLaunch: false,
  showLogOnLaunch: true,
  microsoftClientId: '',
  gameRoots: [],
  activeGameRootId: null,
  accounts: [],
  selectedAccountId: null,
  firstRunDone: false,
  autoCheckUpdate: true,
  bookmarks: [
    { id: 'wiki', name: 'Minecraft Wiki', url: 'https://zh.minecraft.wiki/', description: '中文方块百科与版本资料', emoji: '📖', color: '#4cc9f0' },
    { id: 'namemc', name: 'NameMC', url: 'https://namemc.com/', description: '查询正版皮肤、名称与 UUID', emoji: '🪪', color: '#8b5cf6' },
  ],
  ai: {
    apiKey: '',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    temperature: 0.7,
    systemPrompt: '你是「激流启动器」内置的 AI 助手。',
    provider: 'deepseek',
    protocol: 'openai',
    apiKeys: {},
  },
}

interface AppStore {
  ready: boolean
  fatal: string | null
  page: PageKey
  settings: Settings
  system: SystemInfo | null
  build: { msClientIdBuiltIn: boolean; msClientIdTail: string }
  instances: InstanceView[]
  javaList: JavaInfo[]
  tasks: Record<string, TaskProgress>
  taskLogs: Record<string, string[]>
  gameLogs: Record<string, string[]>
  gameStates: Record<string, GameProcessState>
  toasts: ToastItem[]
  selectedInstanceId: string | null
  launchInstanceId: string | null
  launchTaskId: string | null
  crash: CrashAnalysis | null
  stats: { totalPlayTimeMs: number; totalLaunches: number; instanceCount: number; modCount: number }
  init(): Promise<void>
  refreshInstances(): Promise<void>
  refreshStats(): Promise<void>
  refreshJava(): Promise<void>
  setPage(page: PageKey): void
  openInstance(id: string): void
  setSettings(patch: Partial<Settings>): Promise<void>
  selectInstance(id: string | null): void
  toast(kind: ToastItem['kind'], message: string): void
  dismissToast(id: number): void
  launch(id: string): Promise<void>
  setCrash(crash: CrashAnalysis | null): void
  handleEvent(event: AppEvent): void
  accounts(): Account[]
  selectedAccount(): Account | null
}

let toastSeq = 0

function pickDefaultInstance(list: InstanceView[], current: string | null): string | null {
  if (current && list.some((i) => i.id === current)) return current
  const sorted = [...list].sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
  return sorted[0]?.id ?? list[0]?.id ?? null
}

export const useApp = create<AppStore>((set, get) => ({
  ready: false,
  fatal: null,
  page: 'home',
  settings: FALLBACK_SETTINGS,
  system: null,
  build: { msClientIdBuiltIn: false, msClientIdTail: '' },
  instances: [],
  javaList: [],
  tasks: {},
  taskLogs: {},
  gameLogs: {},
  gameStates: {},
  toasts: [],
  selectedInstanceId: null,
  launchInstanceId: null,
  launchTaskId: null,
  crash: null,
  stats: { totalPlayTimeMs: 0, totalLaunches: 0, instanceCount: 0, modCount: 0 },

  async init() {
    try {
      const boot = await api.invoke('bootstrap')
      set({
        ready: true,
        settings: boot.settings,
        system: boot.system,
        build: boot.build,
        instances: boot.instances,
        javaList: boot.javaList,
        selectedInstanceId: pickDefaultInstance(boot.instances, get().selectedInstanceId),
      })
      void get().refreshStats()
      if (!boot.javaList.length) void get().refreshJava()
      const recent = await api.invoke('task.recent')
      if (recent.length) {
        const tasks: Record<string, TaskProgress> = {}
        for (const task of recent) tasks[task.id] = task
        set({ tasks: { ...get().tasks, ...tasks } })
      }
      const running = await api.invoke('launch.running')
      if (running.length) {
        const states: Record<string, GameProcessState> = { ...get().gameStates }
        for (const item of running) {
          states[item.instanceId] = { instanceId: item.instanceId, state: 'running', at: item.startedAt, pid: item.pid }
        }
        set({ gameStates: states, launchInstanceId: running[0].instanceId })
      }
    } catch (err) {
      set({ ready: true, fatal: String((err as Error)?.message ?? err) })
    }
  },

  async refreshInstances() {
    try {
      const instances = await api.invoke('instances.list')
      set({ instances, selectedInstanceId: pickDefaultInstance(instances, get().selectedInstanceId) })
      void get().refreshStats()
    } catch {
      /* ignore */
    }
  },

  async refreshStats() {
    try {
      const stats = await api.invoke('instances.stats')
      set({ stats })
    } catch {
      /* ignore */
    }
  },

  async refreshJava() {
    try {
      const javaList = await api.invoke('java.list')
      set({ javaList })
    } catch {
      /* ignore */
    }
  },

  setPage(page) {
    set({ page })
  },

  openInstance(id) {
    set({ selectedInstanceId: id, page: 'instance' })
  },

  async setSettings(patch) {
    const optimistic = { ...get().settings, ...patch }
    set({ settings: optimistic })
    try {
      const settings = await api.invoke('settings.update', patch)
      set({ settings })
    } catch (err) {
      get().toast('error', `保存设置失败：${String((err as Error)?.message ?? err)}`)
    }
  },

  selectInstance(id) {
    set({ selectedInstanceId: id })
  },

  toast(kind, message) {
    const id = ++toastSeq
    set({ toasts: [...get().toasts, { id, kind, message }] })
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 7000 : 4200)
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  },

  async launch(id) {
    set({
      launchInstanceId: id,
      gameLogs: { ...get().gameLogs, [id]: [] },
      crash: null,
    })
    try {
      const result = await api.invoke('launch', id)
      const latestTask = Object.values(get().tasks)
        .filter((t) => t.kind === 'launch')
        .sort((a, b) => b.startedAt - a.startedAt)[0]
      set({ launchTaskId: latestTask?.id ?? null })
      get().toast('success', `已启动，PID ${result.pid}`)
      void get().refreshInstances()
    } catch (err) {
      get().toast('error', String((err as Error)?.message ?? err))
      const analysis = await api.invoke('logs.analyze', id).catch(() => null)
      if (analysis) set({ crash: analysis })
    }
  },

  setCrash(crash) {
    set({ crash })
  },

  handleEvent(event) {
    switch (event.type) {
      case 'task': {
        const tasks = { ...get().tasks, [event.payload.id]: event.payload }
        const patch: Partial<AppStore> = { tasks }
        if (event.payload.kind === 'launch' && event.payload.status === 'running') {
          patch.launchTaskId = event.payload.id
        }
        set(patch)
        break
      }
      case 'task-log': {
        const existing = get().taskLogs[event.payload.taskId] ?? []
        const next = [...existing, event.payload.line]
        set({ taskLogs: { ...get().taskLogs, [event.payload.taskId]: next.length > 240 ? next.slice(-240) : next } })
        break
      }
      case 'game-log': {
        const existing = get().gameLogs[event.payload.instanceId] ?? []
        const next = [...existing, event.payload.line]
        set({ gameLogs: { ...get().gameLogs, [event.payload.instanceId]: next.length > 700 ? next.slice(-700) : next } })
        break
      }
      case 'game-state': {
        const state = event.payload
        set({ gameStates: { ...get().gameStates, [state.instanceId]: state } })
        if (state.state === 'starting' || state.state === 'running') set({ launchInstanceId: state.instanceId })
        if (state.state === 'exited') {
          void get().refreshInstances()
          void get().refreshStats()
          if (state.code !== 0) {
            api.invoke('logs.analyze', state.instanceId).then((analysis) => {
              if (analysis.causes.length || analysis.found) set({ crash: analysis })
            })
          }
        }
        break
      }
      case 'toast': {
        get().toast(event.payload.kind, event.payload.message)
        break
      }
      case 'instances': {
        void get().refreshInstances()
        break
      }
      case 'settings': {
        set({ settings: event.payload })
        break
      }
      case 'accounts': {
        void api
          .invoke('account.list')
          .then((accounts) => set({ settings: { ...get().settings, accounts } }))
          .catch(() => undefined)
        break
      }
      default:
        break
    }
  },

  accounts() {
    return get().settings.accounts
  },

  selectedAccount() {
    const s = get().settings
    return s.accounts.find((a) => a.id === s.selectedAccountId) ?? s.accounts[0] ?? null
  },
}))

export function useSelectedInstance(): InstanceView | null {
  return useApp((s) => s.instances.find((i) => i.id === s.selectedInstanceId) ?? null)
}

export function useActiveGameRoot() {
  const settings = useApp((s) => s.settings)
  return settings.gameRoots.find((g) => g.id === settings.activeGameRootId) ?? settings.gameRoots[0] ?? null
}
