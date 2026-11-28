import { describe, expect, it } from 'vitest'
import type { Row } from '@shared/types'
import { filterHomeRows } from './home-rows'

function card(id: string, watched: boolean) {
  return {
    kind: 'movie' as const,
    id,
    title: id,
    image: null,
    shape: 'poster' as const,
    watched
  }
}

const rows: Row[] = [
  { id: 'continue', title: 'Continue watching', shape: 'landscape', items: [card('a', false)] },
  {
    id: 'latest-movies',
    title: 'Recently added movies',
    shape: 'poster',
    items: [card('b', true), card('c', false)]
  },
  { id: 'favourites', title: 'Favourites', shape: 'poster', items: [card('d', true)] },
  { id: 'media', title: 'My media', shape: 'wide', items: [{ ...card('lib', false), kind: 'library' }] }
]

describe('filterHomeRows', () => {
  it('removes hidden shelves', () => {
    const result = filterHomeRows(rows, ['favourites'], [])
    expect(result.map((row) => row.id)).toEqual(['continue', 'latest-movies', 'media'])
  })

  it('removes watched cards only from the configured shelves', () => {
    const result = filterHomeRows(rows, [], ['latest-movies'])
    expect(result.find((row) => row.id === 'latest-movies')?.items.map((item) => item.id)).toEqual([
      'c'
    ])
    expect(result.find((row) => row.id === 'favourites')?.items.map((item) => item.id)).toEqual([
      'd'
    ])
  })

  it('removes a shelf that became empty and keeps library cards', () => {
    const result = filterHomeRows(rows, [], ['favourites', 'media'])
    expect(result.map((row) => row.id)).toEqual(['continue', 'latest-movies', 'media'])
  })
})
