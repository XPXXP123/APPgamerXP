import { useEffect, useState } from 'react'
import type { HudState } from '@shared/types'
import HudStage from '../components/hud/HudStage'

export default function HudOutput() {
  const [hud, setHud] = useState<HudState | null>(null)

  useEffect(() => {
    if (!window.gamerxp) return

    let cancelled = false
    let receivedPush = false
    let unsubscribe: (() => void) | undefined

    window.gamerxp
      .getHudState()
      .then((state) => {
        if (!cancelled && !receivedPush) setHud(state)
      })
      .catch(() => {
        // Estado inicial indisponível: o push subsequente atualiza a tela.
      })

    unsubscribe = window.gamerxp.onHudStateUpdate((state) => {
      if (cancelled) return
      receivedPush = true
      setHud(state)
    })

    return () => {
      cancelled = true
      unsubscribe?.()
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
