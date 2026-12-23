import { useId } from 'react'
import {
  AXE_FACETS,
  AXE_OUTLINE,
  AXE_POSE,
  CYAN,
  INK,
  INNER_EDGES,
  LETTERS,
  LETTER_SHADE,
  MARK_VIEWBOX,
  PANEL,
  SILHOUETTE,
  STEEL,
  SWORD_FACETS,
  SWORD_OUTLINE,
  SWORD_POSE,
  TAGLINE,
  WEAPONS_VIEWBOX
} from './logoPaths'

type MarkProps = { className?: string; title?: string }

const WORDMARK = LETTERS.join('')
const pose = (p: { x: number; y: number; angle: number }): string => `translate(${p.x} ${p.y}) rotate(${p.angle})`

/* As peças abaixo são as mesmas usadas pela abertura (BrandIntro): a pose final é sempre a da logo. */

export function ShieldShape() {
  return (
    <g strokeLinejoin="round">
      <path d={SILHOUETTE} fill="none" stroke={CYAN} strokeWidth={19} opacity={0.08} />
      <path d={SILHOUETTE} fill="none" stroke={CYAN} strokeWidth={14} opacity={0.16} />
      <path d={SILHOUETTE} fill={INK} stroke={CYAN} strokeWidth={9} strokeLinejoin="miter" />
      <path d={SILHOUETTE} fill={INK} />
      <path d={INNER_EDGES} fill={CYAN} />
    </g>
  )
}

export function TaglineShape() {
  return (
    <g>
      <path d={PANEL} fill={CYAN} />
      <path d={TAGLINE} fill={INK} fillRule="evenodd" />
    </g>
  )
}

export function WordmarkShape() {
  const id = useId()
  return (
    <g>
      <defs>
        <clipPath id={`${id}-letters`}>
          <path d={WORDMARK} clipRule="evenodd" />
        </clipPath>
        <linearGradient id={`${id}-shade`} gradientUnits="userSpaceOnUse" x1={0} y1={118} x2={0} y2={141}>
          <stop offset={0} stopColor="#75868d" />
          <stop offset={0.3} stopColor="#8496a0" />
          <stop offset={0.68} stopColor="#c3cdd2" />
          <stop offset={1} stopColor="#f3f6f7" />
        </linearGradient>
      </defs>
      <path d={WORDMARK} fill="#ffffff" fillRule="evenodd" />
      <g clipPath={`url(#${id}-letters)`}>
        <path d={LETTER_SHADE} fill={`url(#${id}-shade)`} />
        <path d={WORDMARK} fill="none" stroke="#ffffff" strokeOpacity={0.72} strokeWidth={1.8} />
      </g>
    </g>
  )
}

/** `solid`: versão de alto contraste para tamanhos pequenos, onde as facetas viram ruído. */
export function SwordShape({ solid }: { solid?: boolean }) {
  return (
    <g transform={pose(SWORD_POSE)}>
      <path d={SWORD_OUTLINE} fill={solid ? '#c8dae4' : STEEL.rim} stroke={INK} strokeWidth={solid ? 3 : 1.2} paintOrder="stroke" />
      {solid ? (
        <path d="M0.4 -21H4.5V40L0.4 47Z" fill="#ffffff" />
      ) : (
        SWORD_FACETS.map(([tone, d]) => <path key={d} d={d} fill={STEEL[tone]} />)
      )}
    </g>
  )
}

export function AxeShape({ solid }: { solid?: boolean }) {
  return (
    <g transform={pose(AXE_POSE)}>
      <path d={AXE_OUTLINE} fill={solid ? '#a9c0ce' : STEEL.rim} stroke={INK} strokeWidth={solid ? 3 : 1.2} paintOrder="stroke" />
      {solid ? (
        <path d="M16 -45.2L21.4 -37L24.8 -24.2L22 -12.5L14.2 -3.2L11 -6L16.4 -16L17.4 -24L15.6 -32L12.4 -40Z" fill="#ffffff" />
      ) : (
        AXE_FACETS.map(([tone, d]) => <path key={d} d={d} fill={STEEL[tone]} />)
      )}
    </g>
  )
}

const a11y = (title?: string) => (title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true as const })

/** Logo completa. Para 40px ou menos, use GamerXpWeapons. */
export default function GamerXpMark({ className, title }: MarkProps) {
  return (
    <svg viewBox={MARK_VIEWBOX} className={className} {...a11y(title)}>
      <ShieldShape />
      <TaglineShape />
      <WordmarkShape />
      <SwordShape />
      <AxeShape />
    </svg>
  )
}

/** Só a espada e o machado cruzados, na mesma pose da logo. */
export function GamerXpWeapons({ className, title }: MarkProps) {
  return (
    <svg viewBox={WEAPONS_VIEWBOX} className={className} {...a11y(title)}>
      <SwordShape solid />
      <AxeShape solid />
    </svg>
  )
}
