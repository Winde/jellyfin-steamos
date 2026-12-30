// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemDetail, JellyfinApi } from '@shared/types'
import { Detail, clearDetailCache } from './Detail'

function detail(overrides: Partial<ItemDetail> = {}): ItemDetail {
  return {
    id: 'movie-1',
    kind: 'movie',
    title: 'First Light',
    overview: 'A film.',
    year: 2020,
    minutes: 90,
    rating: 'PG-13',
    genres: ['Drama'],
    providerIds: {},
    image: null,
    image2x: null,
    favourite: false,
    watched: false,
    stoppedWatching: false,
    resumeAt: 0,
    playItemId: 'movie-1',
    series: null,
    seasonIndex: null,
    episodeIndex: null,
    premiereDate: null,
    available: true,
    canDelete: true,
    seasons: [],
    people: [],
    similar: [],
    collection: null,
    rows: [],
    ...overrides
  }
}

function movie(canDelete: boolean): ItemDetail {
  return detail({ canDelete })
}

function series(): ItemDetail {
  return detail({
    id: 'series-1',
    kind: 'series',
    title: 'Ashfall',
    minutes: null,
    resumeAt: 0,
    playItemId: 'episode-1',
    seasons: [
      {
        id: 'season-1',
        title: 'Season 1',
        index: 1,
        watched: false,
        episodes: [
          {
            kind: 'episode',
            id: 'episode-1',
            title: 'Arrival',
            image: null,
            shape: 'landscape',
            watched: false
          }
        ]
      }
    ]
  })
}

function mount(canDelete: boolean): { onDelete: ReturnType<typeof vi.fn> } {
  const load = vi.fn(async () => movie(canDelete))
  window.jellyfin = { catalog: { item: load } } as unknown as JellyfinApi
  const onDelete = vi.fn()
  render(
    <Detail
      itemId="movie-1"
      onOpen={vi.fn()}
      onOpenSeries={vi.fn()}
      onPlay={vi.fn()}
      onFixMatch={vi.fn()}
      onDelete={onDelete}
      onTrailer={vi.fn()}
    />
  )
  return { onDelete }
}

beforeEach(() => {
  clearDetailCache()
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
})

describe('Detail delete action', () => {
  it('offers Delete when the server allows it and asks the app to confirm', async () => {
    const { onDelete } = mount(true)

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))

    expect(onDelete).toHaveBeenCalledWith({
      id: 'movie-1',
      title: 'First Light',
      kind: 'movie'
    })
  })

  it('shows no Delete control when the server sets CanDelete false', async () => {
    mount(false)

    await screen.findByTestId('play')
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })

  it('marks a whole series watched and unwatched', async () => {
    const mark = vi.fn(async (_id: string, watched: boolean) => watched)
    window.jellyfin = {
      catalog: { item: vi.fn(async () => series()) },
      watch: { mark }
    } as unknown as JellyfinApi
    const onDataChanged = vi.fn()
    render(
      <Detail
        itemId="series-1"
        onOpen={vi.fn()}
        onOpenSeries={vi.fn()}
        onPlay={vi.fn()}
        onFixMatch={vi.fn()}
        onDelete={vi.fn()}
        onTrailer={vi.fn()}
        onDataChanged={onDataChanged}
      />
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Mark series watched' }))
    expect(mark).toHaveBeenCalledWith('series-1', true)
    await screen.findByRole('button', { name: 'Mark series unwatched' })
    expect(onDataChanged).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Mark season watched' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Mark series unwatched' }))
    expect(mark).toHaveBeenLastCalledWith('series-1', false)
  })

  it('marks the selected season watched and unwatched when there are season tabs', async () => {
    const item = series()
    item.seasons[0].watched = true
    item.seasons.push({
      id: 'season-2',
      title: 'Season 2',
      index: 2,
      watched: false,
      episodes: []
    })
    const mark = vi.fn(async (_id: string, watched: boolean) => watched)
    window.jellyfin = {
      catalog: { item: vi.fn(async () => item) },
      watch: { mark }
    } as unknown as JellyfinApi
    render(
      <Detail
        itemId="series-1"
        onOpen={vi.fn()}
        onOpenSeries={vi.fn()}
        onPlay={vi.fn()}
        onFixMatch={vi.fn()}
        onDelete={vi.fn()}
        onTrailer={vi.fn()}
      />
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Mark season unwatched' }))
    expect(mark).toHaveBeenCalledWith('season-1', false)
    await screen.findByRole('button', { name: 'Mark season watched' })

    fireEvent.click(screen.getByRole('button', { name: 'Mark season watched' }))
    expect(mark).toHaveBeenLastCalledWith('season-1', true)
  })

  it('offers a trailer when the lookup finds one', async () => {
    const find = vi.fn().mockResolvedValue({
      youtubeId: 'dQw4w9WgXcQ',
      title: 'Official trailer',
      source: 'tmdb'
    })
    window.jellyfin = {
      catalog: { item: vi.fn(async () => movie(true)) },
      trailers: { find }
    } as unknown as JellyfinApi
    const onTrailer = vi.fn()
    render(
      <Detail
        itemId="movie-1"
        onOpen={vi.fn()}
        onOpenSeries={vi.fn()}
        onPlay={vi.fn()}
        onFixMatch={vi.fn()}
        onDelete={vi.fn()}
        onTrailer={onTrailer}
      />
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Watch trailer' }))
    expect(find).toHaveBeenCalledWith({
      title: 'First Light',
      kind: 'movie',
      tmdbId: null,
      itemId: 'movie-1',
      seriesId: null
    })
    expect(onTrailer).toHaveBeenCalledWith(
      { youtubeId: 'dQw4w9WgXcQ', title: 'Official trailer', source: 'tmdb' },
      'First Light'
    )
  })
})
