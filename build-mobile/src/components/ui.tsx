// Primitivos visuais do tema escuro GamerXP (tinta azul + ciano único acento).
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export type Tone = 'cyan' | 'green' | 'amber' | 'red' | 'violet' | 'slate'

const TONE_CLASSES: Record<Tone, string> = {
  cyan: 'border-brand-400/50 bg-brand-400/10 text-brand-300',
  green: 'border-brand-500/40 bg-brand-500/10 text-brand-200',
  amber: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  red: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
  violet: 'border-royal-400/40 bg-royal-400/10 text-royal-200',
  slate: 'border-ink-600/60 bg-ink-800/40 text-ink-300'
}

export function Badge({
  children,
  tone = 'slate',
  className = ''
}: {
  children: ReactNode
  tone?: Tone
  className?: string
}) {
  return (
    <span className={`gx-badge ${TONE_CLASSES[tone]} ${className}`}>{children}</span>
  )
}

export function Card({
  children,
  className = ''
}: {
  children: ReactNode
  className?: string
}) {
  return <section className={`gx-panel p-4 ${className}`}>{children}</section>
}

export function EmptyState({
  icon,
  title,
  description
}: {
  icon: ReactNode
  title: string
  description: string
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-panel border border-dashed border-ink-700 px-6 py-10 text-center">
      <div className="text-ink-500">{icon}</div>
      <p className="text-sm font-semibold text-ink-200">{title}</p>
      <p className="max-w-xs text-xs leading-relaxed text-ink-400">{description}</p>
    </div>
  )
}

export function ModalShell({
  title,
  subtitle,
  onClose,
  dismissible = true,
  children
}: {
  title: string
  subtitle?: string
  onClose: () => void
  dismissible?: boolean
  children: ReactNode
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/85 sm:items-center sm:p-4">
      <div
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-panel border border-ink-700 bg-ink-900 shadow-neon sm:rounded-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start gap-3 border-b border-ink-700/70 px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1">
            <h2 className="gx-title text-lg">{title}</h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs leading-relaxed text-ink-400">{subtitle}</p>
            ) : null}
          </div>
          {dismissible ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink-400 transition-colors hover:bg-ink-800 hover:text-brand-300"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
      </div>
    </div>
  )
}

export const INPUT_CLASS = 'gx-field'

export const LABEL_CLASS = 'mb-1.5 block text-xs font-medium text-ink-400'

export function PrimaryButton({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} className={`gx-btn-primary ${className}`}>
      {children}
    </button>
  )
}

export function SecondaryButton({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} className={`gx-btn-ghost ${className}`}>
      {children}
    </button>
  )
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <p className="rounded-control border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-200">
      {message}
    </p>
  )
}
