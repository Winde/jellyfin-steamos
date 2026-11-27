import { useLayoutEffect, useRef } from 'react'
import type { Card } from '@shared/types'
import { useAsync } from '../lib/useAsync'
import { focusFirst } from '../nav/focus'
import { ScreenScroll } from '../components/ScreenScroll'
import { Tile } from '../components/Tile'
import { SkeletonTiles } from '../components/Skeleton'
import { Empty, ErrorNote } from '../components/ui'
import { errorMessage } from '../lib/errors'

export function Favourites({
  onOpen,
  refreshKey = 0
}: {
  onOpen: (card: Card) => void
  refreshKey?: number
}): React.JSX.Element {
  const { data, error, loading } = useAsync(() => window.jellyfin.catalog.favourites(), [refreshKey])
  const placed = useRef(false)
  useLayoutEffect(() => {
    if (!data || placed.current) return
    placed.current = true
    focusFirst('.grid [data-focus]')
  }, [data])

  return (
    <div className="screen screen--split">
      <header className="browse__head">
        <h1 className="browse__title">Favourites</h1>
        <p className="browse__sub">Movies, series and collections you saved.</p>
      </header>
      <ScreenScroll>
        {loading && !data ? <SkeletonTiles count={10} /> : null}
        {error ? <ErrorNote>{errorMessage(error)}</ErrorNote> : null}
        {data?.length ? (
          <div className="grid" data-focus-row>
            {data.map((card) => (
              <Tile key={card.id} card={card} onSelect={onOpen} />
            ))}
          </div>
        ) : null}
        {data && !data.length ? <Empty>No favourites yet. Open a movie or series and use the heart.</Empty> : null}
      </ScreenScroll>
    </div>
  )
}
