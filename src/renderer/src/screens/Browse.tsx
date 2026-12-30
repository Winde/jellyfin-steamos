import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BrowsePage, BrowseSort, Card } from '@shared/types'
import { useAsync } from '../lib/useAsync'
import { focusFirst } from '../nav/focus'
import { ScreenScroll } from '../components/ScreenScroll'
import { Tile } from '../components/Tile'
import { SkeletonTiles } from '../components/Skeleton'
import { Empty, ErrorNote } from '../components/ui'
import { errorMessage } from '../lib/errors'

const SORTS: { value: BrowseSort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'alpha', label: 'A–Z' },
  { value: 'reverse-alpha', label: 'Z–A' }
]

interface BrowseProps {
  onOpen: (card: Card) => void
  initialLibraryId?: string
  onLibraryChange?: (libraryId: string) => void
  refreshKey?: number
}

export function Browse({
  onOpen,
  initialLibraryId,
  onLibraryChange,
  refreshKey = 0
}: BrowseProps): React.JSX.Element {
  const libraries = useAsync(() => window.jellyfin.catalog.browse(), [refreshKey])
  const [active, setActive] = useState<string | null>(initialLibraryId ?? null)
  const [sort, setSort] = useState<BrowseSort>('newest')
  const [unwatchedOnly, setUnwatchedOnly] = useState(false)
  const placed = useRef(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const first = libraries.data?.libraries[0]?.id ?? null
    const next = initialLibraryId ?? first
    if (next && next !== active) setActive(next)
    // active is read to avoid a redundant update; it must not re-run this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLibraryId, libraries.data])

  const page = useAsync<BrowsePage | null>(
    () =>
      active
        ? window.jellyfin.catalog.browseLibrary(active, sort, unwatchedOnly)
        : Promise.resolve(null),
    [active, sort, unwatchedOnly, refreshKey]
  )

  useLayoutEffect(() => {
    if (!libraries.data || placed.current) return
    placed.current = true
    const count = libraries.data.libraries.length
    focusFirst(
      count > 1 ? '.tabs .tab.is-active, .tabs .tab' : '.grid [data-focus]',
      root.current ?? undefined
    )
  }, [libraries.data])

  useLayoutEffect(() => {
    if (!page.data) return
    if (!root.current?.querySelector('.is-focused')) {
      focusFirst('.grid [data-focus]', root.current ?? undefined)
    }
  }, [page.data])

  if (libraries.loading && !libraries.data) {
    return (
      <div className="screen screen--split" aria-busy="true">
        <header className="browse__head">
          <h1 className="browse__title">Browse</h1>
        </header>
        <ScreenScroll>
          <SkeletonTiles count={12} />
        </ScreenScroll>
      </div>
    )
  }
  if (libraries.error && !libraries.data) {
    return (
      <div className="screen screen--center">
        <ErrorNote>{errorMessage(libraries.error)}</ErrorNote>
      </div>
    )
  }
  if (!libraries.data) return <div className="screen screen--center">Loading…</div>

  const library = libraries.data.libraries.find((item) => item.id === active) ?? libraries.data.libraries[0]

  return (
    <div className="screen screen--split" ref={root}>
      <header className="browse__head">
        <h1 className="browse__title">Browse</h1>
        <p className="browse__sub">{library?.name ?? 'Your libraries'}</p>
      </header>

      {libraries.data.libraries.length > 1 ? (
        <div className="tabs" role="tablist" data-focus-row>
          {libraries.data.libraries.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.id === active}
              className={`tab${item.id === active ? ' is-active' : ''}`}
              data-focus
              tabIndex={-1}
              onClick={() => {
                setActive(item.id)
                onLibraryChange?.(item.id)
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="tabs" role="group" aria-label="Sort" data-focus-row>
        <span className="tabs__label">Sort</span>
        {SORTS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`tab${sort === option.value ? ' is-active' : ''}`}
            data-focus
            tabIndex={-1}
            aria-pressed={sort === option.value}
            onClick={() => setSort(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="tabs" role="group" aria-label="Filter" data-focus-row>
        <span className="tabs__label">Filter</span>
        <button
          type="button"
          className={`tab${unwatchedOnly ? ' is-active' : ''}`}
          data-focus
          tabIndex={-1}
          aria-pressed={unwatchedOnly}
          onClick={() => setUnwatchedOnly((value) => !value)}
        >
          Unwatched only
        </button>
      </div>

      <ScreenScroll resetKey={`${active}:${sort}:${unwatchedOnly}`}>
        {page.loading && !page.data ? <SkeletonTiles count={12} /> : null}
        {page.error ? <ErrorNote>{errorMessage(page.error)}</ErrorNote> : null}
        {page.data?.items.length ? (
          <div className="grid" data-focus-row>
            {page.data.items.map((card) => (
              <Tile key={card.id} card={card} onSelect={onOpen} />
            ))}
          </div>
        ) : null}
        {page.data && !page.data.items.length ? (
          <Empty>
            {unwatchedOnly ? 'Nothing unwatched in this library.' : 'Nothing in this library yet.'}
          </Empty>
        ) : null}
      </ScreenScroll>
    </div>
  )
}
