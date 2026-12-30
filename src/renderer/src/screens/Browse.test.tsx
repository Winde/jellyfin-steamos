// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowsePage, JellyfinApi, LibraryView } from '@shared/types'
import { Browse } from './Browse'

const library: LibraryView = {
  id: 'lib-movies',
  name: 'Movies',
  collectionType: 'movies',
  itemTypes: ['Movie']
}

afterEach(() => {
  cleanup()
})

describe('Browse filter', () => {
  it('reloads with the unwatched-only filter when toggled', async () => {
    const browseLibrary = vi.fn(
      async (_id: string, _sort: string, unwatchedOnly?: boolean): Promise<BrowsePage> => ({
        library,
        sort: 'newest',
        items: unwatchedOnly
          ? []
          : [
              {
                kind: 'movie',
                id: 'movie-1',
                title: 'First Light',
                image: null,
                shape: 'poster'
              }
            ],
        total: 1,
        start: 0
      })
    )
    window.jellyfin = {
      catalog: {
        browse: async () => ({ libraries: [library] }),
        browseLibrary
      }
    } as unknown as JellyfinApi

    render(<Browse onOpen={vi.fn()} />)

    expect(await screen.findByText('First Light')).toBeTruthy()
    const toggle = screen.getByRole('button', { name: 'Unwatched only' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(toggle)

    await waitFor(() =>
      expect(browseLibrary).toHaveBeenLastCalledWith('lib-movies', 'newest', true)
    )
    expect(await screen.findByText('Nothing unwatched in this library.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Unwatched only' }).getAttribute('aria-pressed')).toBe(
      'true'
    )
  })
})
