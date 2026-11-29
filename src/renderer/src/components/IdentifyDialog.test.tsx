// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IdentifyTarget, JellyfinApi, RemoteMatch } from '@shared/types'
import { IdentifyDialog } from './IdentifyDialog'

const target: IdentifyTarget = {
  id: 'series-1',
  title: 'Blade Runner 2099',
  kind: 'series',
  providerIds: {}
}

const match: RemoteMatch = {
  key: 'TheMovieDb:Tmdb:171802',
  name: 'Blade Runner 2099',
  year: 2026,
  provider: 'TheMovieDb',
  overview: 'Fifty years after the events of Blade Runner 2049.',
  image: null,
  providerIds: { Tmdb: '171802' },
  payload: { Name: 'Blade Runner 2099', ProviderIds: { Tmdb: '171802' } }
}

let search: ReturnType<typeof vi.fn>
let apply: ReturnType<typeof vi.fn>

beforeEach(() => {
  search = vi.fn(async () => [match])
  apply = vi.fn(async () => undefined)
  window.jellyfin = { identify: { search, apply } } as unknown as JellyfinApi
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
})

describe('IdentifyDialog', () => {
  it('searches with the item title and applies the chosen match', async () => {
    const onClose = vi.fn()
    const onMatched = vi.fn()
    render(<IdentifyDialog target={target} onClose={onClose} onMatched={onMatched} />)

    const result = await screen.findByRole('button', { name: /Blade Runner 2099 \(2026\)/ })
    expect(search).toHaveBeenCalledWith('series', 'Blade Runner 2099')
    expect(result.textContent).toContain('TheMovieDb')

    fireEvent.click(result)
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(apply).toHaveBeenCalledWith('series-1', match)
    expect(onMatched).toHaveBeenCalledTimes(1)
  })

  it('keeps the dialog open with the administrator message when the server refuses', async () => {
    apply.mockRejectedValue(new Error('A Jellyfin administrator account is required to fix a match.'))
    const onClose = vi.fn()
    render(<IdentifyDialog target={target} onClose={onClose} onMatched={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: /Blade Runner 2099 \(2026\)/ }))

    expect(
      await screen.findByText('A Jellyfin administrator account is required to fix a match.')
    ).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('marks the item’s current match', async () => {
    render(
      <IdentifyDialog
        target={{ ...target, providerIds: { Tmdb: '171802' } }}
        onClose={vi.fn()}
        onMatched={vi.fn()}
      />
    )

    const result = await screen.findByRole('button', { name: /Blade Runner 2099 \(2026\)/ })
    expect(result.textContent).toContain('Current match')
  })
})
