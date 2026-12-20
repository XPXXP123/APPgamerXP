import type { HudState } from '@shared/types'

export interface HudTemplateProps {
  state: HudState
  compact?: boolean
  onRoundClick?: (roundNumber: number) => void
  selectedRoundNumber?: number | null
}
