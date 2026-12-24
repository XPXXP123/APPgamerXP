import { cn } from '../../lib/cn'

/** Item do resumo operacional sob o título. Zero fica apagado; só o que pede ação ganha cor. */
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
    <div className="flex flex-row-reverse items-baseline gap-1.5 whitespace-nowrap" title={hint}>
      <dt className="text-xs text-ink-400">{label}</dt>
      <dd
        key={value}
        className={cn('gx-pop text-sm font-bold', highlight ? highlightClassName : 'text-ink-400')}
      >
        {value}
      </dd>
    </div>
  )
}
