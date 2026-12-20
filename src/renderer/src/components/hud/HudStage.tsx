import type { HudTemplateProps } from './templates/types'
import ValorantHud from './templates/ValorantHud'
import Cs2Hud from './templates/Cs2Hud'
import LolHud from './templates/LolHud'
import RocketLeagueHud from './templates/RocketLeagueHud'
import R6Hud from './templates/R6Hud'
import EaFcHud from './templates/EaFcHud'
import FightingHud from './templates/FightingHud'
import Ow2Hud from './templates/Ow2Hud'
import MarvelRivalsHud from './templates/MarvelRivalsHud'
import FortniteHud from './templates/FortniteHud'
import BrawlhallaHud from './templates/BrawlhallaHud'
import GenericHud from './templates/GenericHud'

export type HudStageProps = HudTemplateProps

export default function HudStage({
  state,
  compact = false,
  onRoundClick,
  selectedRoundNumber = null
}: HudStageProps) {
  const templateProps: HudTemplateProps = {
    state,
    compact,
    onRoundClick,
    selectedRoundNumber
  }

  switch (state.templateId) {
    case 'valorant':
      return <ValorantHud {...templateProps} />
    case 'cs2':
      return <Cs2Hud {...templateProps} />
    case 'lol':
      return <LolHud {...templateProps} />
    case 'rocket-league':
      return <RocketLeagueHud {...templateProps} />
    case 'r6':
      return <R6Hud {...templateProps} />
    case 'eafc':
      return <EaFcHud {...templateProps} />
    case 'fighting':
      return <FightingHud {...templateProps} />
    case 'ow2':
      return <Ow2Hud {...templateProps} />
    case 'marvel-rivals':
      return <MarvelRivalsHud {...templateProps} />
    case 'fortnite':
      return <FortniteHud {...templateProps} />
    case 'brawlhalla':
      return <BrawlhallaHud {...templateProps} />
    case 'generic':
    default:
      return <GenericHud {...templateProps} />
  }
}
