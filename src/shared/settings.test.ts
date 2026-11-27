import { describe, expect, it } from 'vitest'
import { DEFAULT_HOME_ORDER, normalizeHiddenRows, normalizeHomeOrder } from './settings'

describe('home row order', () => {
  it('default order includes the recently added episodes shelf', () => {
    expect(DEFAULT_HOME_ORDER).toContain('latest-episodes')
  })
  it('keeps a known custom order', () => {
    const order = ['favourites', 'media', 'continue', 'nextup', 'latest-episodes', 'latest-movies']
    expect(normalizeHomeOrder(order)).toEqual(order)
  })

  it('ignores unknown ids and inserts new shelves next to their default neighbour', () => {
    expect(normalizeHomeOrder(['media', 'bogus'])).toEqual([
      'continue',
      'nextup',
      'media',
      'latest-movies',
      'latest-episodes',
      'favourites'
    ])
  })

  it('falls back to the default for malformed values', () => {
    expect(normalizeHomeOrder(null)).toEqual([...DEFAULT_HOME_ORDER])
    expect(normalizeHomeOrder('nope')).toEqual([...DEFAULT_HOME_ORDER])
  })

  it('keeps only known, unique hidden ids', () => {
    expect(normalizeHiddenRows(['continue', 'bogus', 'continue'])).toEqual(['continue'])
    expect(normalizeHiddenRows(null)).toEqual([])
  })
})
