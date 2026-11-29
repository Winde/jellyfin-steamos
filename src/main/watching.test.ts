import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { WatchingStore } from './watching'

const directories: string[] = []

function directory(): string {
  const path = mkdtempSync(join(tmpdir(), 'jellyfin-watching-'))
  directories.push(path)
  return path
}

afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true })
})

describe('WatchingStore', () => {
  it('stops and resumes a series per account', () => {
    const path = directory()
    const store = new WatchingStore(() => path)
    store.stop('server:user-a', { id: 's1', kind: 'series', title: 'Ashfall' })
    store.stop('server:user-a', { id: 's2', kind: 'series', title: 'Orbital' })

    expect(store.list('server:user-a').map((entry) => entry.id)).toEqual(['s2', 's1'])
    expect(store.isStopped('server:user-a', 's1')).toBe(true)
    expect(store.isStopped('server:user-b', 's1')).toBe(false)

    store.resume('server:user-a', 's1')
    expect(store.ids('server:user-a')).toEqual(new Set(['s2']))
  })

  it('moves a repeated stop to the top and refreshes its title', () => {
    const path = directory()
    const store = new WatchingStore(() => path)
    store.stop('scope', { id: 's1', kind: 'series', title: 'Ashfall' })
    store.stop('scope', { id: 's2', kind: 'series', title: 'Orbital' })
    store.stop('scope', { id: 's1', kind: 'series', title: 'Ashfall (2024)' })

    expect(store.list('scope').map((entry) => [entry.id, entry.title])).toEqual([
      ['s1', 'Ashfall (2024)'],
      ['s2', 'Orbital']
    ])
  })

  it('falls back to a readable title for an empty name', () => {
    const path = directory()
    const store = new WatchingStore(() => path)
    store.stop('scope', { id: 's1', kind: 'series', title: '   ' })
    expect(store.list('scope')[0].title).toBe('TV series')
  })

  it('keeps movies and series in one list', () => {
    const path = directory()
    const store = new WatchingStore(() => path)
    store.stop('scope', { id: 'm1', kind: 'movie', title: 'Harbour Lights' })
    expect(store.list('scope')[0]).toMatchObject({
      id: 'm1',
      kind: 'movie',
      title: 'Harbour Lights'
    })
  })

  it('treats older entries without a kind as series', () => {
    const path = directory()
    writeFileSync(
      join(path, 'watching.json'),
      JSON.stringify({
        version: 1,
        accounts: { scope: [{ id: 's1', title: 'Ashfall', stoppedAt: 1 }] }
      })
    )
    expect(new WatchingStore(() => path).list('scope')[0].kind).toBe('series')
  })

  it('reloads from disk and ignores corrupt data', () => {
    const path = directory()
    new WatchingStore(() => path).stop('scope', {
      id: 's1',
      kind: 'series',
      title: 'Ashfall'
    })

    const reloaded = new WatchingStore(() => path)
    expect(reloaded.list('scope')).toHaveLength(1)
    expect(reloaded.list('scope')[0].title).toBe('Ashfall')

    writeFileSync(join(path, 'watching.json'), '{not json')
    expect(new WatchingStore(() => path).list('scope')).toEqual([])
  })
})
