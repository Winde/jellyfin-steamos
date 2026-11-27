import type { Card, CardShape, Row as RowData } from '@shared/types'
import { Tile } from './Tile'

interface RowProps extends RowData {
  onSelect: (card: Card) => void
  onFocus?: (card: Card) => void
  actions?: React.ReactNode
}

export function Row({ title, items, shape, onSelect, onFocus, actions }: RowProps): React.JSX.Element | null {
  if (!items.length) return null
  const resolvedShape: CardShape = shape
  return (
    <section className="row">
      {title || actions ? (
        <div className="row__head">
          {title ? <h2 className="row__title">{title}</h2> : null}
          {actions ? <div className="row__actions">{actions}</div> : null}
        </div>
      ) : null}
      <div className="row__scroller">
        <div className="row__track" data-focus-row>
          {items.map((card) => (
            <Tile
              key={`${card.kind}:${card.id}`}
              card={{ ...card, shape: card.shape ?? resolvedShape }}
              onSelect={onSelect}
              onFocus={onFocus}
            />
          ))}
        </div>
        <span className="row__fade" aria-hidden />
      </div>
    </section>
  )
}
