import { describe, expect, it } from 'vitest'
import { youtubeEmbedUrl } from './trailer'

describe('youtubeEmbedUrl', () => {
  it('sends the app origin with the embed', () => {
    expect(youtubeEmbedUrl('dQw4w9WgXcQ', 'http://127.0.0.1:43123')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&modestbranding=1&origin=http%3A%2F%2F127.0.0.1%3A43123'
    )
  })

  it('omits an opaque file origin', () => {
    expect(youtubeEmbedUrl('dQw4w9WgXcQ', 'null')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&modestbranding=1'
    )
  })
})
