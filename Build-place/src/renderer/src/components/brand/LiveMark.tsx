// Logo viva do menu: as armas voltam a se chocar quando algo acontece no salão ou o mouse passa por ela.
import { useCallback, useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import { EASE_OUT, EASE_STRIKE, motionAllowed } from '../../lib/motion'
import { AxeShape, ShieldShape, SwordShape, TaglineShape, WordmarkShape } from './GamerXpMark'
import { AXE_POSE, MARK_VIEWBOX, SWORD_POSE } from './logoPaths'

const DURATION = 560
const HIT = 0.5
const SPARKS = [-165, -140, -112, -90, -64, -38, -14, 24, 90, 156]

/** Gira a arma em torno do próprio cabo, em unidades da logo. */
const swing = (pose: { x: number; y: number }, turn: number, dx: number, dy: number): string =>
  `translate(${pose.x + dx}px, ${pose.y + dy}px) rotate(${turn}deg) translate(${-pose.x}px, ${-pose.y}px)`

export default function LiveMark({
  className,
  title,
  signal,
  hidden
}: {
  className?: string
  title: string
  /** Muda quando uma sessão entra ou sai, ou quando chega um alerta. */
  signal: string
  hidden: boolean
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const busyRef = useRef(false)
  const seenRef = useRef<string | null>(null)

  const clash = useCallback(() => {
    const svg = svgRef.current
    if (!svg || busyRef.current || !motionAllowed()) return
    const part = (name: string): Element | null => svg.querySelector(`[data-live="${name}"]`)
    const strike = (pose: { x: number; y: number }, side: number): Keyframe[] => [
      { offset: 0, transform: swing(pose, 0, 0, 0), easing: EASE_OUT },
      { offset: 0.3, transform: swing(pose, side * 38, side * 26, -10), easing: EASE_STRIKE },
      { offset: HIT, transform: swing(pose, side * -7, side * -3, 2), easing: EASE_OUT },
      { offset: 1, transform: swing(pose, 0, 0, 0) }
    ]
    busyRef.current = true
    const main = part('sword')?.animate(strike(SWORD_POSE, -1), DURATION)
    part('axe')?.animate(strike(AXE_POSE, 1), DURATION)
    svg.animate(
      [
        { offset: 0, transform: 'scale(1)' },
        { offset: HIT, transform: 'scale(1)' },
        { offset: HIT + 0.08, transform: 'scale(0.955)', easing: EASE_OUT },
        { offset: 1, transform: 'scale(1)' }
      ],
      DURATION
    )
    svg.querySelectorAll('[data-live="spark"]').forEach((spark, index) => {
      spark.animate(
        [
          { opacity: 1, transform: `translate(140px, 186px) rotate(${SPARKS[index]}deg) translateX(8px) scaleX(0.5)` },
          { opacity: 1, offset: 0.4 },
          {
            opacity: 0,
            transform: `translate(140px, 186px) rotate(${SPARKS[index]}deg) translateX(${52 + (index % 3) * 14}px) scaleX(1)`
          }
        ],
        { duration: 340, delay: DURATION * HIT, easing: EASE_OUT }
      )
    })
    if (main) main.onfinish = () => (busyRef.current = false)
    else busyRef.current = false
  }, [])

  useEffect(() => {
    // A primeira leitura (e tudo que chega durante a abertura) é estado inicial, não novidade.
    if (!hidden && seenRef.current !== null && seenRef.current !== signal) clash()
    seenRef.current = signal
  }, [signal, hidden, clash])

  return (
    <div
      data-brand-anchor
      onPointerEnter={clash}
      className={cn('aspect-[217/211]', hidden && 'opacity-0', className)}
    >
      <svg ref={svgRef} viewBox={MARK_VIEWBOX} role="img" aria-label={title} className="block h-full w-full overflow-visible">
        <ShieldShape />
        <TaglineShape />
        <WordmarkShape />
        <g data-live="sword">
          <SwordShape />
        </g>
        <g data-live="axe">
          <AxeShape />
        </g>
        {SPARKS.map((angle) => (
          <path key={angle} data-live="spark" d="M0 -1.4L16 0L0 1.4Z" fill="#cff6fe" opacity={0} />
        ))}
      </svg>
    </div>
  )
}
