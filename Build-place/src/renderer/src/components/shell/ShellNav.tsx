// Navegação lateral do dashboard: marca, abas e atalho do servidor Multi-Place.
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import GamerXpMark from '../brand/GamerXpMark'

/** Pinceladas azuis da arte da logo. Ficam na área vazia da coluna, sem texto por cima. */
function BrushStrokes() {
  return (
    <svg
      viewBox="0 0 240 220"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-56 w-full text-tide-700"
    >
      <g fill="currentColor">
        <path
          opacity="0.2"
          d="M-12 176 L38 142 L96 118 L171 78 L252 44 L248 58 L206 80 L252 66 L246 84 L168 122 L214 108 L150 142 L84 168 L22 196 L-12 206 Z"
        />
        <path
          opacity="0.14"
          d="M-12 214 L52 188 L128 156 L196 122 L252 102 L252 116 L190 148 L236 134 L160 172 L92 200 L40 224 L-12 232 Z"
        />
        <path opacity="0.12" d="M20 132 L88 98 L150 66 L118 92 L62 122 Z" />
      </g>
    </svg>
  )
}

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
        'group relative flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm transition-colors duration-150 ease-gx',
        active ? 'font-semibold text-ink-50' : 'font-medium text-ink-300 hover:bg-ink-800/70 hover:text-ink-50'
      )}
    >
      {active && (
        // Contorno chanfrado do escudo: duas camadas, para o foco do botão não ser cortado.
        <>
          <span aria-hidden="true" className="gx-cut absolute inset-0 bg-brand-400" />
          <span aria-hidden="true" className="gx-cut absolute inset-px bg-brand-950" />
        </>
      )}
      <Icon
        size={18}
        aria-hidden="true"
        className={cn('relative shrink-0', active ? 'text-brand-300' : 'text-ink-400 group-hover:text-ink-200')}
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

export default function ShellNav({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-ink-800 bg-ink-900">
      <div className="flex h-20 shrink-0 items-center gap-3 px-4">
        <GamerXpMark title="GamerXP" className="h-14 w-14 shrink-0" />
        <div className="min-w-0">
          <p className="font-display text-xl font-bold leading-tight text-ink-50">
            Gamer<span className="text-brand-400">XP</span>
          </p>
          <p className="truncate text-xs text-ink-400">E-Sports Arena</p>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <BrushStrokes />
        <nav aria-label="Navegação" className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-2">
          {children}
        </nav>
      </div>

      <div className="shrink-0 border-t border-ink-800 p-2">{footer}</div>
    </aside>
  )
}
