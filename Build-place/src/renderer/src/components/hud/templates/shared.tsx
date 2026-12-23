import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { readHudTypographyExtra, resolveHudTypography } from '@shared/hudFonts'
import type { GameTemplateId, HudTeam, RoundHistoryEntry, SeriesFormat } from '@shared/types'
import { cn } from '../../../lib/cn'

// ---------------------------------------------------------------------------
// Escala tipográfica e constantes compartilhadas
// ---------------------------------------------------------------------------

/** Escala tipográfica em cqw: o palco escala como um vídeo 16:9 em qualquer container. */
export const FONT = {
  title: 'clamp(9px, 2.1cqw, 30px)',
  team: 'clamp(13px, 4.2cqw, 66px)',
  score: 'clamp(24px, 8.6cqw, 138px)',
  clock: 'clamp(14px, 4.6cqw, 74px)',
  label: 'clamp(7px, 1.35cqw, 18px)',
  micro: 'clamp(6px, 1.05cqw, 13px)',
  roundLabel: 'clamp(7px, 1.25cqw, 16px)',
  tag: 'clamp(9px, 2cqw, 28px)'
} as const

export const TEAM_NAME_CLASS = 'line-clamp-2 break-words leading-[1.06] tracking-tight'
export const TITLE_TEXT_CLASS = 'line-clamp-1 break-words leading-tight'

function clampTextScale(textScale: number): number {
  if (typeof textScale !== 'number' || !Number.isFinite(textScale)) return 1
  return Math.min(1.4, Math.max(0.65, textScale))
}

export function getHudTextScale(extra?: Record<string, unknown> | null): number {
  return readHudTypographyExtra(extra).textScale / 100
}

export function scaledTeamFontSize(text: string, baseCqw = 4.2, textScale = 1): string {
  const len = (text || '').trim().length
  const factor =
    len <= 8
      ? 1.0
      : len <= 14
        ? 0.86
        : len <= 20
          ? 0.72
          : len <= 28
            ? 0.6
            : len <= 38
              ? 0.5
              : 0.42
  const safeScale = clampTextScale(textScale)
  const cqw = Number((baseCqw * factor * safeScale).toFixed(2))
  const minPx = Math.max(8, Math.round(baseCqw * 2.6 * factor * Math.min(safeScale, 1.15)))
  const maxPx = Math.max(minPx, Math.round(baseCqw * 16.5 * factor * safeScale))
  return `clamp(${minPx}px, ${cqw}cqw, ${maxPx}px)`
}

export function scaledTitleFontSize(text: string, baseCqw = 2.0, textScale = 1): string {
  const len = (text || '').trim().length
  const factor = len <= 18 ? 1.0 : len <= 30 ? 0.86 : len <= 44 ? 0.74 : 0.64
  const safeScale = clampTextScale(textScale)
  const cqw = Number((baseCqw * factor * safeScale).toFixed(2))
  const minPx = Math.max(7, Math.round(baseCqw * 4 * factor * Math.min(safeScale, 1.15)))
  const maxPx = Math.max(minPx, Math.round(baseCqw * 15 * factor * safeScale))
  return `clamp(${minPx}px, ${cqw}cqw, ${maxPx}px)`
}

export function scaledScoreFontSize(score: number | string, baseCqw = 8.4, textScale = 1): string {
  const len = String(score ?? '0').length
  const factor = len <= 2 ? 1.0 : len === 3 ? 0.78 : len === 4 ? 0.62 : 0.48
  const safeScale = clampTextScale(textScale)
  const cqw = Number((baseCqw * factor * safeScale).toFixed(2))
  const minPx = Math.max(14, Math.round(baseCqw * 2.8 * factor * Math.min(safeScale, 1.15)))
  const maxPx = Math.max(minPx, Math.round(baseCqw * 16.5 * factor * safeScale))
  return `clamp(${minPx}px, ${cqw}cqw, ${maxPx}px)`
}

export const SERIES_TARGETS: Record<SeriesFormat, number> = {
  BO1: 1,
  BO3: 2,
  BO5: 3,
  FT2: 2,
  FT3: 3
}

export function formatClock(totalSeconds: number): string {
  if (typeof totalSeconds !== 'number' || !Number.isFinite(totalSeconds)) {
    return '00:00'
  }
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Moldura 16:9
// ---------------------------------------------------------------------------

export interface StageFrameProps {
  compact?: boolean
  className?: string
  background?: ReactNode
  children: ReactNode
  footerText?: string
  templateId?: GameTemplateId
  extra?: Record<string, unknown>
}

export function StageFrame({
  compact = false,
  className,
  background,
  children,
  footerText = 'GamerXP Arena',
  templateId,
  extra
}: StageFrameProps) {
  const typo = resolveHudTypography(templateId ?? 'generic', extra)

  return (
    <div
      className={cn(
        'relative aspect-video w-full overflow-hidden bg-slate-950 text-white shadow-2xl shadow-black ring-1 ring-white/10',
        className
      )}
      style={
        {
          containerType: 'inline-size',
          '--hud-font-display': typo.displayFamily,
          '--hud-font-ui': typo.uiFamily,
          fontFamily: typo.uiFamily
        } as CSSProperties
      }
    >
      {background}

      <div className="relative flex h-full w-full flex-col">
        {children}

        {!compact && (
          <footer
            className="flex shrink-0 items-center justify-end gap-[0.5cqw] border-t border-white/10 bg-black/40 px-[3cqw] py-[0.7cqw] font-semibold uppercase tracking-[0.18em] text-slate-500"
            style={{ fontSize: FONT.micro }}
          >
            <span className="h-[0.7cqw] w-[0.7cqw] rounded-full bg-emerald-500" />
            {footerText}
          </footer>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Logo / badge de time
// ---------------------------------------------------------------------------

export interface TeamBadgeLogoProps {
  team: HudTeam
  sizeClass?: string
  className?: string
}

export function TeamBadgeLogo({
  team,
  sizeClass = 'h-[4.4cqw] w-[4.4cqw]',
  className
}: TeamBadgeLogoProps) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [team.logoUrl])

  if (team.logoUrl && !failed) {
    return (
      <img
        src={team.logoUrl}
        alt={team.name}
        draggable={false}
        onError={() => setFailed(true)}
        className={cn(sizeClass, 'shrink-0 object-contain', className)}
      />
    )
  }

  return (
    <span
      className={cn(
        sizeClass,
        'flex shrink-0 items-center justify-center rounded-[0.6cqw] border-2 bg-white/5 font-black tracking-tighter text-white',
        className
      )}
      style={{ fontSize: FONT.tag, borderColor: team.color }}
      title={team.name}
    >
      {(team.tag || team.name || '?').slice(0, 4).toUpperCase()}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Marcadores de série (pips)
// ---------------------------------------------------------------------------

export interface SeriesPipsProps {
  seriesScore: number
  seriesFormat: SeriesFormat
  color: string
  mirror?: boolean
  sizeClass?: string
}

export function SeriesPips({
  seriesScore,
  seriesFormat,
  color,
  mirror = false,
  sizeClass = 'h-[1.5cqw] w-[1.5cqw]'
}: SeriesPipsProps) {
  const target = SERIES_TARGETS[seriesFormat] ?? 1
  const safeScore =
    typeof seriesScore === 'number' && Number.isFinite(seriesScore) ? Math.floor(seriesScore) : 0
  const filled = Math.max(0, Math.min(safeScore, target))

  return (
    <div className={cn('flex shrink-0 items-center gap-[0.55cqw]', mirror && 'flex-row-reverse')}>
      {Array.from({ length: target }, (_, index) => (
        <span
          key={index}
          className={cn(sizeClass, 'block rounded-full ring-1 ring-white/30')}
          style={{
            backgroundColor: index < filled ? color : 'rgba(255,255,255,0.10)'
          }}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Slot de histórico de round (interativo quando onClick é fornecido)
// ---------------------------------------------------------------------------

export interface RoundSlotButtonProps {
  round: RoundHistoryEntry
  team: HudTeam
  iconSrc: string
  iconAlt?: string
  selected?: boolean
  onClick?: (roundNumber: number) => void
}

export function RoundSlotButton({
  round,
  team,
  iconSrc,
  iconAlt = '',
  selected = false,
  onClick
}: RoundSlotButtonProps) {
  const tooltip = `R${round.roundNumber}: ${team.name} (${round.winnerSide}) — ${round.winType}`
  const baseClass = cn(
    'relative flex h-[2.2cqw] w-[2.2cqw] shrink-0 items-center justify-center overflow-hidden rounded-[0.35cqw] border transition',
    selected && 'ring-2 ring-white shadow-[0_0_10px_rgba(255,255,255,0.55)]'
  )
  const content = (
    <>
      <span
        className="absolute inset-0"
        style={{ backgroundColor: team.color, opacity: selected ? 0.36 : 0.22 }}
      />
      <img
        src={iconSrc}
        alt={iconAlt}
        draggable={false}
        className="relative h-[1.6cqw] w-[1.6cqw] object-contain"
      />
    </>
  )

  if (onClick) {
    return (
      <button
        type="button"
        title={tooltip}
        aria-label={tooltip}
        aria-pressed={selected}
        onClick={() => onClick(round.roundNumber)}
        className={cn(
          baseClass,
          'cursor-pointer hover:scale-110 hover:brightness-125 focus:outline-none focus-visible:ring-2 focus-visible:ring-white'
        )}
        style={{ borderColor: team.color }}
      >
        {content}
      </button>
    )
  }

  return (
    <div title={tooltip} className={baseClass} style={{ borderColor: team.color }}>
      {content}
    </div>
  )
}
