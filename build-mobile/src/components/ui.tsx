// Primitivos visuais do tema dark/neon GamerXP.
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export type Tone = 'cyan' | 'green' | 'amber' | 'red' | 'violet' | 'slate'

const TONE_CLASSES: Record<Tone, string> = {
  cyan: 'border-gx-cyan/40 bg-gx-cyan/10 text-gx-cyan',
  green: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300',
  amber: 'border-amber-400/40 bg-amber-400/10 text-amber-300',
  red: 'border-rose-400/40 bg-rose-400/10 text-rose-300',
  violet: 'border-violet-400/40 bg-violet-400/10 text-violet-300',
  slate: 'border-slate-600/50 bg-slate-700/20 text-slate-300'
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
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

export function Card({
  children,
  className = ''
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={`rounded-2xl border border-gx-line/80 bg-gx-panel p-4 shadow-[0_6px_24px_rgba(0,0,0,0.25)] ${className}`}
    >
      {children}
    </section>
  )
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
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-gx-line bg-gx-panel/40 px-6 py-10 text-center">
      <div className="text-slate-600">{icon}</div>
      <p className="text-sm font-semibold text-slate-200">{title}</p>
      <p className="text-xs leading-relaxed text-slate-400">{description}</p>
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-gx-line bg-gx-panel shadow-neon sm:rounded-3xl"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start gap-3 border-b border-gx-line/80 px-4 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-bold uppercase tracking-wider text-white">
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p> : null}
          </div>
          {dismissible ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="rounded-lg border border-gx-line p-1.5 text-slate-400 transition hover:border-gx-cyan/50 hover:text-gx-cyan"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
      </div>
    </div>
  )
}

export const INPUT_CLASS =
  'w-full rounded-xl border border-gx-line bg-gx-card px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-gx-cyan/70 focus:ring-1 focus:ring-gx-cyan/30'

export const LABEL_CLASS = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400'

export function PrimaryButton({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`flex w-full items-center justify-center gap-2 rounded-xl bg-gx-cyan px-3 py-2.5 text-sm font-bold text-gx-dark transition hover:bg-gx-glow disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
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
    <button
      type="button"
      {...props}
      className={`flex items-center justify-center gap-2 rounded-xl border border-gx-line bg-gx-card px-3 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-gx-cyan/50 hover:text-gx-cyan disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  )
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-200">
      {message}
    </p>
  )
}
