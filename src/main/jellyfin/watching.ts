import type { Card, HomeRowShape, WatchingSortRule } from '@shared/types'
import { shortDate } from '@shared/day'
import { episodeLabel, toCard } from './map'
import type { BaseItem } from './types'

/** How many series the row draws. Long enough that waiting shows survive the cap. */
export const WATCHING_LIMIT = 40

export type WatchingState = 'continue' | 'next' | 'missing' | 'upcoming'

export interface WatchingEntry {
  seriesId: string
  state: WatchingState
  title: string
  /** Milliseconds of the most recent play, for ordering. */
  lastPlayedAt: number
  /** Premiere of the next/missing/upcoming episode, for the air-date rule. */
  nextPremiereAt: number | null
  /** Card subtitle, e.g. "Next: S2E04", "Missing: S2E05 - Air Date 5 Dec". */
  label: string | null
}

interface EpisodePosition {
  /** Premiere time in milliseconds, when the server knows it. */
  date: number | null
  season: number
  episode: number
}

function dateOf(value: string | undefined): number | null {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

function positionOf(item: BaseItem): EpisodePosition {
  return {
    date: dateOf(item.PremiereDate),
    season: item.ParentIndexNumber ?? 0,
    episode: item.IndexNumber ?? 0
  }
}

function comparePosition(a: EpisodePosition, b: EpisodePosition): number {
  // Episode order is what "after the last watched episode" means. Premiere
  // dates only break ties (duplicate numbering) or fill in missing numbers.
  if (a.season !== b.season) return a.season - b.season
  if (a.episode !== b.episode) return a.episode - b.episode
  if (a.date !== null && b.date !== null) return a.date - b.date
  return 0
}

function isUpcoming(item: BaseItem): boolean {
  const time = dateOf(item.PremiereDate)
  return time !== null && time > Date.now()
}

function labelFor(state: WatchingState, episode: BaseItem): string {
  const label = episodeLabel(episode)
  const prefix =
    state === 'continue'
      ? 'Continue'
      : state === 'next'
        ? 'Next'
        : state === 'upcoming'
          ? 'Upcoming'
          : 'Missing'
  const base = label ? `${prefix}: ${label}` : prefix
  if (state !== 'missing' && state !== 'upcoming') return base
  const date = shortDate(episode.PremiereDate)
  if (!date) return base
  return `${base} - ${state === 'missing' ? `Air Date ${date}` : `Airs ${date}`}`
}

function isPlayable(entry: WatchingEntry): boolean {
  return entry.state === 'continue' || entry.state === 'next'
}

function airDateRank(entry: WatchingEntry): number {
  // A ready-now episode counts as arriving now, ahead of any dated waiting item.
  if (isPlayable(entry)) return -1
  return entry.nextPremiereAt ?? Number.MAX_SAFE_INTEGER
}

function compareRule(rule: WatchingSortRule, a: WatchingEntry, b: WatchingEntry): number {
  switch (rule) {
    case 'pending':
      return Number(!isPlayable(a)) - Number(!isPlayable(b))
    case 'inProgress':
      return Number(a.state !== 'continue') - Number(b.state !== 'continue')
    case 'lastPlayed':
      return b.lastPlayedAt - a.lastPlayedAt
    case 'airDate':
      return airDateRank(a) - airDateRank(b)
    case 'title':
      return a.title.localeCompare(b.title)
  }
}

/** Apply the rule list in precedence order; the first difference wins. */
export function sortWatchingEntries(
  entries: readonly WatchingEntry[],
  rules: readonly WatchingSortRule[]
): WatchingEntry[] {
  const sorted = [...entries]
  sorted.sort((a, b) => {
    for (const rule of rules) {
      const compared = compareRule(rule, a, b)
      if (compared !== 0) return compared
    }
    return a.title.localeCompare(b.title) || a.seriesId.localeCompare(b.seriesId)
  })
  return sorted
}

/**
 * Series with something still ahead of the last episode watched.
 *
 * Next Up covers a playable next episode. Virtual episodes cover the caught-up
 * case: a show with an announced or missing episode after the furthest watched
 * episode is still being watched, even when nothing can be played right now.
 * Only series with playback history are candidates, so an announced show the
 * viewer has never started does not appear.
 */
export function watchingEntries(
  nextUp: readonly BaseItem[],
  played: readonly BaseItem[],
  virtual: readonly BaseItem[],
  stopped: ReadonlySet<string> = new Set(),
  rules: readonly WatchingSortRule[] = []
): WatchingEntry[] {
  const activity = new Map<string, { lastPlayedAt: number; furthest: EpisodePosition }>()
  for (const item of played) {
    const seriesId = item.SeriesId
    if (!seriesId) continue
    const at = dateOf(item.UserData?.LastPlayedDate) ?? 0
    const position = positionOf(item)
    const current = activity.get(seriesId)
    if (!current) {
      activity.set(seriesId, { lastPlayedAt: at, furthest: position })
      continue
    }
    if (at > current.lastPlayedAt) current.lastPlayedAt = at
    if (comparePosition(position, current.furthest) > 0) current.furthest = position
  }

  const nextBySeries = new Map<string, BaseItem>()
  for (const episode of nextUp) {
    if (episode.LocationType === 'Virtual') continue
    if (!episode.SeriesId || nextBySeries.has(episode.SeriesId)) continue
    nextBySeries.set(episode.SeriesId, episode)
  }

  // The nearest virtual episode after the furthest watched episode, per series.
  const virtualNext = new Map<string, BaseItem>()
  for (const episode of virtual) {
    const seriesId = episode.SeriesId
    if (!seriesId || stopped.has(seriesId)) continue
    const seen = activity.get(seriesId)
    if (!seen) continue
    const position = positionOf(episode)
    if (comparePosition(position, seen.furthest) <= 0) continue
    const current = virtualNext.get(seriesId)
    if (!current || comparePosition(position, positionOf(current)) < 0) {
      virtualNext.set(seriesId, episode)
    }
  }

  const entries: WatchingEntry[] = []
  const seen = new Set<string>()
  const add = (seriesId: string, episode: BaseItem, state: WatchingState): void => {
    if (stopped.has(seriesId) || seen.has(seriesId)) return
    seen.add(seriesId)
    entries.push({
      seriesId,
      state,
      title: episode.SeriesName?.trim() || episode.Name?.trim() || 'Series',
      lastPlayedAt: activity.get(seriesId)?.lastPlayedAt ?? 0,
      nextPremiereAt: dateOf(episode.PremiereDate),
      label: labelFor(state, episode)
    })
  }

  // Next Up wins when a series has both a playable next episode and a virtual
  // one further out: the playable episode is what the viewer should do next.
  for (const [seriesId, episode] of nextBySeries) {
    const resuming = (episode.UserData?.PlaybackPositionTicks ?? 0) > 0
    add(seriesId, episode, resuming ? 'continue' : 'next')
  }
  for (const [seriesId, episode] of virtualNext) {
    add(seriesId, episode, isUpcoming(episode) ? 'upcoming' : 'missing')
  }

  return sortWatchingEntries(entries, rules).slice(0, WATCHING_LIMIT)
}

/** Series cards for the watching entries, preserving the entry order. */
export function buildWatchingCards(
  serverUrl: string,
  series: readonly BaseItem[],
  entries: readonly WatchingEntry[],
  shape: HomeRowShape = 'poster'
): Card[] {
  const seriesById = new Map<string, BaseItem>()
  for (const item of series) {
    if (!item.Id) continue
    if (item.Type && item.Type !== 'Series') continue
    seriesById.set(item.Id, item)
  }

  const cards: Card[] = []
  for (const entry of entries) {
    const item = seriesById.get(entry.seriesId)
    if (!item) continue
    const card = toCard(serverUrl, item, shape)
    // Every entry has an episode still ahead of the last watched one, so the
    // series is not "watched" for this shelf even when all available files are.
    card.watched = false
    card.subtitle = entry.label ?? undefined
    cards.push(card)
  }
  return cards
}

/** Remove every card that belongs to a stopped series or movie. */
export function filterStopped(cards: readonly Card[], stopped: ReadonlySet<string>): Card[] {
  if (!stopped.size) return cards.slice()
  return cards.filter((card) => {
    if ((card.kind === 'series' || card.kind === 'movie') && stopped.has(card.id)) return false
    return !card.seriesId || !stopped.has(card.seriesId)
  })
}
