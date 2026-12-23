// Log do PC e deste celular. Com a lista rolada, entradas novas esperam num aviso
// em vez de empurrar o que está sendo lido.
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Check, ChevronLeft, Copy } from 'lucide-react'
import { useAppLog } from '../hooks/useAppLog'
import { usePlaceLogs } from '../hooks/usePlaceLogs'
import type { PlaceLogLevel, SavedPlace } from '../types/place'
import { SecondaryButton } from './ui'

export interface LogsViewProps {
  place: SavedPlace
  onBack: () => void
}

interface LogRow {
  id: number
  at: number
  level: PlaceLogLevel
  scope: string
  message: string
  data?: Record<string, string | number | boolean | null>
}

type Source = 'pc' | 'app'
type Filter = 'all' | 'warn' | 'error'

const SOURCES: Array<[Source, string]> = [
  ['pc', 'PC'],
  ['app', 'Este celular']
]
const FILTERS: Array<[Filter, string]> = [
  ['all', 'Tudo'],
  ['warn', 'Avisos'],
  ['error', 'Erros']
]
const LEVELS: Record<PlaceLogLevel, { label: string; tone: string }> = {
  debug: { label: 'Detalhe', tone: 'text-ink-400' },
  info: { label: 'Info', tone: 'text-brand-300' },
  warn: { label: 'Aviso', tone: 'text-amber-300' },
  error: { label: 'Erro', tone: 'text-rose-300' }
}
// Rolagem (px) a partir da qual a lista deixa de receber entradas na tela.
const FREEZE_AFTER_PX = 120

const rowKey = (row: LogRow): string => `${row.at}-${row.id}`

function time(at: number): string {
  return new Date(at).toLocaleTimeString('pt-BR')
}

function toText(row: LogRow): string {
  const data = row.data ? ` ${JSON.stringify(row.data)}` : ''
  return `${new Date(row.at).toLocaleString('pt-BR')} [${row.level}] ${row.scope}: ${row.message}${data}`
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Sem contexto seguro (PWA em http na rede local) não há Clipboard API.
    const area = document.createElement('textarea')
    area.value = text
    document.body.appendChild(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    return copied
  }
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string
  options: Array<[T, string]>
  value: T
  onChange: (next: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex border-b border-ink-700/70">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`min-h-11 flex-1 border-b-2 text-sm font-semibold transition duration-150 ease-gx active:scale-95 ${
            value === key ? 'border-brand-400 text-brand-300' : 'border-transparent text-ink-400'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function LogsView({ place, onBack }: LogsViewProps) {
  const [source, setSource] = useState<Source>('pc')
  const [filter, setFilter] = useState<Filter>('all')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [frozen, setFrozen] = useState<LogRow[] | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'failed'>('idle')

  const pc = usePlaceLogs(place, source === 'pc')
  const appEntries = useAppLog()
  const live: LogRow[] = source === 'pc' ? pc.entries : appEntries
  const liveRef = useRef(live)
  liveRef.current = live

  useEffect(() => {
    const onScroll = (): void => {
      if (window.scrollY > FREEZE_AFTER_PX) setFrozen((current) => current ?? liveRef.current)
      else setFrozen(null)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (copyState === 'idle') return
    const timer = setTimeout(() => setCopyState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [copyState])

  const matches = (row: LogRow): boolean =>
    filter === 'all' || row.level === 'error' || (filter === 'warn' && row.level === 'warn')
  const rows = (frozen ?? live).filter(matches)
  const shown = new Set((frozen ?? []).map(rowKey))
  const pending = frozen ? live.filter((row) => matches(row) && !shown.has(rowKey(row))).length : 0

  const changeSource = (next: Source): void => {
    setSource(next)
    setFrozen(null)
    setOpenKey(null)
    window.scrollTo(0, 0)
  }

  const copy = async (): Promise<void> => {
    setCopyState((await copyText(rows.map(toText).join('\n'))) ? 'done' : 'failed')
  }

  return (
    <div className="gx-enter flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <SecondaryButton onClick={onBack} className="active:scale-95">
          <ChevronLeft className="h-4 w-4" aria-hidden />
          PC
        </SecondaryButton>
        <h2 className="gx-title flex-1 text-lg">Log</h2>
        <SecondaryButton onClick={() => void copy()} disabled={rows.length === 0} className="active:scale-95">
          {copyState === 'done' ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          <span aria-live="polite">
            {copyState === 'done' ? 'Copiado' : copyState === 'failed' ? 'Não copiou' : 'Copiar log'}
          </span>
        </SecondaryButton>
      </div>

      <Segmented label="Origem do log" options={SOURCES} value={source} onChange={changeSource} />
      <Segmented label="Filtro de nível" options={FILTERS} value={filter} onChange={setFilter} />

      {source === 'pc' && pc.status === 'unsupported' ? (
        <p className="text-sm text-amber-200">Atualize o GamerXP neste PC para ver o log.</p>
      ) : null}
      {source === 'pc' && pc.status === 'error' ? (
        <p className="text-sm text-amber-200">
          Sem resposta do PC.{pc.entries.length > 0 ? ' Mostrando o que já tinha chegado.' : ''}
        </p>
      ) : null}

      {pending > 0 ? (
        <button
          type="button"
          onClick={() => {
            setFrozen(null)
            window.scrollTo(0, 0)
          }}
          className="gx-btn-primary fixed bottom-20 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap"
        >
          <ArrowUp className="h-4 w-4" aria-hidden />
          {pending} nova{pending === 1 ? '' : 's'}
        </button>
      ) : null}

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-400">
          {source === 'pc' && pc.status === 'loading' ? 'Carregando o log…' : 'Nada para mostrar neste filtro.'}
        </p>
      ) : (
        <ul className="divide-y divide-ink-700/50">
          {rows.map((row) => {
            const key = rowKey(row)
            const open = openKey === key
            const level = LEVELS[row.level]
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenKey(open ? null : key)}
                  className="block min-h-11 w-full py-2 text-left active:bg-ink-900"
                >
                  <span className="flex gap-2 text-xs text-ink-400">
                    <span className="tabular-nums">{time(row.at)}</span>
                    <span className={`font-bold ${level.tone}`}>{level.label}</span>
                    <span className="truncate">{row.scope}</span>
                  </span>
                  <span className={`block break-words text-sm text-ink-100 ${open ? '' : 'line-clamp-2'}`}>
                    {row.message}
                  </span>
                </button>
                {open ? (
                  <dl className="pb-3 text-xs text-ink-300">
                    <div>
                      <dt className="sr-only">Data</dt>
                      <dd>{new Date(row.at).toLocaleString('pt-BR')}</dd>
                    </div>
                    {Object.entries(row.data ?? {}).map(([name, value]) => (
                      <div key={name} className="flex gap-2">
                        <dt className="text-ink-400">{name}:</dt>
                        <dd className="min-w-0 break-all">{String(value)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
