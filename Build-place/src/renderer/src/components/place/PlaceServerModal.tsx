// Painel do servidor Multi-Place (F8.3): status, configuração, pareamento de
// dispositivos e revogação. Todo estado vem do main via IPC (`window.gamerxp`).
import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  CircleAlert,
  Clock,
  Copy,
  KeyRound,
  Loader2,
  Play,
  QrCode,
  RefreshCw,
  Server,
  Smartphone,
  Square,
  Trash2,
  Wifi,
  WifiOff,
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

const inputClass =
  'w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-emerald-500/50'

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="gx-panel flex max-h-[92vh] w-full max-w-3xl flex-col border-emerald-500/20"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Servidor Multi-Place"
      >
        <div className="flex items-start gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300">
            <Server size={19} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-emerald-200">Servidor Multi-Place</h2>
            <p className="text-xs text-slate-500">
              Micro-servidor HTTP/SSE da LAN e pareamento de dispositivos móveis.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="shrink-0 rounded-md p-1.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {error && (
            <p className="flex items-center gap-1.5 rounded-md border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs text-rose-300">
              <CircleAlert size={13} className="shrink-0" /> {error}
            </p>
          )}

          {loading && (
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 size={13} className="animate-spin" /> Carregando configuração do servidor...
            </p>
          )}

          {/* Status + toggle --------------------------------------------------- */}
          <section className="gx-card border-slate-800">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold',
                  running
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-700 bg-slate-800/70 text-slate-400'
                )}
              >
                {running ? <Wifi size={12} /> : <WifiOff size={12} />}
                {running ? 'Rodando' : 'Parado'}
              </span>
              <span className="font-mono text-xs text-slate-400">{localUrl}</span>
              <span className="text-[11px] text-slate-500">
                {status?.clientsCount ?? 0} cliente(s) SSE
              </span>
              <button
                type="button"
                onClick={() => void handleToggleServer()}
                disabled={serverBusy || loading || !status}
                className={cn(
                  'ml-auto inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                  running
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                )}
              >
                {serverBusy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : running ? (
                  <Square size={14} />
                ) : (
                  <Play size={14} />
                )}
                {running ? 'Parar Servidor' : 'Iniciar Servidor'}
              </button>
            </div>
            {status?.error && (
              <p className="mt-3 rounded-md border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-200/90">
                {status.error}
              </p>
            )}
          </section>

          {/* Configuração ------------------------------------------------------ */}
          <section className="gx-card border-slate-800">
            <p className="gx-section-title mb-3">Configuração do Place</p>
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <label className="block min-w-0">
                <span className="mb-1 block text-[10px] text-slate-500">Nome do Place</span>
                <input
                  type="text"
                  value={placeName}
                  onChange={(event) => setPlaceName(event.target.value)}
                  placeholder="GamerXP Centro"
                  className={inputClass}
                />
              </label>
              <label className="block min-w-0">
                <span className="mb-1 block text-[10px] text-slate-500">Porta</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={port}
                  onChange={(event) => setPort(event.target.value)}
                  className={cn(inputClass, 'tabular-nums')}
                />
              </label>
            </div>
            <label className="mt-3 block">
              <span className="mb-1 block text-[10px] text-slate-500">
                URL pública (Tailscale / Cloudflare Tunnel)
              </span>
              <input
                type="text"
                value={publicUrl}
                onChange={(event) => setPublicUrl(event.target.value)}
                placeholder="https://gamerxp.tailnet-xxxx.ts.net"
                className={inputClass}
              />
            </label>
            {config && (config.tailscaleHost !== null || config.lanHosts.length > 0) && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {config.tailscaleHost && (
                  <span className="gx-badge">Tailscale · {config.tailscaleHost}</span>
                )}
                {config.lanHosts.map((host) => (
                  <span key={host} className="gx-badge">
                    LAN · {host}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                disabled={saveBusy || loading}
                className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800/60 px-4 py-2 text-xs font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saveBusy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                {savedFlash ? 'Configuração salva' : 'Salvar Configuração'}
              </button>
              <span className="text-[10px] text-slate-600">
                Alterar a porta com o servidor ativo reinicia o bind.
              </span>
            </div>
          </section>

          {/* Pareamento -------------------------------------------------------- */}
          <section className="gx-card border-slate-800">
            <div className="flex items-center gap-2">
              <KeyRound size={14} className="text-emerald-400" />
              <p className="text-xs font-semibold text-slate-200">Parear Novo Dispositivo</p>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Gere um código de uso único (5 min) e digite-o no app do gestor, ou copie o payload
              JSON para pareamento manual/QR.
            </p>
            <button
              type="button"
              onClick={() => void handleGeneratePairing()}
              disabled={pairingBusy || loading}
              className="mt-3 inline-flex items-center gap-2 rounded-md bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-500/30 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pairingBusy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <QrCode size={14} />
              )}
              {pairing ? 'Gerar Novo Código' : 'Gerar Código de Pareamento'}
            </button>

            {pairing && (
              <div className="mt-4 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="gx-section-title">Código de pareamento</p>
                    <p className="mt-1 font-mono text-3xl font-bold tracking-[0.25em] text-emerald-300">
                      {formatCode(pairing.code)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="gx-section-title">Expira em</p>
                    <p
                      className={cn(
                        'mt-1 flex items-center justify-end gap-1 font-mono text-sm tabular-nums',
                        pairingExpired ? 'text-rose-300' : 'text-slate-200'
                      )}
                    >
                      <Clock size={13} />
                      {pairingExpired ? 'Expirado' : formatCountdown(pairingExpiresInMs)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPayload()}
                    disabled={pairingExpired}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
                      copyState === 'copied'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600'
                    )}
                  >
                    {copyState === 'copied' ? <Check size={12} /> : <Copy size={12} />}
                    {copyState === 'copied' ? 'Payload copiado' : 'Copiar payload (JSON)'}
                  </button>
                  <span className="text-[11px] text-slate-500">
                    Host: {pairing.payload.host}:{pairing.payload.port}
                  </span>
                </div>
                <pre className="mt-3 max-h-24 overflow-auto rounded-md border border-slate-800 bg-slate-950/60 p-2 text-[10px] leading-relaxed text-slate-400">
                  {pairing.qrText}
                </pre>
                {copyState === 'failed' && (
                  <p className="mt-2 text-[11px] text-rose-300">
                    Não foi possível copiar automaticamente. Selecione o JSON acima manualmente.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Dispositivos ------------------------------------------------------ */}
          <section className="gx-card border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <Smartphone size={14} className="text-emerald-400" />
              <p className="text-xs font-semibold text-slate-200">Dispositivos Pareados</p>
              <span className="gx-badge">{devices.length}</span>
              <button
                type="button"
                onClick={() => void refreshDevices()}
                disabled={devicesBusy}
                className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-slate-400 transition hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
              >
                <RefreshCw size={12} className={devicesBusy ? 'animate-spin' : undefined} />
                Atualizar
              </button>
            </div>

            {devices.length === 0 ? (
              <p className="mt-3 rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-4 text-center text-[11px] text-slate-500">
                Nenhum dispositivo pareado ainda.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-900/40">
                {devices.map((device) => (
                  <li key={device.tokenId} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-800 text-slate-400">
                      <Smartphone size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-200">
                        {device.deviceName}
                      </p>
                      <p className="truncate text-[10px] text-slate-500">
                        Pareado em {formatDateTime(device.createdAt)} · Último acesso:{' '}
                        {formatDateTime(device.lastSeenAt)}
                      </p>
                    </div>
                    <span className="gx-badge border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                      {device.scopes.length > 0 ? device.scopes.join(', ') : 'read'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRevoke(device.tokenId)}
                      disabled={revokingId !== null}
                      className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {revokingId === device.tokenId ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Trash2 size={12} />
                      )}
                      Revogar
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-5 py-3">
          <span className="hidden text-[11px] text-slate-500 sm:block">ESC para fechar</span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md border border-slate-700 bg-slate-800/60 px-4 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-600"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
