import { useCallback, useEffect, useRef, useState } from 'react'
import { discoverPlaces, mergeDiscovered, type DiscoveredPlace } from '../lib/discovery'

export interface UseDiscoveryResult {
  state: 'idle' | 'scanning' | 'done'
  found: DiscoveredPlace[]
  progress: number // 0-1
  start(): void
  cancel(): void
}

export function useDiscovery(savedBaseUrls: string[]): UseDiscoveryResult {
  const [state, setState] = useState<UseDiscoveryResult['state']>('idle')
  const [found, setFound] = useState<DiscoveredPlace[]>([])
  const [progress, setProgress] = useState(0)
  const controllerRef = useRef<AbortController | null>(null)
  const urlsRef = useRef(savedBaseUrls)
  urlsRef.current = savedBaseUrls

  const cancel = useCallback((): void => {
    if (!controllerRef.current) return
    controllerRef.current.abort()
    controllerRef.current = null
    setState('idle')
  }, [])

  const start = useCallback((): void => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const current = (): boolean => controllerRef.current === controller
    setState('scanning')
    setFound([])
    setProgress(0)
    void discoverPlaces({
      savedBaseUrls: urlsRef.current,
      signal: controller.signal,
      onFound: (place) => {
        if (current()) setFound((list) => mergeDiscovered(list, place))
      },
      onProgress: (done, total) => {
        if (current()) setProgress(done / total)
      }
    }).then(() => {
      if (!current()) return
      controllerRef.current = null
      setState('done')
    })
  }, [])

  useEffect(
    () => () => {
      controllerRef.current?.abort()
      controllerRef.current = null
    },
    []
  )

  return { state, found, progress, start, cancel }
}
