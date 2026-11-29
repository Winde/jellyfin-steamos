// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemDetail, JellyfinApi } from '@shared/types'
import { Detail, clearDetailCache } from './Detail'

function movie(canDelete: boolean): ItemDetail {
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
    canDelete,
    seasons: [],
    people: [],
    similar: [],
    collection: null,
    rows: []
  }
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
})
