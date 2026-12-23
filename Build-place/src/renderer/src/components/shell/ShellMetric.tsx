import { cn } from '../../lib/cn'

/** Número do resumo operacional no topo. Zero fica apagado; só o que pede ação ganha cor. */
export default function ShellMetric({
  label,
  value,
  hint,
  highlight,
  highlightClassName = 'text-ink-50'
}: {
  label: string
  value: string
  hint?: string
  highlight: boolean
  highlightClassName?: string
}) {
  return (
    <div className="flex flex-col-reverse gap-1" title={hint}>
      <dt className="whitespace-nowrap text-xs text-ink-400">{label}</dt>
      <dd className={cn('gx-clock text-2xl', highlight ? highlightClassName : 'text-ink-400')}>{value}</dd>
    </div>
  )
}
