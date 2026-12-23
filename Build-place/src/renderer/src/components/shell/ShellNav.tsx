// Navegação do dashboard: coluna com rótulos no largo, trilho de ícones no médio e barra embaixo no estreito.
import { useRef, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useSlidingMarker } from '../../lib/motion'
import LiveMark from '../brand/LiveMark'

export function ShellNavItem({
  icon: Icon,
  label,
  shortLabel,
  active,
  onSelect,
  children
}: {
  icon: LucideIcon
  label: string
  shortLabel: string
  active: boolean
  onSelect: () => void
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      title={label}
      aria-current={active ? 'page' : undefined}
      data-marker-active={active}
      className={cn(
        'group relative flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1 rounded-control px-1 text-xs transition-colors duration-200 ease-gx',
        'min-[700px]:min-h-14 min-[700px]:flex-none min-[700px]:flex-col min-[700px]:gap-1 min-[700px]:px-1',
        'min-[1280px]:min-h-11 min-[1280px]:flex-row min-[1280px]:justify-start min-[1280px]:gap-3 min-[1280px]:px-3.5 min-[1280px]:text-left min-[1280px]:text-sm',
        active ? 'grow-[2.8] font-bold text-ink-950' : 'font-medium text-ink-300 hover:text-ink-50'
      )}
    >
      <Icon
        size={18}
        aria-hidden="true"
        className={cn(
          'shrink-0 transition-transform duration-200 ease-gx group-hover:scale-115 group-active:scale-90',
          active ? 'text-ink-950' : 'text-ink-400 group-hover:text-brand-300'
        )}
      />
      <span
        aria-hidden="true"
        className={cn('whitespace-nowrap min-[1280px]:hidden', !active && 'max-[699px]:hidden')}
      >
        {shortLabel}
      </span>
      <span className="sr-only min-w-0 truncate min-[1280px]:not-sr-only min-[1280px]:flex-1 min-[1280px]:truncate">
        {label}
      </span>
      {children}
    </button>
  )
}

export function ShellNavCount({
  className,
  title,
  children
}: {
  className: string
  title?: string
  children: ReactNode
}) {
  return (
    <span
      title={title}
      className={cn(
        'gx-pop absolute right-0.5 top-0 inline-flex h-4 min-w-4 shrink-0 items-center justify-center gap-1 rounded-full px-1 text-xs font-bold tabular-nums min-[1280px]:static min-[1280px]:h-5 min-[1280px]:min-w-5 min-[1280px]:px-1.5',
        className
      )}
    >
      {children}
    </span>
  )
}

/** `markHidden`: enquanto a abertura roda, o lugar da logo fica vago até ela pousar aqui. */
export default function ShellNav({
  children,
  footer,
  activeKey,
  signal,
  markHidden = false
}: {
  children: ReactNode
  footer: ReactNode
  activeKey: string
  signal: string
  markHidden?: boolean
}) {
  const listRef = useRef<HTMLElement>(null)
  const plateRef = useRef<HTMLSpanElement>(null)
  useSlidingMarker(listRef, plateRef, activeKey)

  return (
    <aside
      inert={markHidden}
      className="order-last flex shrink-0 items-center border-t border-ink-800 bg-ink-900 min-[700px]:order-first min-[700px]:w-22 min-[700px]:flex-col min-[700px]:items-stretch min-[700px]:border-r min-[700px]:border-t-0 min-[1280px]:w-60"
    >
      <LiveMark
        title="GamerXP E-Sports Arena"
        signal={signal}
        hidden={markHidden}
        className="mx-auto mb-3 mt-4 w-16 shrink-0 max-[699px]:hidden min-[1280px]:mb-4 min-[1280px]:mt-5 min-[1280px]:w-32"
      />

      <nav
        ref={listRef}
        aria-label="Navegação"
        data-intro-reveal="nav"
        className="relative flex min-h-0 min-w-0 flex-1 gap-1 p-1.5 min-[700px]:flex-col min-[700px]:overflow-y-auto min-[700px]:px-2 min-[700px]:py-1 min-[1280px]:px-3"
      >
        {/* Placa ciano da faixa "E-Sports Arena" da logo: uma só, que desliza até a aba escolhida. */}
        <span ref={plateRef} aria-hidden="true" className="gx-cut absolute left-0 top-0 origin-top-left bg-brand-400" />
        {children}
      </nav>

      <div className="shrink-0 p-1.5 min-[700px]:border-t min-[700px]:border-ink-800 min-[700px]:p-2">{footer}</div>
    </aside>
  )
}
