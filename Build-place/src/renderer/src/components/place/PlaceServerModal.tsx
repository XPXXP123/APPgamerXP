// Painel do servidor Multi-Place (F8.3): status, configuração, pareamento de
// dispositivos e revogação. Todo estado vem do main via IPC (`window.gamerxp`).
import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  CircleAlert,
  Copy,
  Loader2,
  Play,
  QrCode,
  RefreshCw,
  Square,
  Trash2,
  X
} from 'lucide-react'
import type {
  PairedDeviceInfo,
  PairingQrInfo,
  PlaceConfig,
  PlaceServerStatus
} from '@shared/place'
import { cn } from '../../lib/cn'

type PairingInfo = PairingQrInfo & { qrText: string }
type CopyState = 'idle' | 'copied' | 'failed'

export interface PlaceServerModalProps {
  onClose: () => void
}

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short'
})

function formatDateTime(ts: number | null): string {
  if (ts === null) return 'Nunca acessou'
  return dateTimeFormatter.format(new Date(ts))
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

// Código de 6 dígitos exibido em grupos (ex.: "123 456") para facilitar a
// digitação no app mobile.
function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
}

// Clipboard API nem sempre está disponível no renderer file://; fallback legado.
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Segue para o fallback abaixo.
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export default function PlaceServerModal({ onClose }: PlaceServerModalProps) {
  const api = typeof window === 'undefined' ? undefined : window.gamerxp

  const [config, setConfig] = useState<PlaceConfig | null>(null)
  const [status, setStatus] = useState<PlaceServerStatus | null>(null)
  const [devices, setDevices] = useState<PairedDeviceInfo[]>([])
  const [pairing, setPairing] = useState<PairingInfo | null>(null)
  const [now, setNow] = useState<number>(() => Date.now())

  const [placeName, setPlaceName] = useState('')
  const [port, setPort] = useState('4646')
  const [publicUrl, setPublicUrl] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [serverBusy, setServerBusy] = useState(false)
  const [saveBusy, setSaveBusy] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const [pairingBusy, setPairingBusy] = useState(false)
  const [devicesBusy, setDevicesBusy] = useState(false)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<CopyState>('idle')

  const applyConfig = useCallback((next: PlaceConfig): void => {
    setConfig(next)
    setPlaceName(next.name)
    setPort(String(next.port))
    setPublicUrl(next.publicUrl ?? '')
  }, [])

  const refreshDevices = useCallback(async (): Promise<void> => {
    if (!api) return
    setDevicesBusy(true)
    try {
      setDevices(await api.listPlaceDevices())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao listar dispositivos.')
    } finally {
      setDevicesBusy(false)
    }
  }, [api])

  // Carga inicial + assinatura do status push (sidebar/modal sempre coerentes).
  useEffect(() => {
    if (!api) {
      setError('API local indisponível — abra o app pelo Electron.')
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    Promise.allSettled([
      api.getPlaceConfig(),
      api.getPlaceServerStatus(),
      api.listPlaceDevices()
    ]).then(([configRes, statusRes, devicesRes]) => {
      if (cancelled) return
      if (configRes.status === 'fulfilled') applyConfig(configRes.value)
      if (statusRes.status === 'fulfilled') setStatus(statusRes.value)
      if (devicesRes.status === 'fulfilled') setDevices(devicesRes.value)
      if (
        configRes.status === 'rejected' ||
        statusRes.status === 'rejected' ||
        devicesRes.status === 'rejected'
      ) {
        setError('Alguns dados do servidor não puderam ser carregados.')
      }
      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [api, applyConfig])

  useEffect(() => {
    if (!api) return
    return api.onPlaceServerStatus((next) => setStatus(next))
  }, [api])

  // ESC fecha o modal.
  useEffect(() => {
    function handleKey(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  // Timer de expiração do código de pareamento (1 s enquanto houver código).
  useEffect(() => {
    if (!pairing) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [pairing])

  async function handleSaveConfig(): Promise<void> {
    if (!api) return
    const parsedPort = Number(port)
    if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
      setError('Porta inválida (use entre 1024 e 65535).')
      return
    }
    const trimmedName = placeName.trim()
    if (!trimmedName) {
      setError('Informe o nome do Place.')
      return
    }

    setSaveBusy(true)
    setError(null)
    try {
      const next = await api.updatePlaceConfig({
        name: trimmedName,
        port: parsedPort,
        publicUrl: publicUrl.trim() ? publicUrl.trim() : null
      })
      applyConfig(next)
      setSavedFlash(true)
      window.setTimeout(() => setSavedFlash(false), 1800)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar a configuração.')
    } finally {
      setSaveBusy(false)
    }
  }

  async function handleToggleServer(): Promise<void> {
    if (!api || !status) return
    setServerBusy(true)
    setError(null)
    try {
      const next = status.running ? await api.stopPlaceServer() : await api.startPlaceServer()
      setStatus(next)
      if (next.error) setError(next.error)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao alterar o servidor.')
    } finally {
      setServerBusy(false)
    }
  }

  async function handleGeneratePairing(): Promise<void> {
    if (!api) return
    setPairingBusy(true)
    setError(null)
    setCopyState('idle')
    try {
      setPairing(await api.createPlacePairing())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao gerar o código de pareamento.')
    } finally {
      setPairingBusy(false)
    }
  }

  async function handleCopyPayload(): Promise<void> {
    if (!pairing) return
    const ok = await copyToClipboard(pairing.qrText)
    setCopyState(ok ? 'copied' : 'failed')
  }

  async function handleRevoke(tokenId: string): Promise<void> {
    if (!api) return
    setRevokingId(tokenId)
    setError(null)
    try {
      const revoked = await api.revokePlaceDevice(tokenId)
      if (!revoked) setError('Dispositivo não encontrado ou já revogado.')
      setDevices(await api.listPlaceDevices())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao revogar o dispositivo.')
    } finally {
      setRevokingId(null)
    }
  }

  const running = status?.running ?? false
  // Parado: mostra a porta configurada (a do próximo bind); rodando: a porta ativa.
  const activePort = running
    ? (status?.port ?? config?.port ?? 4646)
    : (config?.port ?? status?.port ?? 4646)
  const localUrl = `http://127.0.0.1:${activePort}`
  const pairingExpiresInMs = pairing ? pairing.expiresAt - now : 0
  const pairingExpired = pairing !== null && pairingExpiresInMs <= 0

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/85 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="gx-ui gx-panel flex max-h-[92vh] w-full max-w-2xl flex-col border-ink-700 bg-ink-900 @container"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="place-server-title"
      >
        <div className="flex items-start gap-3 border-b border-ink-800 py-4 pl-4 pr-3 @md:pl-6 @md:pr-4">
          <div className="min-w-0 flex-1">
            <h2 id="place-server-title" className="gx-title">
              Servidor Multi-Place
            </h2>
            <p className="mt-0.5 text-sm text-ink-400">
              Micro-servidor HTTP/SSE da LAN e pareamento de dispositivos móveis.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="gx-btn gx-btn-ghost w-9 px-0">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 divide-y divide-ink-800 overflow-y-auto px-4 @md:px-6">
          {error && (
            <p role="alert" className="flex items-center gap-2 py-3 text-sm text-rose-200">
              <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-rose-300" /> {error}
            </p>
          )}

          {loading && (
            <p className="flex items-center gap-2 py-3 text-sm text-ink-300">
              <Loader2 size={16} aria-hidden="true" className="animate-spin" /> Carregando configuração do servidor...
            </p>
          )}

          {/* Status + toggle --------------------------------------------------- */}
          <section aria-label="Status do servidor" className="py-5">
            <div className="flex flex-wrap items-center gap-4">
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'flex items-center gap-2.5 font-display text-2xl font-bold leading-tight',
                    running ? 'text-brand-300' : 'text-ink-300'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn('h-2.5 w-2.5 shrink-0 rounded-full', running ? 'bg-brand-400' : 'bg-ink-500')}
                  />
                  {running ? 'Rodando' : 'Parado'}
                </p>
                <p className="mt-1 text-sm text-ink-300">
                  {localUrl}
                  <span className="ml-3 text-ink-400">{status?.clientsCount ?? 0} cliente(s) SSE</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleServer()}
                disabled={serverBusy || loading || !status}
                className={cn('gx-btn min-h-10', running ? 'gx-btn-danger' : 'gx-btn-primary')}
              >
                {serverBusy ? (
                  <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                ) : running ? (
                  <Square size={16} aria-hidden="true" />
                ) : (
                  <Play size={16} aria-hidden="true" />
                )}
                {running ? 'Parar Servidor' : 'Iniciar Servidor'}
              </button>
            </div>
            {status?.error && <p className="mt-3 text-sm text-amber-200">{status.error}</p>}
          </section>

          {/* Pareamento -------------------------------------------------------- */}
          <section className="py-5">
            <div className="flex flex-wrap items-start gap-4">
              <div className="min-w-0 flex-1 basis-full @md:basis-72">
                <h3 className="text-base font-semibold text-ink-50">Parear Novo Dispositivo</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-400">
                  Gere um código de uso único (5 min) e digite-o no app do gestor, ou copie o payload JSON para
                  pareamento manual/QR.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleGeneratePairing()}
                disabled={pairingBusy || loading}
                className={cn('gx-btn min-h-10', running && !pairing && 'gx-btn-primary')}
              >
                {pairingBusy ? (
                  <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                ) : (
                  <QrCode size={16} aria-hidden="true" />
                )}
                {pairing ? 'Gerar Novo Código' : 'Gerar Código de Pareamento'}
              </button>
            </div>

            {pairing && (
              <div className="mt-5">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm text-ink-400">Código de pareamento</p>
                    <p
                      className={cn(
                        'gx-clock mt-2 text-5xl tracking-widest',
                        pairingExpired ? 'text-ink-500 line-through' : 'text-brand-300'
                      )}
                    >
                      {formatCode(pairing.code)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-ink-400">Expira em</p>
                    <p className={cn('gx-clock mt-2 text-2xl', pairingExpired ? 'text-rose-300' : 'text-ink-100')}>
                      {pairingExpired ? 'Expirado' : formatCountdown(pairingExpiresInMs)}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleCopyPayload()}
                    disabled={pairingExpired}
                    className="gx-btn"
                  >
                    {copyState === 'copied' ? (
                      <Check size={16} aria-hidden="true" className="text-brand-300" />
                    ) : (
                      <Copy size={16} aria-hidden="true" />
                    )}
                    {copyState === 'copied' ? 'Payload copiado' : 'Copiar payload (JSON)'}
                  </button>
                  <span className="text-sm text-ink-300">
                    Host: {pairing.payload.host}:{pairing.payload.port}
                  </span>
                </div>
                <pre className="mt-3 max-h-20 overflow-auto whitespace-pre-wrap break-all rounded-control bg-ink-950 p-3 font-body text-xs leading-relaxed text-ink-300">
                  {pairing.qrText}
                </pre>
                {copyState === 'failed' && (
                  <p role="alert" className="mt-2 text-sm text-rose-200">
                    Não foi possível copiar automaticamente. Selecione o JSON acima manualmente.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Dispositivos ------------------------------------------------------ */}
          <section className="py-5">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-ink-50">Dispositivos Pareados</h3>
              <span className="text-base tabular-nums text-ink-400">{devices.length}</span>
              <button
                type="button"
                onClick={() => void refreshDevices()}
                disabled={devicesBusy}
                className="gx-btn gx-btn-ghost ml-auto @md:-mr-3.5"
              >
                <RefreshCw size={16} aria-hidden="true" className={devicesBusy ? 'animate-spin' : undefined} />
                Atualizar
              </button>
            </div>

            {devices.length === 0 ? (
              <p className="mt-2 text-sm text-ink-300">
                Nenhum dispositivo pareado ainda. Gere um código acima para conectar o primeiro.
              </p>
            ) : (
              <ul className="mt-1 divide-y divide-ink-800">
                {devices.map((device) => (
                  <li key={device.tokenId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p title={device.deviceName} className="truncate text-sm font-medium text-ink-100">
                        {device.deviceName}
                      </p>
                      <p className="text-xs text-ink-400">
                        Pareado em {formatDateTime(device.createdAt)} · Último acesso:{' '}
                        {formatDateTime(device.lastSeenAt)}
                      </p>
                    </div>
                    <span className="gx-badge shrink-0">
                      {device.scopes.length > 0 ? device.scopes.join(', ') : 'read'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRevoke(device.tokenId)}
                      disabled={revokingId !== null}
                      className="gx-btn gx-btn-ghost shrink-0 text-rose-300 @md:-mr-3.5"
                    >
                      {revokingId === device.tokenId ? (
                        <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                      ) : (
                        <Trash2 size={16} aria-hidden="true" />
                      )}
                      Revogar
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Configuração (avançado) -------------------------------------------- */}
          <section className="py-5">
            <h3 className="text-base font-semibold text-ink-50">Configuração do Place</h3>
            <div className="mt-3 grid gap-3 @md:grid-cols-[1fr_140px]">
              <label className="block min-w-0">
                <span className="mb-1 block text-sm text-ink-300">Nome do Place</span>
                <input
                  type="text"
                  value={placeName}
                  onChange={(event) => setPlaceName(event.target.value)}
                  placeholder="GamerXP Centro"
                  className="gx-field"
                />
              </label>
              <label className="block min-w-0">
                <span className="mb-1 block text-sm text-ink-300">Porta</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={port}
                  onChange={(event) => setPort(event.target.value)}
                  className="gx-field tabular-nums"
                />
              </label>
            </div>
            <label className="mt-3 block">
              <span className="mb-1 block text-sm text-ink-300">URL pública (Tailscale / Cloudflare Tunnel)</span>
              <input
                type="text"
                value={publicUrl}
                onChange={(event) => setPublicUrl(event.target.value)}
                placeholder="https://gamerxp.tailnet-xxxx.ts.net"
                className="gx-field"
              />
            </label>
            {config && (config.tailscaleHost !== null || config.lanHosts.length > 0) && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {config.tailscaleHost && <span className="gx-badge">Tailscale · {config.tailscaleHost}</span>}
                {config.lanHosts.map((host) => (
                  <span key={host} className="gx-badge">
                    LAN · {host}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                disabled={saveBusy || loading}
                className="gx-btn"
              >
                {saveBusy ? (
                  <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                ) : (
                  <Check size={16} aria-hidden="true" />
                )}
                {savedFlash ? 'Configuração salva' : 'Salvar Configuração'}
              </button>
              <span className="text-xs text-ink-400">Alterar a porta com o servidor ativo reinicia o bind.</span>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-ink-800 px-4 py-3 @md:px-6">
          <span className="text-xs text-ink-400">ESC para fechar</span>
          <button type="button" onClick={onClose} className="gx-btn ml-auto">
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
