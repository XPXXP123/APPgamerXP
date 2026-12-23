import { useSyncExternalStore } from 'react'
import { appLog, type AppLogEntry } from '../lib/appLog'

export function useAppLog(): AppLogEntry[] {
  return useSyncExternalStore(appLog.subscribe, appLog.list, appLog.list)
}
