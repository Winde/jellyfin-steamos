import { describe, expect, it } from 'vitest'
import type { SessionInfo, Settings } from '@shared/types'
import { defaultCalendarSettings } from '@shared/calendar'
import { DEFAULT_HOME_ORDER, defaultWatchingSort } from '@shared/settings'
import {
  aboutSummary,
  accountSummary,
  bitrateLabel,
  homeSummary,
  languagesSummary,
  playbackSummary,
  serverSummary
} from './summaries'

function settings(overrides: Partial<Settings> = {}): Settings {
  return {
    maxBitrate: 120_000_000,
    autoplayNext: true,
    preferredAudioLanguages: [],
    preferredSubtitleLanguages: [],
    homeOrder: [...DEFAULT_HOME_ORDER],
    hiddenHomeRows: [],
    hideWatchedRows: [],
    homeRowShapes: {},
    watchingSort: defaultWatchingSort(),
    railLibraries: null,
    hdrMode: 'auto',
    playerEngine: 'web',
    calendar: defaultCalendarSettings(),
    ...overrides
  }
}

const session: SessionInfo = {
  signedIn: true,
  server: { url: 'http://tv', name: 'Jellyfin', version: '10.10.7', id: 's1' },
  user: { id: 'u1', name: 'carlo', serverName: 'Jellyfin' },
  storage: 'keyring'
}

describe('settings summaries', () => {
  it('names the playback choices', () => {
    expect(playbackSummary(settings())).toBe('120 Mbps · Web · HDR auto')
    expect(
      playbackSummary(settings({ maxBitrate: 80_000_000, playerEngine: 'mpv', hdrMode: 'force' }))
    ).toBe('80 Mbps · Native · HDR forced')
    expect(bitrateLabel(32_000_000)).toBe('32 Mbps')
  })

  it('summarises language precedence', () => {
    expect(languagesSummary(settings())).toBe('Server audio · subtitles off')
    expect(
      languagesSummary(
        settings({
          preferredAudioLanguages: ['en', 'fr'],
          preferredSubtitleLanguages: [
            { language: 'en', show: true },
            { language: 'fr', show: false }
          ]
        })
      )
    ).toBe('English first · 1 subtitle on')
  })

  it('counts visible shelves and rail libraries', () => {
    const libraries = [
      { id: 'movies', name: 'Movies', collectionType: 'movies', itemTypes: [] },
      { id: 'shows', name: 'Shows', collectionType: 'tvshows', itemTypes: [] }
    ]
    expect(homeSummary(settings({ hiddenHomeRows: ['continue'] }), libraries)).toBe(
      '7 shelves · 2 libraries in rail'
    )
    expect(homeSummary(settings({ railLibraries: ['movies'] }), libraries)).toBe(
      '8 shelves · 1 library in rail'
    )
  })

  it('describes account, server and app state', () => {
    expect(accountSummary(session)).toBe('carlo · Jellyfin')
    expect(serverSummary(true)).toBe('Refresh content · Administrator')
    expect(serverSummary(false)).toBe('Refresh content')
    expect(aboutSummary('0.9.0', false)).toBe('v0.9.0')
    expect(aboutSummary('0.9.0', true)).toBe('v0.9.0 · update available')
  })
})
