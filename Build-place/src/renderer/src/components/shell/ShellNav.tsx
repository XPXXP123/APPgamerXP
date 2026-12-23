// Navegação lateral do dashboard: marca, abas e atalho do servidor Multi-Place.
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import GamerXpMark from '../brand/GamerXpMark'

export function ShellNavItem({
  icon: Icon,
  label,
  active,
  onSelect,
  children
}: {
  icon: LucideIcon
  label: string
  active: boolean
  onSelect: () => void
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex min-h-11 w-full items-center gap-3 rounded-control px-3.5 text-left text-sm transition-colors duration-150 ease-gx',
        active ? 'font-bold text-ink-950' : 'font-medium text-ink-300 hover:bg-ink-800/70 hover:text-ink-50'
      )}
    >
      {active && (
        // Placa ciano da faixa "E-Sports Arena" da logo. Fica em camada própria para não cortar o foco.
        <span aria-hidden="true" className="gx-cut absolute inset-0 bg-brand-400" />
      )}
      <Icon
        size={18}
        aria-hidden="true"
        className={cn('relative shrink-0', active ? 'text-ink-950' : 'text-ink-400 group-hover:text-ink-200')}
      />
      <span className="relative min-w-0 flex-1 truncate">{label}</span>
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
        'relative inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 rounded-full px-1.5 text-xs font-bold tabular-nums',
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
  markHidden = false
}: {
  children: ReactNode
  footer: ReactNode
  markHidden?: boolean
}) {
  return (
    <aside inert={markHidden} className="flex w-60 shrink-0 flex-col border-r border-ink-800 bg-ink-900">
      <div className="flex shrink-0 justify-center pb-4 pt-5">
        <div data-brand-anchor className={cn('aspect-[217/211] w-32', markHidden && 'opacity-0')}>
          <GamerXpMark title="GamerXP E-Sports Arena" className="block h-full w-full" />
        </div>
      </div>

      <nav
        aria-label="Navegação"
        data-intro-reveal="nav"
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-1"
      >
        {children}
      </nav>

      <div className="shrink-0 border-t border-ink-800 p-2">{footer}</div>
    </aside>
  )
}
