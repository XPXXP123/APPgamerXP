// Laço de atualização periódica: sem sobreposição, pausa com a aba oculta e
// aborta a requisição em andamento ao parar.

export interface VisibilityTarget {
  readonly hidden: boolean
  addEventListener(type: 'visibilitychange', listener: () => void): void
  removeEventListener(type: 'visibilitychange', listener: () => void): void
}

export interface Poller {
  refresh(): void
  stop(): void
}

// `run` devolve false para encerrar o laço (ex.: recurso não suportado).
export function startPolling(
  run: (signal: AbortSignal) => Promise<boolean | void>,
  intervalMs: number,
  doc: VisibilityTarget | null = typeof document === 'undefined' ? null : document
): Poller {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | null = null
  let running = false
  let again = false

  const clear = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  const stop = (): void => {
    clear()
    controller.abort()
    doc?.removeEventListener('visibilitychange', onVisibility)
  }

  const tick = async (): Promise<void> => {
    clear()
    if (controller.signal.aborted || doc?.hidden) return
    if (running) {
      again = true
      return
    }
    running = true
    let keep: boolean | void = true
    try {
      keep = await run(controller.signal)
    } catch {
      // Quem chama trata os próprios erros; o laço continua.
    }
    running = false
    if (controller.signal.aborted) return
    if (keep === false) {
      stop()
      return
    }
    if (again) {
      again = false
      void tick()
    } else if (!doc?.hidden) {
      timer = setTimeout(() => void tick(), intervalMs)
    }
  }

  function onVisibility(): void {
    if (doc?.hidden) clear()
    else void tick()
  }

  doc?.addEventListener('visibilitychange', onVisibility)
  void tick()

  return { refresh: () => void tick(), stop }
}
