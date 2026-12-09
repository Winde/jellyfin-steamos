// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { youtubeEmbedUrl } from '../lib/trailer'
import { TrailerDialog } from './TrailerDialog'

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
})

describe('trailer dialog', () => {
  it('embeds the YouTube player and closes from its button', () => {
    const onClose = vi.fn()
    render(
      <TrailerDialog
        title="Ashfall"
        trailer={{ youtubeId: 'dQw4w9WgXcQ', title: 'Official trailer', source: 'tmdb' }}
        onClose={onClose}
      />
    )

    const frame = screen.getByTitle('Ashfall trailer')
    expect(frame.getAttribute('src')).toBe(
      youtubeEmbedUrl('dQw4w9WgXcQ', window.location.origin)
    )
    expect(document.querySelector('.trailer__source')?.textContent).toBe(
      'Official trailer · YouTube · TMDb'
    )
    expect(screen.getByRole('link', { name: 'Open on YouTube' }).getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('names the library when the server supplied the trailer', () => {
    render(
      <TrailerDialog
        title="Ashfall"
        trailer={{ youtubeId: 'dQw4w9WgXcQ', title: 'Ashfall', source: 'jellyfin' }}
        onClose={vi.fn()}
      />
    )
    expect(document.querySelector('.trailer__source')?.textContent).toBe(
      'YouTube · Jellyfin library'
    )
  })
})
