import { EventEmitter } from 'node:events'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Account, AiSettings, Bookmark, GameRoot, Settings } from '../../shared/types'
import { AI_PROVIDERS, KNOWN_AI_PROVIDERS } from '../../shared/aiProviders'
import { dataDir, ensureDir } from './paths'

const CONFIG_VERSION = 4

export function defaultBookmarks(): Bookmark[] {
  return [
    { id: 'wiki', name: 'Minecraft Wiki', url: 'https://zh.minecraft.wiki/', description: '中文方块百科与版本资料', emoji: '📖', color: '#4cc9f0' },
    { id: 'namemc', name: 'NameMC', url: 'https://namemc.com/', description: '查询正版皮肤、名称与 UUID', emoji: '🪪', color: '#8b5cf6' },
    { id: 'curseforge', name: 'CurseForge', url: 'https://www.curseforge.com/minecraft', description: '模组、整合包与资源', emoji: '🔥', color: '#f97316' },
    { id: 'modrinth', name: 'Modrinth', url: 'https://modrinth.com/', description: '开源模组与整合包社区', emoji: '🧩', color: '#22c55e' },
    { id: 'chunkbase', name: 'Chunkbase 种子地图', url: 'https://www.chunkbase.com/apps/seed-map', description: '查看种子中的结构与生物群系', emoji: '🗺️', color: '#fbbf24' },
    { id: 'littleskin', name: 'LittleSkin 皮肤站', url: 'https://littleskin.cn/', description: '外置登录与皮肤托管', emoji: '🎨', color: '#ec4899' },
    { id: 'pcl', name: 'PCL2 仓库', url: 'https://github.com/Meloong-Git/PCL', description: 'Plain Craft Launcher 2', emoji: '🚀', color: '#38bdf8' },
    { id: 'axolotl', name: '美西螈启动器', url: 'https://github.com/Axolotl-Launcher/Axolotl', description: 'Axolotl Launcher', emoji: '🦎', color: '#a3e635' },
  ]
}

export function defaultAiSettings(): AiSettings {
  const deepseek = AI_PROVIDERS[0]
  return {
    apiKey: '',
    baseUrl: deepseek.baseUrl,
    model: deepseek.models[0],
    temperature: 0.7,
    systemPrompt: '你是「激流启动器」内置的 AI 助手，帮助玩家解决 Minecraft 启动、模组、整合包、Java 与性能问题。回答要简洁、具体，优先给出可执行的步骤。',
    provider: deepseek.id,
    protocol: 'openai',
    apiKeys: {},
  }
}

export function defaultSettings(): Settings {
  const totalMb = Math.round(require('node:os').totalmem() / 1024 / 1024)
  const autoMem = Math.max(2048, Math.min(8192, Math.floor(totalMb / 4 / 512) * 512))
  return {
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
    memoryMb: autoMem,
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
    bookmarks: defaultBookmarks(),
    ai: defaultAiSettings(),
  }
}

interface Persisted extends Settings {
  _version?: number
}

class SettingsStore extends EventEmitter {
  private settings: Settings = defaultSettings()
  private saveTimer: NodeJS.Timeout | null = null
  private loaded = false

  private get configPath(): string {
    return join(dataDir(), 'config.json')
  }

  load(): Settings {
    if (this.loaded) return this.settings
    this.loaded = true
    try {
      if (existsSync(this.configPath)) {
        const raw = JSON.parse(readFileSync(this.configPath, 'utf8')) as Persisted
        const base = defaultSettings()
        const merged: Settings = { ...base, ...raw }
        merged.gameRoots = Array.isArray(raw.gameRoots) ? raw.gameRoots : []
        merged.accounts = Array.isArray(raw.accounts) ? raw.accounts : []
        merged.gameRoots = merged.gameRoots.filter((g) => g && g.id && g.path)
        merged.accounts = merged.accounts.filter((a) => a && a.id && a.name)
        merged.bookmarks = Array.isArray(raw.bookmarks) && raw.bookmarks.length ? raw.bookmarks : base.bookmarks
        merged.ai = { ...base.ai, ...(raw.ai ?? {}) }
        if (!merged.ai.apiKeys || typeof merged.ai.apiKeys !== 'object') merged.ai.apiKeys = {}
        // 旧版本只保存了一个 apiKey，默认归到 DeepSeek 名下
        if (merged.ai.apiKey && !merged.ai.apiKeys[merged.ai.provider || 'deepseek']) {
          merged.ai.apiKeys[merged.ai.provider || 'deepseek'] = merged.ai.apiKey
        }
        if (!merged.ai.provider) merged.ai.provider = 'deepseek'
        // 旧版内置过 GLM / GPT / Claude / Grok，现已统一归到自定义：保留接口、模型与 Key
        if (!KNOWN_AI_PROVIDERS.includes(merged.ai.provider)) {
          const oldId = merged.ai.provider
          const oldKey = merged.ai.apiKeys[oldId] ?? merged.ai.apiKey
          if (oldKey) merged.ai.apiKeys.custom = oldKey
          merged.ai.provider = 'custom'
        }
        if (merged.ai.provider === 'custom' && merged.ai.apiKeys.custom && !merged.ai.apiKey) {
          merged.ai.apiKey = merged.ai.apiKeys.custom
        }
        if (merged.ai.protocol !== 'anthropic' && merged.ai.protocol !== 'openai') merged.ai.protocol = 'openai'
        // 旧版本没有自定义启动界面素材：避免开关处于“已开启但没有素材”的状态
        if (!merged.bootScreenPath && merged.bootAnimation) merged.bootAnimation = false
        this.settings = merged
      }
    } catch (err) {
      console.error('[store] 读取配置失败，使用默认设置', err)
    }
    return this.settings
  }

  get(): Settings {
    return this.load()
  }

  save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.flush()
    }, 120)
  }

  flush(): void {
    try {
      ensureDir(dataDir())
      const payload: Persisted = { ...this.settings, _version: CONFIG_VERSION }
      const tmp = this.configPath + '.tmp'
      writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8')
      renameSync(tmp, this.configPath)
    } catch (err) {
      console.error('[store] 保存配置失败', err)
    }
  }

  update(patch: Partial<Settings>): Settings {
    this.settings = { ...this.load(), ...patch }
    this.save()
    this.emit('change', this.settings)
    return this.settings
  }

  // ---- 游戏目录 ----
  addGameRoot(root: GameRoot): GameRoot {
    const s = this.load()
    const existing = s.gameRoots.find((g) => g.path.toLowerCase() === root.path.toLowerCase())
    if (existing) return existing
    s.gameRoots.push(root)
    if (!s.activeGameRootId) s.activeGameRootId = root.id
    this.save()
    this.emit('change', s)
    return root
  }

  removeGameRoot(id: string): void {
    const s = this.load()
    s.gameRoots = s.gameRoots.filter((g) => g.id !== id)
    if (s.activeGameRootId === id) s.activeGameRootId = s.gameRoots[0]?.id ?? null
    this.save()
    this.emit('change', s)
  }

  // ---- 账号 ----
  upsertAccount(acc: Account, select = false): Account {
    const s = this.load()
    const idx = s.accounts.findIndex((a) => a.id === acc.id)
    if (idx >= 0) s.accounts[idx] = acc
    else s.accounts.push(acc)
    if (select || !s.selectedAccountId) s.selectedAccountId = acc.id
    this.save()
    this.emit('change', s)
    return acc
  }

  removeAccount(id: string): void {
    const s = this.load()
    s.accounts = s.accounts.filter((a) => a.id !== id)
    if (s.selectedAccountId === id) s.selectedAccountId = s.accounts[0]?.id ?? null
    this.save()
    this.emit('change', s)
  }

  selectAccount(id: string): void {
    const s = this.load()
    if (!s.accounts.some((a) => a.id === id)) return
    s.selectedAccountId = id
    this.save()
    this.emit('change', s)
  }

  selectedAccount(): Account | null {
    const s = this.load()
    return s.accounts.find((a) => a.id === s.selectedAccountId) ?? null
  }

  activeRoot(): GameRoot | null {
    const s = this.load()
    return s.gameRoots.find((g) => g.id === s.activeGameRootId) ?? s.gameRoots[0] ?? null
  }
}

export const store = new SettingsStore()
