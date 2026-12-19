// Declaração global da API exposta pelo preload via contextBridge.
import type { GamerXpApi } from '../shared/ipc'

declare global {
  interface Window {
    gamerxp: GamerXpApi
  }
}

export {}
