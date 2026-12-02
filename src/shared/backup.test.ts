import { describe, expect, it } from 'vitest'
import frozenV1 from './__fixtures__/backup-v1.json'
import { BACKUP_FORMAT, parseBackup, sectionsInBackup } from './backup'

/**
 * These tests are frozen. `backup-v1.json` is a file shape that has shipped.
 * Never edit the fixture or these expectations to fit new code: add a new
 * version and a new fixture instead. The uglier duplicate shapes below are the
 * point — they are what an old file on a viewer's disk still looks like.
 */
describe('backup format v1 (frozen)', () => {
  it('reads the shipped v1 fixture with the same meaning', () => {
    const backup = parseBackup(frozenV1)

    expect(backup.format).toBe(BACKUP_FORMAT)
    expect(backup.version).toBe(1)
    expect(backup.exportedAt).toBe('2026-12-02T18:30:00.000Z')
    expect(backup.appVersion).toBe('1.2.0')
    expect(backup.account).toEqual({
      serverId: 'a1b2c3',
      serverName: 'Living Room',
      userId: 'u-42',
      userName: 'carlo'
    })

    expect(backup.data.settings).toMatchObject({
      maxBitrate: 40_000_000,
      autoplayNext: false,
      preferredAudioLanguages: ['en', 'es'],
      preferredSubtitleLanguages: [
        { language: 'en', show: true },
        { language: 'de', show: false }
      ],
      hiddenHomeRows: ['nextup'],
      hideWatchedRows: ['continue'],
      homeRowShapes: { continue: 'poster', 'latest-movies': 'landscape' },
      railLibraries: ['lib-tv', 'lib-movies'],
      hdrMode: 'force',
      playerEngine: 'mpv',
      calendar: {
        enabled: true,
        view: 'premieres',
        weekStart: 'sunday',
        hiddenNetworks: ['Disney+'],
        statuses: ['available', 'upcoming'],
        tvmaze: true,
        homePremieres: true
      }
    })
    expect(backup.data.settings?.homeOrder).toEqual([
      'continue',
      'watching',
      'nextup',
      'upcoming',
      'media',
      'latest-movies',
      'latest-episodes',
      'favourites'
    ])
    expect(backup.data.settings?.watchingSort).toEqual([
      { rule: 'pending', enabled: true },
      { rule: 'lastPlayed', enabled: true },
      { rule: 'inProgress', enabled: false },
      { rule: 'airDate', enabled: false },
      { rule: 'title', enabled: false }
    ])

    expect(backup.data.calendarInterests).toEqual([
      {
        id: 'tvmaze:42',
        title: 'The Far Shore',
        ids: { tvdb: '4242', tvmaze: '42' }
      },
      { id: 'tmdb:9001', title: 'Ashfall', ids: { tmdb: '9001' } }
    ])
    expect(backup.data.calendarHidden).toEqual([
      { id: 'series-1', title: 'Ashfall' },
      { id: 'series-2', title: 'Returning Show' }
    ])
    expect(backup.data.stopped).toEqual([
      {
        id: 'series-3',
        kind: 'series',
        title: 'The Long Winter',
        stoppedAt: 1764700000000
      },
      {
        id: 'movie-9',
        kind: 'movie',
        title: 'A Quiet Film',
        stoppedAt: 1764600000000
      }
    ])
  })

  it('still reports exactly the v1 sections the fixture contains', () => {
    expect(sectionsInBackup(parseBackup(frozenV1))).toEqual([
      'settings',
      'calendarInterests',
      'calendarHidden',
      'stopped'
    ])
  })

  it('keeps absent sections absent instead of inventing empty data', () => {
    const backup = parseBackup({
      format: BACKUP_FORMAT,
      version: 1,
      data: { calendarHidden: [] }
    })
    expect(sectionsInBackup(backup)).toEqual(['calendarHidden'])
    expect(backup.data.calendarHidden).toEqual([])
    expect(backup.data.settings).toBeUndefined()
    expect(backup.data.calendarInterests).toBeUndefined()
    expect(backup.data.stopped).toBeUndefined()
  })

  it('ignores fields and sections a newer v1 writer added', () => {
    const backup = parseBackup({
      ...frozenV1,
      futureRoot: true,
      data: { ...frozenV1.data, futureSection: ['ignored'] }
    })
    expect(backup.data.settings?.maxBitrate).toBe(40_000_000)
    expect(sectionsInBackup(backup)).not.toContain('futureSection')
  })
})

describe('backup format guard rails', () => {
  it('refuses a file that is not a Jellyfin TV backup', () => {
    expect(() => parseBackup({ version: 1, data: {} })).toThrow(/not a Jellyfin TV backup/)
  })

  it('refuses a format version it does not understand', () => {
    expect(() => parseBackup({ ...frozenV1, version: 99 })).toThrow(/newer version/)
  })

  it('refuses an invalid version', () => {
    expect(() => parseBackup({ ...frozenV1, version: 'one' })).toThrow(/valid format version/)
    expect(() => parseBackup({ ...frozenV1, version: 0 })).toThrow(/valid format version/)
  })

  it('normalizes a hand-written old settings shape', () => {
    const backup = parseBackup({
      format: BACKUP_FORMAT,
      version: 1,
      data: {
        settings: {
          preferredAudioLanguage: 'spa',
          preferredSubtitleLanguage: 'eng',
          hdrEnabled: false,
          calendar: {
            unit: 'episode',
            networks: ['2739', '213']
          }
        }
      }
    })
    expect(backup.data.settings?.preferredAudioLanguages).toEqual(['es'])
    expect(backup.data.settings?.preferredSubtitleLanguages).toEqual([
      { language: 'en', show: true }
    ])
    expect(backup.data.settings?.hdrMode).toBe('off')
    expect(backup.data.settings?.calendar.view).toBe('all')
    expect(backup.data.settings?.calendar.hiddenNetworks).toEqual([])
  })
})
