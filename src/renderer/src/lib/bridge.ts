import type { TideBridge } from '../../../shared/api'

declare global {
  interface Window {
    tide: TideBridge
  }
}

export const api = window.tide

export function isDesktop(): boolean {
  return Boolean(window.tide)
}
