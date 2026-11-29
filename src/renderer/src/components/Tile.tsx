import { Check } from 'iconoir-react'
import type { Card } from '@shared/types'
import { episodeAvailabilityLabel, isFutureDate, runtimeLabel } from '../lib/format'

interface TileProps {
  card: Card
  onSelect: (card: Card) => void
  onFocus?: (card: Card) => void
}

export function Tile({ card, onSelect, onFocus }: TileProps): React.JSX.Element {
  const progress = card.progress ?? 0
  const watched = Boolean(card.watched)
  const unavailable = card.available === false
  const availability = episodeAvailabilityLabel(card.premiereDate, card.available)
  return (
    <button
      type="button"
      className={`tile tile--${card.shape}${watched ? ' tile--watched' : ''}${unavailable ? ' tile--unavailable' : ''}`}
      data-focus
      tabIndex={-1}
      onClick={() => onSelect(card)}
      onFocus={() => onFocus?.(card)}
      aria-label={tileLabel(card)}
    >
      <span className="tile__art">
        {card.image ? (
          <img src={card.image} alt="" loading="lazy" draggable={false} />
        ) : (
          <span className="tile__art-empty" aria-hidden>
            <span>{card.title.slice(0, 1).toUpperCase()}</span>
          </span>
        )}
        {card.kind === 'library' ? <span className="tile__badge">{card.subtitle}</span> : null}
        {availability ? (
          <span
            className={`tile__availability${isFutureDate(card.premiereDate) ? ' is-upcoming' : ' is-missing'}`}
          >
            {availability}
          </span>
        ) : null}
        {card.unplayedCount && card.kind === 'series' ? (
          <span className="tile__count">{card.unplayedCount} unplayed</span>
        ) : null}
        {watched ? (
          <span className="tile__watched">
            <Check width={14} height={14} strokeWidth={2.4} aria-hidden />
            Watched
          </span>
        ) : null}
        {!watched && progress > 0.01 ? (
          <span className="tile__progress">
            <span style={{ width: `${Math.min(100, progress * 100)}%` }} />
          </span>
        ) : null}
      </span>
      <span className="tile__text">
        <span className="tile__title">{card.title}</span>
        {card.subtitle ? <span className="tile__sub">{card.subtitle}</span> : null}
        {card.kind !== 'library' && (card.minutes || card.rating) ? (
          <span className="tile__sub">
            {[runtimeLabel(card.minutes), card.rating].filter(Boolean).join(' · ')}
          </span>
        ) : null}
      </span>
    </button>
  )
}

function tileLabel(card: Card): string {
  return [
    card.title,
    card.subtitle,
    episodeAvailabilityLabel(card.premiereDate, card.available),
    runtimeLabel(card.minutes),
    card.watched ? 'watched' : null
  ]
    .filter(Boolean)
    .join(', ')
}
