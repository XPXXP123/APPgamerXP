// Pareamento de uma Place via QR JSON ou URL + código de 6 dígitos.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDraft, useModal } from '../hooks/useModal'
import { CheckCircle2, Link2, Loader2, QrCode, RefreshCw, ShieldCheck, Wifi } from 'lucide-react'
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
  // Nome já conhecido (ex.: PC encontrado pela busca na rede).
  initialPlaceName?: string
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
  revokedPlaceName,
  initialPlaceName = ''
}: PairPlaceModalProps) {
  const { modal } = useModal()
  const target = modal?.kind === 'pair' ? modal.placeId ?? initialBaseUrl : initialBaseUrl
  const { values, update, clear } = useDraft(`pair:${target}`, () => ({
    mode: (initialBaseUrl ? 'manual' : 'qr') as InputMode,
    qrText: '',
    baseUrl: initialBaseUrl,
    code: '',
    placeName: initialPlaceName,
    deviceName: defaultDeviceName(),
    parsed: null as ParsedPairing | null
  }))
  const { mode, qrText, baseUrl, code, placeName, deviceName, parsed } = values
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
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
      update({
        parsed: result,
        baseUrl: result.baseUrl || baseUrl,
        code: result.code,
        placeName: result.name || placeName,
        mode: 'manual'
      })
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
      if (!active.current) return
      setHealth(result)
      if (result.placeName && placeName.trim() === '') update({ placeName: result.placeName })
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
        update({ parsed: activeParsed })
      }
      const url = normalizeBaseUrl(baseUrl)
      const finalCode = normalizePairingCode(code) || activeParsed?.code || ''
      if (finalCode === '') {
        throw new Error('Informe o código de pareamento exibido no PC.')
      }
      const result = await pairWithPlace(url, finalCode, deviceName)
      if (!active.current) return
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
      clear()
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
          <div className="gx-cut flex items-center gap-3 border border-brand-400/25 bg-brand-400/[0.05] p-3">
            <img
              src="./assets/brand/gamerxp-logo.png"
              alt="Logo GamerXP"
              className="h-12 w-12 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="font-display text-base font-bold uppercase tracking-wide text-ink-50">
                GamerXP <span className="text-brand-400">Mobile</span>
              </p>
              <p className="text-xs leading-relaxed text-ink-400">
                Estações · Sessões · Agenda · Assinantes · Histórico
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-1 rounded-control border border-ink-700 bg-ink-950/60 p-1">
          <button
            type="button"
            onClick={() => update({ mode: 'qr' })}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-control text-xs font-semibold transition-colors ${
              mode === 'qr' ? 'bg-brand-400/15 text-brand-300' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            <QrCode className="h-4 w-4" aria-hidden />
            Colar QR
          </button>
          <button
            type="button"
            onClick={() => update({ mode: 'manual' })}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-control text-xs font-semibold transition-colors ${
              mode === 'manual'
                ? 'bg-brand-400/15 text-brand-300'
                : 'text-ink-400 hover:text-ink-200'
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
              onChange={(event) => update({ qrText: event.target.value })}
              placeholder='{"v":1,"type":"gamerxp-pair","code":"123456","host":"100.84.12.7",...}'
              className={`${INPUT_CLASS} break-all py-2 text-xs`}
            />
            <SecondaryButton onClick={parseQr} className="w-full" disabled={qrText.trim() === ''}>
              <QrCode className="h-4 w-4" aria-hidden />
              Interpretar QR
            </SecondaryButton>
            <p className="text-xs leading-relaxed text-ink-500">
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
                update({ baseUrl: event.target.value })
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
              onChange={(event) => update({ code: event.target.value })}
              placeholder="000000"
              className={`${INPUT_CLASS} text-base tracking-[0.3em]`}
            />
            {parsed?.placeId ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-brand-300">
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
                onChange={(event) => update({ placeName: event.target.value })}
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
                onChange={(event) => update({ deviceName: event.target.value })}
                placeholder="GamerXP Mobile"
                className={INPUT_CLASS}
              />
            </div>
          </div>
        </div>

        {error ? <ErrorBox message={error} /> : null}

        {health ? (
          <div className="flex items-start gap-2 rounded-control border border-brand-400/40 bg-brand-400/[0.07] p-3 text-xs text-brand-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div className="min-w-0">
              <p className="truncate font-semibold">
                {health.placeName} · v{health.version}
              </p>
              <p className="mt-0.5 text-brand-300/80">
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
