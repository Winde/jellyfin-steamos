import { describe, expect, it, vi } from 'vitest'
import type { TrailerLibrary } from './trailers'
import { TrailerService, youtubeIdFromUrl } from './trailers'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function service(options: {
  trailers?: { url: string; name?: string }[]
  key?: string | null
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
  now?: () => number
} = {}): {
  find: TrailerService['find']
  libraryCalls: string[]
  fetch: ReturnType<typeof vi.fn>
} {
  const libraryCalls: string[] = []
  const library: TrailerLibrary = {
    remoteTrailers: async (id) => {
      libraryCalls.push(id)
      return options.trailers ?? []
    }
  }
  const fetchMock = vi.fn(
    options.fetchImpl ??
      (async () =>
        json({
          results: [
            {
              key: 'officialTrailer',
              name: 'Official trailer',
              site: 'YouTube',
              type: 'Trailer',
              official: true,
              iso_639_1: 'en'
            }
          ]
        }))
  )
  const finder = new TrailerService({
    library,
    secrets: { get: () => (options.key === undefined ? 'key' : options.key) },
    fetchImpl: fetchMock,
    now: options.now
  })
  return { find: (query) => finder.find(query), libraryCalls, fetch: fetchMock }
}

describe('youtubeIdFromUrl', () => {
  it('reads watch, short, embed and shorts links', () => {
    expect(youtubeIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(youtubeIdFromUrl('https://youtu.be/dQw4w9WgXcQ?t=10')).toBe('dQw4w9WgXcQ')
    expect(youtubeIdFromUrl('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).toBe(
      'dQw4w9WgXcQ'
    )
    expect(youtubeIdFromUrl('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
  })

  it('rejects other hosts and malformed ids', () => {
    expect(youtubeIdFromUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(youtubeIdFromUrl('https://www.youtube.com/watch?v=short')).toBeNull()
    expect(youtubeIdFromUrl('not a url')).toBeNull()
  })
})

describe('trailer lookup', () => {
  it('uses the library trailer before asking TMDb', async () => {
    const { find, libraryCalls, fetch } = service({
      trailers: [{ url: 'https://www.youtube.com/watch?v=libTrailer1', name: 'Library trailer' }]
    })

    const result = await find({
      title: 'Ashfall',
      kind: 'series',
      itemId: 'episode-1',
      seriesId: 'series-1',
      tmdbId: '9001'
    })

    expect(result).toEqual({
      youtubeId: 'libTrailer1',
      title: 'Library trailer',
      source: 'jellyfin'
    })
    expect(libraryCalls).toEqual(['episode-1'])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('falls back to the series trailer when the episode has none', async () => {
    const library: TrailerLibrary = {
      remoteTrailers: async (id) =>
        id === 'series-1'
          ? [{ url: 'https://youtu.be/seriesTrail', name: 'Series trailer' }]
          : []
    }
    const finder = new TrailerService({
      library,
      secrets: { get: () => null },
      fetchImpl: vi.fn()
    })

    expect(
      await finder.find({ title: 'Ashfall', kind: 'episode', itemId: 'episode-1', seriesId: 'series-1' })
    ).toEqual({ youtubeId: 'seriesTrail', title: 'Series trailer', source: 'jellyfin' })
  })

  it('asks TMDb for an external title and prefers an official trailer', async () => {
    const { find, fetch, libraryCalls } = service({
      fetchImpl: async () =>
        json({
          results: [
            {
              key: 'teaserVideo',
              name: 'Teaser',
              site: 'YouTube',
              type: 'Teaser',
              official: true,
              iso_639_1: 'en'
            },
            {
              key: 'unofficial1',
              name: 'Fan trailer',
              site: 'YouTube',
              type: 'Trailer',
              official: false,
              iso_639_1: 'en'
            },
            {
              key: 'officialTrl',
              name: 'Official trailer',
              site: 'YouTube',
              type: 'Trailer',
              official: true,
              iso_639_1: 'en'
            },
            {
              key: 'notYoutube',
              name: 'Vimeo',
              site: 'Vimeo',
              type: 'Trailer',
              official: true
            }
          ]
        })
    })

    const result = await find({ title: 'The Glass Tide', kind: 'movie', tmdbId: '501' })

    expect(result).toEqual({ youtubeId: 'officialTrl', title: 'Official trailer', source: 'tmdb' })
    expect(libraryCalls).toEqual([])
    const requested = String(fetch.mock.calls[0]?.[0])
    expect(requested).toContain('/movie/501/videos')
    expect(requested).toContain('api_key=key')
  })

  it('accepts a TMDb v4 read token as a bearer header', async () => {
    const token = 'eyJhbGciOiJIUzI1NiJ9.test'
    const { find, fetch } = service({ key: token })

    await find({ title: 'Ashfall', kind: 'series', tmdbId: '9001' })

    const init = fetch.mock.calls[0]?.[1] as RequestInit | undefined
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/tv/9001/videos')
  })

  it('returns null without a TMDb key and caches the answer', async () => {
    let now = 0
    const { find, fetch } = service({ key: null, now: () => now })
    const query = { title: 'The Glass Tide', kind: 'movie' as const, tmdbId: '501' }

    expect(await find(query)).toBeNull()
    now += 60_000
    expect(await find(query)).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
