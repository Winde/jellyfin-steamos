import type { JellyfinApi } from '@shared/types'

declare global {
  interface Window {
    jellyfin: JellyfinApi
  }
}

export {}
