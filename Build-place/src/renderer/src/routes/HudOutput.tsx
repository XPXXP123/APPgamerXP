import { useEffect, useState } from 'react'
import type { HudState } from '@shared/types'
import HudStage from '../components/hud/HudStage'

export default function HudOutput() {
  const [hud, setHud] = useState<HudState | null>(null)

  useEffect(() => {
    let cancelled = false
    let receivedPush = false
    const api = window.gamerxp

    if (api) {
      let unsubscribe: (() => void) | undefined

      api
        .getHudState()
        .then((state) => {
          if (!cancelled && !receivedPush) setHud(state)
        })
        .catch(() => {
          // Estado inicial indisponível: o push subsequente atualiza a tela.
        })

      unsubscribe = api.onHudStateUpdate((state) => {
        if (cancelled) return
        receivedPush = true
        setHud(state)
      })

      return () => {
        cancelled = true
        unsubscribe?.()
      }
    }

    const controller = new AbortController()

    fetch('/api/hud/state', { signal: controller.signal, cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return
        const data = (await res.json()) as HudState
        if (!cancelled && !receivedPush) setHud(data)
      })
      .catch(() => {
        // Estado inicial indisponível ou abortado: o SSE subsequente atualiza a tela.
      })

    const eventSource = new EventSource('/api/hud/events')
    eventSource.onmessage = (event) => {
      if (cancelled) return
      try {
        const next = JSON.parse(event.data) as HudState
        receivedPush = true
        setHud(next)
      } catch {
        // Ignora eventos com payload JSON inválido.
      }
    }

    return () => {
      cancelled = true
      controller.abort()
      eventSource.close()
    }
  }, [])

  return (
    <div className="flex h-screen w-screen items-center justify-center overflow-hidden bg-black text-slate-100">
      {hud ? (
        <div className="w-[min(100vw,calc(100vh*16/9))] max-w-full">
          <HudStage state={hud} />
        </div>
      ) : (
        <p className="animate-pulse text-xs font-semibold uppercase tracking-[0.3em] text-slate-600">
          Aguardando estado do HUD…
        </p>
      )}
    </div>
  )
}
