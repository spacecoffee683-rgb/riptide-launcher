// v0.2 接口：实例详情 / 更新日志 / CurseForge / 整合包 / AI
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { FeatureApiHandlers } from '../../shared/api'
import type { AppEvent, GameRoot, Instance, LoaderType } from '../../shared/types'
import { store } from '../core/store'
import { instanceById, listInstanceViews, updateInstance } from '../core/instances'
import { resolveVersion } from '../core/versions'
import { downloadAll } from '../core/net'
import { tasks } from '../core/tasks'
import { getChangelog } from './changelog'
import { pickCurseforgeFile, searchCurseforge } from './curseforge'
import { installModpack, listModpackVersions } from './modpack'
import { cancelChat, streamChat, testApiKey } from './ai'
import { buildInstanceDetail } from './instancesExtra'

export interface FeatureDeps {
  emit: (event: AppEvent) => void
  toast: (kind: 'info' | 'success' | 'error' | 'warn', message: string) => void
  openDialog: (options: Electron.OpenDialogOptions) => Promise<Electron.OpenDialogReturnValue>
  rootFor: (id?: string) => GameRoot
}

function requireInstance(id: string): Instance {
  const instance = instanceById(id)
  if (!instance) throw new Error('实例不存在')
  return instance
}

function targetDirFor(instance: Instance, projectType: string): string {
  if (projectType === 'resourcepack') return join(instance.gameDir, 'resourcepacks')
  if (projectType === 'shader') return join(instance.gameDir, 'shaderpacks')
  return join(instance.gameDir, 'mods')
}

export function featureHandlers(deps: FeatureDeps): Partial<FeatureApiHandlers> {
  return {
    async 'instances.detail'(id) {
      return buildInstanceDetail(id)
    },

    async 'instances.screenshots'(id) {
      const detail = await buildInstanceDetail(id)
      return detail.screenshots
    },

    async 'instances.refreshVersion'(id) {
      const instance = requireInstance(id)
      const root = store.get().gameRoots.find((g) => g.id === instance.gameRootId)
      if (root) {
        try {
          const resolved = await resolveVersion(root.path, instance.versionId)
          updateInstance(id, { loader: { type: resolved.loader, version: resolved.loaderVersion ?? '' }, mcVersion: resolved.mcVersion })
        } catch {
          /* 忽略解析失败 */
        }
      }
      const list = await listInstanceViews()
      const found = list.find((v) => v.id === id)
      if (!found) throw new Error('实例不存在')
      return found
    },

    async 'versions.changelog'(versionId) {
      return getChangelog(versionId)
    },

    async 'content.searchCf'(params) {
      return searchCurseforge(params)
    },

    async 'content.installCf'(instanceId, modId, projectType) {
      const instance = requireInstance(instanceId)
      const task = tasks.create({ title: '安装 CurseForge 内容', kind: 'mod' })
      try {
        task.update({ stage: '查询适配文件' })
        const file = await pickCurseforgeFile(modId, { mcVersion: instance.mcVersion, loader: instance.loader?.type as LoaderType })
        if (!file) throw new Error('该项目没有适配当前版本的可下载文件（作者可能关闭了第三方下载）')
        if (!file.downloadUrl) throw new Error('作者未开放第三方下载，请前往 CurseForge 手动下载')
        const dir = targetDirFor(instance, projectType)
        mkdirSync(dir, { recursive: true })
        const dest = join(dir, file.fileName)
        task.update({ stage: `下载 ${file.fileName}` })
        const res = await downloadAll([{ url: file.downloadUrl, dest, size: file.fileLength, mirror: false, label: file.fileName }], { task, concurrency: 4 })
        if (res.failed.length) throw new Error(`下载失败：${file.fileName}`)
        task.done('安装完成')
        deps.toast('success', `已安装 ${file.displayName || file.fileName}`)
        deps.emit({ type: 'instances' })
        return { installed: file.fileName }
      } catch (err) {
        task.fail(String((err as Error)?.message ?? err))
        throw err
      }
    },

    async 'content.modpackVersions'(projectId) {
      return listModpackVersions(projectId)
    },

    async 'content.installModpack'(projectId, versionId, name) {
      const root = deps.rootFor()
      const task = tasks.create({ title: '安装整合包', kind: 'install' })
      try {
        const result = await installModpack({ projectId, versionId, root, task, instanceName: name })
        task.done('整合包安装完成')
        deps.toast('success', '整合包安装完成，已创建实例')
        deps.emit({ type: 'instances' })
        return result
      } catch (err) {
        task.fail(String((err as Error)?.message ?? err))
        throw err
      }
    },

    async 'ai.chat'(payload) {
      await streamChat(payload, {
        onToken: (id, delta) => deps.emit({ type: 'ai-token', payload: { id, delta } }),
        onDone: (id, info) => deps.emit({ type: 'ai-done', payload: { id, ...info } }),
      })
    },

    async 'ai.cancel'(id) {
      cancelChat(id)
    },

    async 'ai.test'(apiKey, baseUrl, protocol) {
      return testApiKey(apiKey, baseUrl, protocol)
    },
  }
}

