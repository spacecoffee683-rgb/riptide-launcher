import { contextBridge, ipcRenderer } from 'electron'
import type { ApiArgs, ApiMethod, ApiResult, TideBridge } from '../shared/api'
import type { AppEvent } from '../shared/types'

const bridge: TideBridge = {
  invoke: <M extends ApiMethod>(method: M, ...args: ApiArgs<M>): Promise<ApiResult<M>> =>
    ipcRenderer.invoke('tide:rpc', method, args) as Promise<ApiResult<M>>,
  onEvent: (listener: (event: AppEvent) => void) => {
    const handler = (_e: unknown, payload: AppEvent): void => listener(payload)
    ipcRenderer.on('tide:event', handler)
    return () => ipcRenderer.removeListener('tide:event', handler)
  },
  platform: process.platform,
  versions: {
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
  },
}

contextBridge.exposeInMainWorld('tide', bridge)
