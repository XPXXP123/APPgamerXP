// Pareamento de uma Place via QR JSON ou URL + código de 6 dígitos.
import { useMemo, useState } from 'react'
import { CheckCircle2, Link2, Loader2, QrCode,RefreshCw, ShieldCheck, Wifi } from 'lucide-react'
import {
  checkHealth,
  createSavedPlace,
  normalizeBaseUrl,
  normalizePairingCode,
  pairWithPlace,
  parsePairingPayload,
  PlaceApiError
} from '../lib/placeClient'
import { placeStorage } from '../lib/storage'
import type {
  ParsedPairing,
  PlaceHealthResponse,
  SavedPlace
} from '../types/place'
import { errorMessage, formatDurationMs } from './format'
import {
  ErrorBox,
  INPUT_CLASS,
  LABEL_CLASS,
  ModalShell,
  PrimaryButton,
  SecondaryButton
} from './ui'

export interface PairPlaceModalProps {
  onClose: () => void
  onPaired: (place: SavedPlace) => void
  welcome?: boolean
  initialBaseUrl?: string
  revokedPlaceName?: string
}

type InputMode = 'qr' | 'manual'

function defaultDeviceName(): string {
  try {
    const ua = navigator.userAgent
    const android = /Android/.test(ua)
    return android ? 'GamerXP Android' : 'GamerXP Mobile'
  } catch {
    return 'GamerXP Mobile'
  }
}

export function PairPlaceModal({
  onClose,
  onPaired,
  welcome = false,
  initialBaseUrl = '',
  revokedPlaceName
}: PairPlaceModalProps) {
  const [mode, setMode] = useState<InputMode>(initialBaseUrl ? 'manual' : 'qr')
  const [qrText, setQrText] = useState('')
  const [baseUrl, setBaseUrl] = useState(initialBaseUrl)
  const [code, setCode] = useState('')
  const [placeName, setPlaceName] = useState('')
  const [deviceName, setDeviceName] = useState(defaultDeviceName)
  const [parsed, setParsed] = useState<ParsedPairing | null>(null)
  const [health, setHealth] = useState<PlaceHealthResponse | null>(null)
  const [testing, setTesting] = useState(false)
  const [pairing, setPairing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canPair = useMemo(
    () => baseUrl.trim() !== '' && code.trim() !== '' && deviceName.trim() !== '',
    [baseUrl, code, deviceName]
  )

  const parseQr = (): void => {
    setError(null)
    setHealth(null)
    try {
      const result = parsePairingPayload(qrText)
      setParsed(result)
      if (result.baseUrl) setBaseUrl(result.baseUrl)
      setCode(result.code)
      if (result.name) setPlaceName(result.name)
      setMode('manual')
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  const testConnection = async (): Promise<void> => {
    setError(null)
    setHealth(null)
    setTesting(true)
    try {
      const url = normalizeBaseUrl(baseUrl)
      const result = await checkHealth(url)
      setHealth(result)
      if (result.placeName && placeName.trim() === '') setPlaceName(result.placeName)
    } catch (cause) {
      if (cause instanceof PlaceApiError && cause.code === 'invalid_payload') setError(cause.message)
      else setError(errorMessage(cause))
    } finally {
      setTesting(false)
    }
  }

  const submitPair = async (): Promise<void> => {
    setError(null)
    setPairing(true)
    try {
      let activeParsed = parsed
      if (mode === 'qr' && qrText.trim() !== '') {
        activeParsed = parsePairingPayload(qrText)
        setParsed(activeParsed)
      }
      const url = normalizeBaseUrl(baseUrl)
      const finalCode = normalizePairingCode(code) || activeParsed?.code || ''
      if (finalCode === '') {
        throw new Error('Informe o código de pareamento exibido no PC.')
      }
      const result = await pairWithPlace(url, finalCode, deviceName)
      const created = createSavedPlace({
        pairing: result,
        baseUrl: url,
        payload: activeParsed,
        name: placeName.trim() || health?.placeName || undefined
      })
      // Re-pareamento substitui o token do mesmo placeId sem duplicar a Place.
      const existing = placeStorage.loadPlaces().find((item) => item.placeId === created.placeId)
      const saved: SavedPlace = existing ? { ...created, id: existing.id } : created
      placeStorage.upsertPlace(saved)
      placeStorage.setActivePlaceId(saved.id)
      onPaired(saved)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setPairing(false)
    }
  }

  return (
    <ModalShell
      title={welcome ? 'Bem-vindo ao GamerXP' : 'Parear nova Place'}
      subtitle={
        revokedPlaceName
          ? `Dispositivo revogado em ${revokedPlaceName} · gere um novo código no PC`
          : welcome
            ? 'Pareie o app ao PC do funcionário para acompanhar a loja em tempo real'
            : 'Escaneie o QR Code ou informe o endereço e o código da Place'
      }
      onClose={onClose}
      dismissible={!welcome}
    >
      <div className="space-y-4">
        {welcome ? (
          <div className="flex items-center gap-3 rounded-2xl border border-gx-cyan/30 bg-gx-cyan/5 p-3">
            <img
              src="./assets/brand/gamerxp-logo.png"
              alt="Logo GamerXP"
              className="h-12 w-12 rounded-xl border border-gx-cyan/30 bg-gx-panel p-1 shadow-neon"
            />
            <div>
              <p className="font-display text-base font-bold uppercase tracking-wider text-white">
                GamerXP <span className="text-gx-cyan">Mobile</span>
              </p>
              <p className="text-xs text-slate-400">
                Estações · Sessões · Agenda · Assinantes · Histórico
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-gx-line bg-gx-card p-1">
          <button
            type="button"
            onClick={() => setMode('qr')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'qr' ? 'bg-gx-cyan/15 text-gx-cyan' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <QrCode className="h-4 w-4" aria-hidden />
            Colar QR
          </button>
          <button
            type="button"
            onClick={() => setMode('manual')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'manual'
                ? 'bg-gx-cyan/15 text-gx-cyan'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Link2 className="h-4 w-4" aria-hidden />
            URL + Código
          </button>
        </div>

        {mode === 'qr' ? (
          <div className="space-y-2">
            <label className={LABEL_CLASS} htmlFor="pair-qr">
              Payload JSON do QR Code
            </label>
            <textarea
              id="pair-qr"
              rows={4}
              value={qrText}
              onChange={(event) => setQrText(event.target.value)}
              placeholder='{"v":1,"type":"gamerxp-pair","code":"123456","host":"100.84.12.7",...}'
              className={`${INPUT_CLASS} font-mono text-xs`}
            />
            <SecondaryButton onClick={parseQr} className="w-full" disabled={qrText.trim() === ''}>
              <QrCode className="h-4 w-4" aria-hidden />
              Interpretar QR
            </SecondaryButton>
            <p className="text-[11px] leading-relaxed text-slate-500">
              O QR está no painel da Place no PC. Ele nunca contém o token de acesso.
            </p>
          </div>
        ) : null}

        <div className="space-y-3">
          <div>
            <label className={LABEL_CLASS} htmlFor="pair-url">
              Endereço do servidor
            </label>
            <input
              id="pair-url"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              value={baseUrl}
              onChange={(event) => {
                setBaseUrl(event.target.value)
                setHealth(null)
              }}
              placeholder="http://192.168.0.12:4646 ou https://place.exemplo.com"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="pair-code">
              Código de pareamento (6 dígitos)
            </label>
            <input
              id="pair-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="000000"
              className={`${INPUT_CLASS} font-mono text-base tracking-[0.3em]`}
            />
            {parsed?.placeId ? (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-gx-cyan">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                QR reconhecido: {parsed.name ?? parsed.placeId}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="pair-name">
                Nome da Place (opcional)
              </label>
              <input
                id="pair-name"
                type="text"
                value={placeName}
                onChange={(event) => setPlaceName(event.target.value)}
                placeholder="GamerXP Centro"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="pair-device">
                Nome deste dispositivo
              </label>
              <input
                id="pair-device"
                type="text"
                value={deviceName}
                onChange={(event) => setDeviceName(event.target.value)}
                placeholder="GamerXP Mobile"
                className={INPUT_CLASS}
              />
            </div>
          </div>
        </div>

        {error ? <ErrorBox message={error} /> : null}

        {health ? (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-3 text-xs text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">{health.placeName} · v{health.version}</p>
              <p className="mt-0.5 text-emerald-300/80">
                Conectado · uptime {formatDurationMs(health.uptimeMs)} · ID {health.placeId}
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <SecondaryButton onClick={() => void testConnection()} disabled={baseUrl.trim() === '' || testing}>
            {testing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Wifi className="h-4 w-4" aria-hidden />
            )}
            Testar conexão
          </SecondaryButton>
          <PrimaryButton onClick={() => void submitPair()} disabled={!canPair || pairing}>
            {pairing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
            Parear e conectar
          </PrimaryButton>
        </div>
      </div>
    </ModalShell>
  )
}
