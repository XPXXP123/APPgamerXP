// Movimento da interface via Web Animations: só transform e opacity, e nada roda com movimento reduzido.
import { useLayoutEffect, useRef, type RefObject } from 'react'

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const EASE_STRIKE = 'cubic-bezier(0.55, 0, 0.9, 0.45)'

export function motionAllowed(): boolean {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Marcador único que desliza até o item com data-marker-active="true" dentro do contêiner. */
export function useSlidingMarker(
  containerRef: RefObject<HTMLElement | null>,
  markerRef: RefObject<HTMLElement | null>,
  activeKey: string
): void {
  const last = useRef<{ x: number; y: number; w: number; h: number } | null>(null)

  useLayoutEffect(() => {
    const container = containerRef.current
    const marker = markerRef.current
    if (!container || !marker) return

    const place = (animated: boolean): void => {
      const target = container.querySelector<HTMLElement>('[data-marker-active="true"]')
      if (!target) return
      const next = { x: target.offsetLeft, y: target.offsetTop, w: target.offsetWidth, h: target.offsetHeight }
      const prev = last.current
      if (prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h) return
      last.current = next
      marker.style.width = `${next.w}px`
      marker.style.height = `${next.h}px`
      marker.style.transform = `translate(${next.x}px, ${next.y}px)`
      if (!animated || !prev || prev.w === 0 || next.w === 0 || !motionAllowed()) return
      marker.getAnimations().forEach((animation) => animation.cancel())
      marker.animate(
        [
          { transform: `translate(${prev.x}px, ${prev.y}px) scale(${prev.w / next.w}, ${prev.h / next.h})` },
          { transform: `translate(${next.x}px, ${next.y}px) scale(1, 1)` }
        ],
        { duration: 300, easing: EASE_OUT }
      )
    }

    place(true)
    const observer = new ResizeObserver(() => place(false))
    observer.observe(container)
    return () => observer.disconnect()
  }, [containerRef, markerRef, activeKey])
}

/** Lista viva: linhas com data-flip deslizam para o novo lugar e linhas novas entram em cascata. */
export function useListMotion(listRef: RefObject<HTMLElement | null>, signature: string): void {
  const tops = useRef<Map<string, number>>(new Map())
  const lastSignature = useRef<string | null>(null)

  // Roda a cada render para medir; só anima quando a lista mudou de fato.
  useLayoutEffect(() => {
    const rows = Array.from(listRef.current?.children ?? []) as HTMLElement[]
    const next = new Map(rows.map((row) => [row.dataset.flip ?? '', row.offsetTop]))
    if (lastSignature.current !== signature && motionAllowed()) {
      let entering = 0
      for (const row of rows) {
        const key = row.dataset.flip ?? ''
        const before = tops.current.get(key)
        const now = next.get(key) ?? 0
        if (before === undefined) {
          row.animate(
            [
              { opacity: 0, transform: 'translateX(-14px)' },
              { opacity: 1, transform: 'translateX(0px)' }
            ],
            { duration: 320, delay: Math.min(entering++, 9) * 32, easing: EASE_OUT, fill: 'backwards' }
          )
        } else if (before !== now) {
          row.animate([{ transform: `translateY(${before - now}px)` }, { transform: 'translateY(0px)' }], {
            duration: 380,
            easing: EASE_OUT
          })
        }
      }
    }
    tops.current = next
    lastSignature.current = signature
  })
}

/** Luz do mouse na borda dos painéis: guarda a posição do cursor relativa a cada .gx-panel. */
export function usePanelLight(rootRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root || !motionAllowed()) return
    let frame = 0
    const onMove = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        root.querySelectorAll<HTMLElement>('.gx-panel').forEach((panel) => {
          const box = panel.getBoundingClientRect()
          panel.style.setProperty('--light-x', `${event.clientX - box.left}px`)
          panel.style.setProperty('--light-y', `${event.clientY - box.top}px`)
        })
      })
    }
    root.addEventListener('pointermove', onMove)
    return () => {
      cancelAnimationFrame(frame)
      root.removeEventListener('pointermove', onMove)
    }
  }, [rootRef])
}
