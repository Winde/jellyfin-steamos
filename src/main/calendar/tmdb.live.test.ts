import { describe, expect, it } from 'vitest'
import { TmdbSource } from './tmdb'

const key = process.env.TMDB_API_KEY

describe.skipIf(!key)('TMDb movie source live check', () => {
  it('returns the three-month digital release set', async () => {
    const source = new TmdbSource()
    const months = [
      { from: '2026-12-01', to: '2026-12-31' },
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-02-01', to: '2027-02-28' }
    ]
    const summary = []
    for (const window of months) {
      const result = await source.movies(window, key as string, '2026-11-30', 'US')
      summary.push({
        month: window.from.slice(0, 7),
        count: result.events.length,
        first: result.events.slice(0, 5).map((event) => `${event.day} ${event.title}`)
      })
    }
    console.log(JSON.stringify(summary, null, 2))
    expect(summary[0].count).toBeGreaterThan(0)
  }, 180_000)
})
