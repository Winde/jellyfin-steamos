import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Heart, HeartSolid } from 'iconoir-react'
import type { Card, DeleteTarget, IdentifyTarget, ItemDetail as ItemDetailData, Trailer } from '@shared/types'
import { useAsync } from '../lib/useAsync'
import { focusFirst } from '../nav/focus'
import { trailerQueryForDetail } from '../lib/trailer'
import { Row } from '../components/Row'
import { ScreenScroll } from '../components/ScreenScroll'
import { Tile } from '../components/Tile'
import { RefreshNote } from '../components/RefreshNote'
import { SkeletonBlock, SkeletonRows } from '../components/Skeleton'
import { ErrorNote } from '../components/ui'
import { errorMessage } from '../lib/errors'
import { episodeAvailabilityLabel, isFutureDate, runtimeLabel } from '../lib/format'

const detailCache = new Map<string, ItemDetailData>()

export function clearDetailCache(): void {
  detailCache.clear()
}

interface DetailProps {
  itemId: string
  card?: Card
  onOpen: (card: Card) => void
  onOpenSeries: (id: string, title: string) => void
  onPlay: (itemId: string, startAtMs?: number) => void
  onFixMatch: (target: IdentifyTarget) => void
  onDelete: (target: DeleteTarget) => void
  onTrailer: (trailer: Trailer, title: string) => void
  refreshKey?: number
  onDataChanged?: () => void
}

export function Detail({
  itemId,
  card,
  onOpen,
  onOpenSeries,
  onPlay,
  onFixMatch,
  onDelete,
  onTrailer,
  refreshKey = 0,
  onDataChanged
}: DetailProps): React.JSX.Element | null {
  const initial = useMemo(() => detailCache.get(itemId), [itemId])
  const { data, error, loading, refreshing } = useAsync(
    async () => {
      const page = await window.jellyfin.catalog.item(itemId)
      if (page) detailCache.set(itemId, page)
      return page
    },
    [itemId, refreshKey],
    { keepData: true, initial }
  )
  const [seasonIndex, setSeasonIndex] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [favourite, setFavourite] = useState<boolean | null>(null)
  const [watched, setWatched] = useState<boolean | null>(null)
  const [seasonWatched, setSeasonWatched] = useState<{ id: string; watched: boolean } | null>(null)
  const [stopped, setStopped] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<'favourite' | 'watched' | 'watching' | 'refresh' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [trailer, setTrailer] = useState<Trailer | null>(null)
  const placed = useRef(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSeasonIndex(0)
    setExpanded(false)
    setFavourite(null)
    setWatched(null)
    setSeasonWatched(null)
    setStopped(null)
    setActionMessage(null)
  }, [itemId, data])

  useEffect(() => {
    if (!data || data.kind !== 'series') return
    const index = data.seasons.findIndex((season) =>
      season.episodes.some((episode) => episode.id === data.playItemId)
    )
    if (index > 0) setSeasonIndex(index)
  }, [data])

  useEffect(() => {
    setTrailer(null)
    if (!data) return
    const query = trailerQueryForDetail(data)
    const api = window.jellyfin?.trailers
    if (!query || !api) return
    let cancelled = false
    void api
      .find(query)
      .then((found) => {
        if (!cancelled) setTrailer(found)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [data])

  useLayoutEffect(() => {
    if (!data || placed.current) return
    placed.current = true
    focusFirst(
      data.kind === 'series' && data.seasons.length > 1
        ? '.tab'
        : data.kind === 'collection'
          ? '.row__track [data-focus]'
          : data.playItemId
            ? '[data-testid="play"]'
            : '.button-row [data-focus]',
      root.current ?? undefined
    )
  }, [data])

  if (loading && !data) {
    return <DetailSkeleton card={card} />
  }
  if (error && !data) {
    return (
      <div className="screen screen--center">
        <ErrorNote>{errorMessage(error)}</ErrorNote>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="screen screen--center">
        <ErrorNote>This item is no longer in the library.</ErrorNote>
      </div>
    )
  }

  const isFavourite = favourite ?? data.favourite
  const isWatched = watched ?? data.watched
  const isStopped = stopped ?? data.stoppedWatching
  const resuming = data.resumeAt > 5000
  const playItemId = data.playItemId
  const selectedSeason = data.seasons[Math.min(seasonIndex, Math.max(0, data.seasons.length - 1))]
  const isSeasonWatched =
    seasonWatched && seasonWatched.id === selectedSeason?.id
      ? seasonWatched.watched
      : Boolean(selectedSeason?.watched)
  const canExpand = data.overview.length > 360
  const availability = episodeAvailabilityLabel(data.premiereDate, data.available)
  const missing = data.available === false && !isFutureDate(data.premiereDate)
  const identifyKind = data.kind === 'movie' || data.kind === 'series' ? data.kind : null
  const canStopWatching =
    data.kind === 'series' || (data.kind === 'movie' && (resuming || isStopped))
  const stopWatchingLabel =
    data.kind === 'movie'
      ? isStopped
        ? 'Add to Continue watching'
        : 'Abandon watching'
      : isStopped
        ? 'Add to Your shows'
        : 'Stop watching'
  const stopWatchingTitle =
    data.kind === 'movie'
      ? isStopped
        ? 'Bring this movie back to Continue watching'
        : 'Hide this movie from Continue watching; your progress stays'
      : isStopped
        ? 'Bring this series back to Your shows'
        : 'Hide this series from Your shows, Continue watching and Next up'
  const meta = [
    data.year ? String(data.year) : null,
    runtimeLabel(data.minutes),
    data.rating,
    data.genres.slice(0, 3).join(', ') || null
  ]
    .filter(Boolean)
    .join(' · ')

  const toggleFavourite = async (): Promise<void> => {
    if (busy) return
    const next = !isFavourite
    setBusy('favourite')
    setActionError(null)
    setFavourite(next)
    try {
      await window.jellyfin.favourites.toggle(data.id, next)
      onDataChanged?.()
    } catch (reason) {
      setFavourite(null)
      setActionError(errorMessage(reason, 'Could not save the favourite.'))
    } finally {
      setBusy(null)
    }
  }

  const toggleWatched = async (): Promise<void> => {
    if (busy) return
    const next = !isWatched
    setBusy('watched')
    setActionError(null)
    setWatched(next)
    try {
      await window.jellyfin.watch.mark(data.id, next)
      onDataChanged?.()
    } catch (reason) {
      setWatched(null)
      setActionError(errorMessage(reason, 'Could not change the watched state.'))
    } finally {
      setBusy(null)
    }
  }

  const toggleSeasonWatched = async (): Promise<void> => {
    if (busy || !selectedSeason?.id) return
    const next = !isSeasonWatched
    setBusy('watched')
    setActionError(null)
    setSeasonWatched({ id: selectedSeason.id, watched: next })
    try {
      await window.jellyfin.watch.mark(selectedSeason.id, next)
      onDataChanged?.()
    } catch (reason) {
      setSeasonWatched(null)
      setActionError(errorMessage(reason, 'Could not change the watched state.'))
    } finally {
      setBusy(null)
    }
  }

  const toggleStopped = async (): Promise<void> => {
    if (busy) return
    if (data.kind !== 'series' && data.kind !== 'movie') return
    const next = !isStopped
    setBusy('watching')
    setActionError(null)
    setActionMessage(null)
    setStopped(next)
    try {
      if (next) await window.jellyfin.watching.stop(data.id, data.kind, data.title)
      else await window.jellyfin.watching.resume(data.id)
      onDataChanged?.()
    } catch (reason) {
      setStopped(null)
      setActionError(errorMessage(reason, 'Could not change the watching state.'))
    } finally {
      setBusy(null)
    }
  }

  const refreshMetadata = async (): Promise<void> => {
    if (busy) return
    setBusy('refresh')
    setActionError(null)
    setActionMessage(null)
    try {
      const result = await window.jellyfin.library.refreshItem(data.id)
      if (result.started) setActionMessage(result.message)
      else setActionError(result.message)
    } catch (reason) {
      setActionError(errorMessage(reason, 'Could not refresh metadata.'))
    } finally {
      setBusy(null)
    }
  }

  const play = (startAtMs?: number): void => {
    if (playItemId) onPlay(playItemId, startAtMs)
  }

  return (
    <div className="screen screen--split" ref={root}>
      <RefreshNote refreshing={refreshing} error={error} hasData />
      <header className="page-head">
        <div className="page-head__art">
          {data.image ? <img className="page-head__bg" src={data.image} alt="" /> : null}
          <div className="page-head__shade" />
        </div>
        <div className="page-head__body">
          {data.kind === 'episode' && data.series ? (
            <button
              type="button"
              className="page-head__eyebrow page-head__eyebrow--link"
              data-focus
              tabIndex={-1}
              onClick={() => onOpenSeries(data.series!.id, data.series!.title)}
            >
              {data.series.title}
              {data.seasonIndex != null && data.episodeIndex != null
                ? ` · S${data.seasonIndex}E${String(data.episodeIndex).padStart(2, '0')}`
                : ''}
            </button>
          ) : null}
          <h1 className="page-head__title">{data.title}</h1>
          {meta ? <p className="page-head__sub">{meta}</p> : null}
          {availability ? (
            <p
              className={`page-head__availability${missing ? ' is-missing' : ' is-upcoming'}`}
            >
              {missing
                ? 'Missing from your library'
                : `${availability} · Not yet in your library`}
            </p>
          ) : null}
          {data.overview ? (
            <div className="page-head__summary">
              <p className={`page-head__desc${canExpand && !expanded ? ' is-clamped' : ''}`}>
                {data.overview}
              </p>
              {canExpand ? (
                <button
                  type="button"
                  className="page-head__more"
                  data-focus
                  tabIndex={-1}
                  aria-expanded={expanded}
                  onClick={() => setExpanded((open) => !open)}
                >
                  {expanded ? 'See less' : 'See more'}
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="button-row" data-focus-row>
            {playItemId ? (
              <button
                type="button"
                className="button button--primary"
                data-focus
                data-testid="play"
                tabIndex={-1}
                onClick={() => play()}
              >
                {resuming ? 'Resume' : 'Play'}
              </button>
            ) : null}
            {trailer ? (
              <button
                type="button"
                className={playItemId ? 'button button--ghost' : 'button button--primary'}
                data-focus
                tabIndex={-1}
                onClick={() => onTrailer(trailer, data.title)}
              >
                Watch trailer
              </button>
            ) : null}
            {data.kind === 'episode' && data.series ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => onOpenSeries(data.series!.id, data.series!.title)}
              >
                View series
              </button>
            ) : null}
            {resuming ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => play(0)}
              >
                Start over
              </button>
            ) : null}
            <button
              type="button"
              className="button button--ghost button--icon"
              data-focus
              tabIndex={-1}
              aria-pressed={isFavourite}
              title={isFavourite ? 'Remove from favourites' : 'Add to favourites'}
              onClick={() => void toggleFavourite()}
              disabled={busy === 'favourite'}
            >
              {isFavourite ? (
                <HeartSolid width={20} height={20} strokeWidth={1.8} aria-hidden />
              ) : (
                <Heart width={20} height={20} strokeWidth={1.8} aria-hidden />
              )}
              <span>{isFavourite ? 'Favourited' : 'Favourite'}</span>
            </button>
            {canStopWatching ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => void toggleStopped()}
                disabled={busy === 'watching'}
                title={stopWatchingTitle}
              >
                {busy === 'watching' ? 'Saving…' : stopWatchingLabel}
              </button>
            ) : null}
            {data.available !== false && data.kind !== 'collection' ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => void toggleWatched()}
                disabled={busy === 'watched'}
              >
                {data.kind === 'series'
                  ? isWatched
                    ? 'Mark series unwatched'
                    : 'Mark series watched'
                  : isWatched
                    ? 'Mark unwatched'
                    : 'Mark watched'}
              </button>
            ) : null}
            {data.kind === 'series' && data.seasons.length > 1 && selectedSeason?.id ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => void toggleSeasonWatched()}
                disabled={busy === 'watched'}
                title={`${selectedSeason.title}: mark every episode watched or unwatched`}
              >
                {isSeasonWatched ? 'Mark season unwatched' : 'Mark season watched'}
              </button>
            ) : null}
            {data.kind === 'movie' || data.kind === 'series' || data.kind === 'episode' ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => void refreshMetadata()}
                disabled={busy === 'refresh'}
              >
                {busy === 'refresh' ? 'Refreshing…' : 'Refresh metadata'}
              </button>
            ) : null}
            {identifyKind ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() =>
                  onFixMatch({
                    id: data.id,
                    title: data.title,
                    kind: identifyKind,
                    providerIds: data.providerIds
                  })
                }
                title="Choose the right title when the metadata is missing or wrong"
              >
                Fix match
              </button>
            ) : null}
            {data.canDelete && data.available ? (
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => onDelete({ id: data.id, title: data.title, kind: data.kind })}
                title="Remove this item and its files from the server, for everyone"
              >
                Delete
              </button>
            ) : null}
          </div>
          {actionMessage ? <p className="page-head__sub">{actionMessage}</p> : null}
          {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}
        </div>
      </header>

      {data.kind === 'series' && data.seasons.length > 1 ? (
        <div className="tabs" role="tablist" data-focus-row>
          {data.seasons.map((season, index) => (
            <button
              key={season.id || season.index}
              type="button"
              role="tab"
              aria-selected={index === seasonIndex}
              className={`tab${index === seasonIndex ? ' is-active' : ''}`}
              data-focus
              tabIndex={-1}
              onClick={() => setSeasonIndex(index)}
            >
              {season.title}
            </button>
          ))}
        </div>
      ) : null}

      <ScreenScroll resetKey={`${itemId}:${seasonIndex}`}>
        {selectedSeason?.episodes.length && (data.kind === 'series' || data.kind === 'season') ? (
          <div className="grid grid--landscape" data-focus-row>
            {selectedSeason.episodes.map((episode) => (
              <Tile key={episode.id} card={episode} onSelect={onOpen} />
            ))}
          </div>
        ) : null}
        {data.rows.length ? (
          <div className="rows">
            {data.rows.map((row) => (
              <Row
                key={row.id}
                id={row.id}
                title={row.title}
                shape={row.shape}
                items={row.items}
                onSelect={onOpen}
              />
            ))}
          </div>
        ) : null}
      </ScreenScroll>
    </div>
  )
}

function DetailSkeleton({ card }: { card?: Card }): React.JSX.Element {
  return (
    <div className="screen screen--split" aria-busy="true">
      <header className="page-head">
        <div className="page-head__art">
          {card?.image ? <img className="page-head__bg" src={card.image} alt="" /> : null}
          <div className="page-head__shade" />
        </div>
        <div className="page-head__body">
          {card ? <h1 className="page-head__title">{card.title}</h1> : <SkeletonBlock className="skeleton--title" />}
          <SkeletonBlock className="skeleton--sub" />
          <SkeletonBlock className="skeleton--line" />
          <SkeletonBlock className="skeleton--line" />
        </div>
      </header>
      <div className="screen__scroll">
        <SkeletonRows rows={2} tiles={6} />
      </div>
    </div>
  )
}
