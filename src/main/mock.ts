import { app, ipcMain } from 'electron'
import { defaultWatchingSort, normalizeSettings } from '@shared/settings'
import { defaultCalendarSettings } from '@shared/calendar'
import type {
  CalendarDay,
  CalendarDigest,
  CalendarEvent,
  CalendarFeed,
  CalendarHiddenEntry,
  CalendarInterest,
  CalendarView,
  SourceStatus
} from '@shared/calendar'
import { addDays, dayRange, localDay } from '@shared/day'
import { groupByShowPerDay } from './calendar/group'
import { registerBackupIpc } from './backup-ipc'
import type {
  Card,
  DownloadedSubtitle,
  HomeData,
  ItemDetail,
  LibraryView,
  PlaybackData,
  PublicUser,
  RemoteMatch,
  RemoteSubtitle,
  SessionInfo,
  Settings,
  StoppedItem
} from '@shared/types'

/**
 * Development-only fixture server. Set JELLYFIN_MOCK=1 to inspect every screen
 * without a Jellyfin account. Never active in a packaged build.
 */

const server = { url: 'http://demo.local:8096', name: 'Demo Server', version: 'demo', id: 'demo' }
const user = {
  id: 'demo-user',
  name: 'Viewer',
  serverName: 'Demo Server',
  isAdministrator: true,
  canManageSubtitles: true
}
const session: SessionInfo = { signedIn: true, server, user, storage: 'keyring' }
let currentSession = session

const demoUsers: PublicUser[] = [
  { id: user.id, name: user.name, hasPassword: false },
  { id: 'demo-guest', name: 'Guest', hasPassword: false },
  { id: 'demo-kids', name: 'Kids', hasPassword: true }
]

function escape(text: string): string {
  return text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function art(title: string, from: string, to: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="960" viewBox="0 0 640 960">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>
    </linearGradient></defs>
    <rect width="640" height="960" fill="url(#g)"/>
    <circle cx="520" cy="160" r="190" fill="rgba(255,255,255,.10)"/>
    <text x="42" y="820" fill="#fff" font-family="Segoe UI, sans-serif" font-size="38" font-weight="700">${escape(title.slice(0, 28))}</text>
    <text x="42" y="866" fill="rgba(255,255,255,.7)" font-family="Segoe UI, sans-serif" font-size="22">Jellyfin TV demo</text>
  </svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const colors = [
  ['#0b3d67', '#00a4dc'],
  ['#3b1450', '#aa5cc3'],
  ['#123b2a', '#2bb673'],
  ['#4a1d22', '#e5484d'],
  ['#3d2a08', '#f0b866'],
  ['#182a4a', '#5b8def']
] as const

function cards(prefix: string, titles: string[], shape: Card['shape']): Card[] {
  return titles.map((title, index) => ({
    kind: prefix === 'series' ? 'series' : prefix === 'episode' ? 'episode' : 'movie',
    id: `${prefix}-${index + 1}`,
    title,
    subtitle: prefix === 'episode' ? `Demo Series · S1E${index + 1}` : `${2020 + index}`,
    image: art(title, colors[index % colors.length][0], colors[index % colors.length][1]),
    image2x: art(title, colors[index % colors.length][0], colors[index % colors.length][1]),
    shape,
    year: 2020 + index,
    minutes: 42 + index * 7,
    progress: index === 1 ? 0.37 : 0,
    watched: index === 4,
    unplayedCount: prefix === 'series' ? 3 : null,
    rating: index % 2 ? 'TV-14' : 'PG-13'
  }))
}

const movies = cards('movie', ['The Long Night', 'Harbour Lights', 'Paper Planets', 'Quiet Signal', 'The Glass Hour', 'Northbound'], 'poster')
const series = cards('series', ['Ashfall', 'The Marlow Files', 'Orbital', 'Field Notes', 'Second Sun', 'The Understory'], 'poster')
const episodes = cards('episode', ['Pilot', 'The Arrival', 'Low Tide', 'The Signal', 'Afterglow', 'Homecoming'], 'landscape')
const watching = [
  { ...series[0], subtitle: 'Next: S1E03', progress: 0.18 },
  { ...series[1], subtitle: 'Upcoming: S2E01', progress: 1 },
  { ...series[2], subtitle: 'Missing: S1E07', progress: 0.6 },
  { ...series[3], subtitle: 'Continue: S1E04', progress: 0.72 }
]
const continueWatching = [
  episodes[0],
  { ...movies[1], shape: 'landscape' as const },
  ...episodes.slice(1)
]
const stoppedItems = new Map<string, { title: string; kind: 'series' | 'movie' }>()
const hiddenShows = new Set<string>()
const interestedShows = new Map<string, CalendarInterest>()

// ------------------------------------------------------------- calendar demo

function calendarEvents(): CalendarEvent[] {
  const today = localDay()
  const source = (index: number): { image: string | null; poster: string | null } => ({
    image: episodes[index]?.image ?? null,
    poster: series[index % series.length]?.image ?? null
  })
  return [
    {
      id: 'jellyfin:episode-1',
      showId: 'series-1',
      unit: 'episode',
      title: 'Ashfall',
      subtitle: 'S1E01',
      seriesId: 'series-1',
      itemId: 'episode-1',
      ...source(0),
      day: today,
      status: 'available',
      sources: ['library'],
      season: 1,
      episode: 1,
      episodeCount: 1,
      progress: 0.37,
      watched: false
    },
    {
      id: 'jellyfin:episode-missing',
      showId: 'series-1',
      unit: 'episode',
      title: 'Ashfall',
      subtitle: 'S1E07',
      seriesId: 'series-1',
      itemId: 'episode-missing',
      ...source(2),
      day: addDays(today, -3),
      status: 'missing',
      sources: ['library'],
      season: 1,
      episode: 7,
      episodeCount: 1,
      note: 'No file in the library'
    },
    {
      id: 'jellyfin:episode-2',
      showId: 'series-1',
      unit: 'episode',
      title: 'Ashfall',
      subtitle: 'S1E02',
      seriesId: 'series-1',
      itemId: 'episode-2',
      ...source(1),
      day: today,
      status: 'available',
      sources: ['library'],
      season: 1,
      episode: 2,
      episodeCount: 1
    },
    {
      id: 'jellyfin:episode-4',
      showId: 'series-2',
      unit: 'episode',
      title: 'The Marlow Files',
      subtitle: 'S1E04',
      seriesId: 'series-2',
      itemId: 'episode-4',
      ...source(3),
      day: addDays(today, -1),
      status: 'available',
      sources: ['library'],
      season: 1,
      episode: 4,
      watched: true
    },
    {
      id: 'jellyfin:episode-upcoming',
      showId: 'series-1',
      unit: 'episode',
      title: 'Ashfall',
      subtitle: 'S1E08',
      seriesId: 'series-1',
      itemId: 'episode-upcoming',
      ...source(4),
      day: addDays(today, 2),
      status: 'upcoming',
      sources: ['library'],
      season: 1,
      episode: 8,
      note: 'Not aired yet'
    },
    {
      id: 'jellyfin:episode-upcoming-2',
      showId: 'series-2',
      unit: 'episode',
      title: 'The Marlow Files',
      subtitle: 'S2E01',
      seriesId: 'series-2',
      itemId: 'episode-upcoming-2',
      ...source(5),
      day: addDays(today, 4),
      status: 'upcoming',
      sources: ['library'],
      season: 2,
      episode: 1,
      note: 'Not aired yet'
    },
    {
      id: 'jellyfin:episode-upcoming-3',
      showId: 'series-3',
      unit: 'episode',
      title: 'Orbital',
      subtitle: 'S3E02',
      seriesId: 'series-3',
      itemId: 'episode-upcoming-3',
      ...source(1),
      day: addDays(today, 6),
      status: 'upcoming',
      sources: ['library'],
      season: 3,
      episode: 2,
      note: 'Not aired yet'
    },
    {
      id: 'tmdb:9001',
      showId: 'tmdb:9001',
      unit: 'series',
      title: 'The Far Shore',
      subtitle: 'New series',
      image: null,
      poster: art('The Far Shore', '#2a1240', '#7b3fb0'),
      day: addDays(today, 1),
      status: 'outside',
      sources: ['tmdb'],
      service: { id: '2739', name: 'Disney+' },
      season: 1,
      episode: 1,
      isPremiere: true,
      episodeCount: 1,
      note: 'A lighthouse keeper finds a door that was not there yesterday.'
    },
    {
      id: 'tmdb:9002',
      showId: 'tmdb:9002',
      unit: 'series',
      title: 'Night Market',
      subtitle: 'New series',
      image: null,
      poster: art('Night Market', '#123b2a', '#2bb673'),
      day: addDays(today, -2),
      status: 'outside',
      sources: ['tmdb'],
      service: { id: '453', name: 'Hulu' },
      season: 1,
      episode: 1,
      isPremiere: true,
      episodeCount: 1
    },
    {
      id: 'tmdb:9003',
      showId: 'tmdb:9003',
      unit: 'series',
      title: 'Paper Kingdom',
      subtitle: 'New series',
      image: null,
      poster: art('Paper Kingdom', '#4a1d22', '#e5484d'),
      day: addDays(today, 6),
      status: 'outside',
      sources: ['tmdb'],
      service: { id: '213', name: 'Netflix' },
      season: 1,
      episode: 1,
      isPremiere: true,
      episodeCount: 1
    },
    ...([32, 33, 61, 90] as const).map(
      (offset, index): CalendarEvent => ({
        id: `jellyfin:episode-future-${index + 1}`,
        showId: index % 2 ? 'series-3' : 'series-2',
        unit: 'episode',
        title: index % 2 ? 'Orbital' : 'The Marlow Files',
        subtitle: index % 2 ? `S3E${index + 3}` : `S2E${index + 2}`,
        seriesId: index % 2 ? 'series-3' : 'series-2',
        itemId: `episode-future-${index + 1}`,
        ...source(index),
        day: addDays(today, offset),
        status: 'upcoming',
        sources: ['library'],
        season: index % 2 ? 3 : 2,
        episode: index + 2,
        note: 'Not aired yet'
      })
    )
  ]
}

function mockSources(): SourceStatus[] {
  return [
    { id: 'library', label: 'Jellyfin library', state: 'ready', detail: 'Demo Server' },
    { id: 'tmdb', label: 'TMDb premieres', state: 'ready', detail: null }
  ]
}

function isInterested(event: CalendarEvent): boolean {
  return [...interestedShows.values()].some(
    (entry) =>
      entry.id === event.showId ||
      entry.id === event.id ||
      entry.title.toLowerCase() === event.title.toLowerCase()
  )
}

function mockFeed(range: { from: string; to: string; view: CalendarView }): CalendarFeed {
  const events = calendarEvents()
    .filter((event) => !event.showId || !hiddenShows.has(event.showId))
    .map((event) => (isInterested(event) ? { ...event, interested: true } : event))
  const grouped = groupByShowPerDay(events, range.view)
  return {
    from: range.from,
    to: range.to,
    view: range.view,
    days: dayRange(range.from, range.to)
      .map((day) => ({
        day,
        events: grouped.filter((event) => event.day === day)
      }))
      .filter((day) => day.events.length > 0),
    sources: mockSources(),
    generatedAt: new Date().toISOString(),
    stale: false
  }
}

function homeMockEvents(includePremieres: boolean): CalendarEvent[] {
  const all = calendarEvents()
    .filter((event) => !event.showId || !hiddenShows.has(event.showId))
    .map((event) => (isInterested(event) ? { ...event, interested: true } : event))
  return includePremieres
    ? all
    : all.filter(
        (event) => Boolean(event.seriesId) || event.sources.includes('library') || event.interested
      )
}

function mockDay(day: string): CalendarDay | null {
  const events = groupByShowPerDay(
    homeMockEvents(currentSettings.calendar.homePremieres).filter((event) => event.day === day),
    'all'
  )
  return events.length ? { day, events } : null
}

function mockDigest(
  includePremieres = false,
  from = localDay()
): CalendarDigest {
  const events = homeMockEvents(includePremieres)
  const days: CalendarDigest['days'] = []
  let next: string | null = null
  for (let index = 0; index < 28; index += 1) {
    const day = addDays(from, index)
    const grouped = groupByShowPerDay(
      events.filter((event) => event.day === day),
      'all'
    )
    if (!grouped.length) continue
    if (days.length >= 14) {
      next = day
      break
    }
    const ordered = [...grouped].sort(
      (a, b) => Number(Boolean(b.interested)) - Number(Boolean(a.interested))
    )
    const images: string[] = []
    const followed: boolean[] = []
    const seen = new Set<string>()
    for (const event of ordered) {
      const image = event.poster ?? event.image
      if (!image || seen.has(image)) continue
      seen.add(image)
      images.push(image)
      followed.push(Boolean(event.interested))
      if (images.length === 2) break
    }
    days.push({
      day,
      count: grouped.length,
      images,
      followed,
      following: ordered.filter((event) => event.interested).length
    })
  }
  return { days, next: next ?? addDays(from, 28) }
}

// Metadata-only placeholders: one already aired and missing, two not aired yet.
const missingEpisode: Card = {
  ...episodes[2],
  id: 'episode-missing',
  title: 'The Hollow',
  subtitle: 'Demo Series · S1E7',
  watched: false,
  progress: 0,
  available: false,
  premiereDate: new Date(Date.now() - 3 * 86_400_000).toISOString()
}
const upcomingEpisode: Card = {
  ...episodes[4],
  id: 'episode-upcoming',
  title: 'First Light',
  subtitle: 'Demo Series · S1E8',
  watched: false,
  progress: 0,
  available: false,
  premiereDate: new Date(Date.now() + 5 * 86_400_000).toISOString()
}
const upcomingEpisode2: Card = {
  ...episodes[5],
  id: 'episode-upcoming-2',
  title: 'A Quiet Season',
  subtitle: 'Demo Series · S2E1',
  watched: false,
  progress: 0,
  available: false,
  premiereDate: new Date(Date.now() + 12 * 86_400_000).toISOString()
}
const seasonOne = [...episodes, missingEpisode, upcomingEpisode]
const seasonTwo = [upcomingEpisode2, ...episodes.slice(3)]
const allEpisodes = [...seasonOne, upcomingEpisode2]

const libraries: LibraryView[] = [
  { id: 'lib-movies', name: 'Movies', collectionType: 'movies', itemTypes: ['Movie'] },
  { id: 'lib-tv', name: 'TV Series', collectionType: 'tvshows', itemTypes: ['Series'] },
  { id: 'lib-collections', name: 'Collections', collectionType: 'boxsets', itemTypes: ['BoxSet'] }
]

const home: HomeData = {
  rows: [
    { id: 'continue', title: 'Continue watching', shape: 'landscape', items: continueWatching },
    { id: 'watching', title: 'Your shows', shape: 'poster', items: watching },
    { id: 'nextup', title: 'Next up', shape: 'landscape', items: episodes.slice(2) },
    { id: 'upcoming', title: 'Upcoming', shape: 'poster', template: 'day-strip', items: [], days: [] },
    {
      id: 'media',
      title: 'My media',
      shape: 'wide',
      items: libraries.map((library, index) => ({
        kind: 'library',
        id: library.id,
        title: library.name,
        subtitle: library.collectionType === 'movies' ? 'Movies' : library.collectionType === 'tvshows' ? 'TV series' : 'Collections',
        image: art(library.name, colors[index][0], colors[index][1]),
        shape: 'wide'
      }))
    },
    { id: 'latest-movies', title: 'Recently added movies', shape: 'poster', items: movies },
    { id: 'latest-tv', title: 'Recently added TV', shape: 'poster', items: series },
    { id: 'favourites', title: 'Favourites', shape: 'poster', items: [movies[0], series[1], movies[3]] }
  ]
}

function visibleHome(): HomeData {
  const upcoming = mockDigest(currentSettings.calendar.homePremieres)
  return {
    rows: home.rows
      .map((row) => {
        if (row.template === 'day-strip') return { ...row, days: upcoming.days, nextDay: upcoming.next }
        return {
          ...row,
          items: row.items.filter((item) => {
            if (item.seriesId && stoppedItems.has(item.seriesId)) return false
            if (row.id === 'watching' && item.kind === 'series' && stoppedItems.has(item.id)) {
              return false
            }
            if (row.id === 'continue' && item.kind === 'movie' && stoppedItems.has(item.id)) {
              return false
            }
            return true
          })
        }
      })
      .filter((row) => row.items.length > 0 || (row.days?.length ?? 0) > 0)
  }
}

function detailFor(id: string): ItemDetail {
  const movie = movies.find((item) => item.id === id) ?? movies[0]
  const episode = allEpisodes.find((item) => item.id === id)
  const show = series.find((item) => item.id === id)
  const isSeries = Boolean(show)
  const isEpisode = Boolean(episode)
  const available = episode ? episode.available !== false : true
  const index = /S(\d+)E(\d+)/.exec(episode?.subtitle ?? '')
  const title = show?.title ?? (isEpisode ? episode!.title : movie.title)
  return {
    id,
    kind: isSeries ? 'series' : isEpisode ? 'episode' : 'movie',
    title,
    overview:
      'A slow-burning story about a small coastal town, a signal from the dark, and the people who decide to answer it. This demo description exists to show the three-line clamp, the See more control and the detail-page composition on a television.',
    tagline: 'Some doors only open from the inside.',
    year: 2024,
    minutes: isSeries ? null : 112,
    rating: 'TV-14',
    genres: ['Drama', 'Mystery', 'Science Fiction'],
    providerIds: isEpisode ? {} : { Tmdb: String(9000 + (isSeries ? 1 : 0)) },
    image: art(title, '#0b1a2c', '#12384f'),
    image2x: art(title, '#0b1a2c', '#12384f'),
    favourite: false,
    watched: false,
    stoppedWatching: !isEpisode && stoppedItems.has(id),
    resumeAt: isSeries || isEpisode ? 0 : 900_000,
    playItemId: isEpisode ? (available ? id : null) : isSeries ? 'episode-3' : id,
    series: isEpisode ? { id: 'series-1', title: 'Ashfall' } : null,
    seasonIndex: isEpisode ? Number(index?.[1] ?? 1) : null,
    episodeIndex: isEpisode ? Number(index?.[2] ?? 3) : null,
    premiereDate: episode?.premiereDate ?? null,
    available,
    canDelete: true,
    seasons: isSeries
      ? [
          { id: 'season-1', title: 'Season 1', index: 1, watched: false, episodes: seasonOne },
          { id: 'season-2', title: 'Season 2', index: 2, watched: false, episodes: seasonTwo }
        ]
      : [],
    people: [
      { kind: 'person', id: 'p1', title: 'Mara Voss', subtitle: 'Ada', image: art('Mara Voss', '#26364f', '#0b1624'), shape: 'square' },
      { kind: 'person', id: 'p2', title: 'Ilya Chen', subtitle: 'Ren', image: art('Ilya Chen', '#3d2a4f', '#160b24'), shape: 'square' },
      { kind: 'person', id: 'p3', title: 'Sofia Reyes', subtitle: 'June', image: art('Sofia Reyes', '#204034', '#0a1a14'), shape: 'square' }
    ],
    similar: movies.slice(2, 6),
    collection: null,
    rows: [
      {
        id: 'cast',
        title: 'Cast',
        shape: 'square',
        items: [
          { kind: 'person', id: 'p1', title: 'Mara Voss', subtitle: 'Ada', image: art('Mara Voss', '#26364f', '#0b1624'), shape: 'square' },
          { kind: 'person', id: 'p2', title: 'Ilya Chen', subtitle: 'Ren', image: art('Ilya Chen', '#3d2a4f', '#160b24'), shape: 'square' },
          { kind: 'person', id: 'p3', title: 'Sofia Reyes', subtitle: 'June', image: art('Sofia Reyes', '#204034', '#0a1a14'), shape: 'square' }
        ]
      },
      { id: 'similar', title: 'More like this', shape: 'poster', items: movies.slice(2, 6) },
      ...(isEpisode
        ? [
            { id: 'next', title: 'Next episode', shape: 'landscape' as const, items: [episodes[3]] },
            { id: 'season', title: 'More from this season', shape: 'landscape' as const, items: allEpisodes.filter((item) => item.id !== id) }
          ]
        : [])
    ]
  }
}

function settings(): Settings {
  return {
    maxBitrate: 120_000_000,
    autoplayNext: true,
    preferredAudioLanguages: [],
    preferredSubtitleLanguages: [],
    homeOrder: ['continue', 'watching', 'nextup', 'upcoming', 'media', 'latest-movies', 'latest-episodes', 'favourites'],
    hiddenHomeRows: [],
    hideWatchedRows: [],
    homeRowShapes: {},
    watchingSort: defaultWatchingSort(),
    railLibraries: null,
    hdrMode: 'auto',
    playerEngine: 'web',
    calendar: defaultCalendarSettings()
  }
}

let currentSettings = settings()

function mockStoppedList(): StoppedItem[] {
  return [...stoppedItems].map(([id, entry]): StoppedItem => ({
    id,
    kind: entry.kind,
    title: entry.title,
    stoppedAt: 0
  }))
}

export function registerMockIpc(): void {
  app.setName('Jellyfin TV (demo)')
  ipcMain.handle('auth:session', () => currentSession)
  ipcMain.handle('auth:status', () => currentSession)
  ipcMain.handle('auth:storage', () => 'keyring')
  ipcMain.handle('auth:signIn', () => currentSession)
  ipcMain.handle('auth:users', () => demoUsers)
  ipcMain.handle('auth:switchUser', (_event, userId: string) => {
    const picked = demoUsers.find((entry) => entry.id === userId)
    if (!picked) throw new Error('That account is not available in the demo.')
    currentSession = {
      ...session,
      user: { ...user, id: picked.id, name: picked.name }
    }
    return currentSession
  })
  ipcMain.handle('auth:setAvatar', () => currentSession)
  ipcMain.handle('auth:removeAvatar', () => currentSession)
  ipcMain.handle('auth:changePassword', () => undefined)
  ipcMain.handle('auth:quickConnectStart', () => ({ code: 'DEMO42', secret: 'demo' }))
  ipcMain.handle('auth:quickConnectPoll', () => currentSession)
  ipcMain.handle('auth:quickConnectCancel', () => undefined)
  ipcMain.handle('auth:signOut', () => undefined)
  ipcMain.handle('auth:servers', () => [server])
  ipcMain.handle('auth:addServer', () => server)
  ipcMain.handle('auth:discover', () => [{ url: server.url, name: server.name, id: server.id }])

  ipcMain.handle('catalog:home', () => visibleHome())
  ipcMain.handle('catalog:cachedHome', () => visibleHome())
  ipcMain.handle('catalog:browse', () => ({ libraries }))
  ipcMain.handle('catalog:browseLibrary', (_event, libraryId: string, _sort: string, unwatchedOnly?: boolean) => {
    const library = libraries.find((item) => item.id === libraryId) ?? libraries[0]
    const all = libraryId === 'lib-tv' ? series : libraryId === 'lib-collections' ? [movies[0], series[0]] : movies
    const items = unwatchedOnly ? all.filter((item) => !item.watched) : all
    return { library, sort: 'newest', items, total: items.length, start: 0 }
  })
  ipcMain.handle('catalog:favourites', () => [movies[0], series[1], movies[3]])
  ipcMain.handle('catalog:item', (_event, id: string) => detailFor(id))
  ipcMain.handle('catalog:cachedItem', (_event, id: string) => detailFor(id))
  ipcMain.handle('catalog:search', (_event, query: string) => {
    const term = query.toLowerCase()
    return {
      movies: movies.filter((item) => item.title.toLowerCase().includes(term)),
      series: series.filter((item) => item.title.toLowerCase().includes(term)),
      episodes: episodes.filter((item) => item.title.toLowerCase().includes(term)),
      collections: []
    }
  })
  ipcMain.handle('library:scan', () => ({
    started: true,
    message: 'Demo mode: a real Jellyfin server scan is not available.'
  }))
  ipcMain.handle('library:refreshMetadata', () => ({
    started: true,
    message: 'Demo mode: a real Jellyfin server metadata refresh is not available.'
  }))
  ipcMain.handle('library:refreshItem', () => ({
    started: true,
    message: 'Demo mode: a real Jellyfin server metadata refresh is not available.'
  }))
  ipcMain.handle('library:deleteItem', () => ({
    deleted: true,
    message: 'Demo mode: a real Jellyfin server would remove this item and its files.'
  }))

  ipcMain.handle('identify:search', (_event, _kind: string, query: string) => {
    const term = query.trim().toLowerCase()
    const pool = [...movies, ...series]
    const found = pool.filter((item) => item.title.toLowerCase().includes(term)).slice(0, 5)
    return (found.length ? found : pool.slice(0, 4)).map((item, index): RemoteMatch => {
      const tmdb = String(4000 + index)
      return {
        key: `demo:${item.id}`,
        name: item.title,
        year: item.year ?? null,
        provider: 'TheMovieDb',
        overview: 'Demo mode: a sample match. Connect to a Jellyfin server to search its metadata providers.',
        image: item.image,
        providerIds: { Tmdb: tmdb },
        payload: {
          Name: item.title,
          ProviderIds: { Tmdb: tmdb },
          ProductionYear: item.year ?? undefined,
          SearchProviderName: 'TheMovieDb'
        }
      }
    })
  })
  ipcMain.handle('identify:apply', () => undefined)

  ipcMain.handle('subtitles:capability', () => ({
    canManage: true,
    providers: ['Open Subtitles']
  }))
  ipcMain.handle('subtitles:search', (_event, _itemId: string, language: string): RemoteSubtitle[] => {
    const code = language === 'es' ? 'es' : language === 'fr' ? 'fr' : 'en'
    const names = [
      'Demo.Movie.2026.1080p.WEB-DL.DDP5.1.x265',
      'Demo Movie 2026 720p HDTV',
      'Demo.Movie.2026.2160p.BluRay.REMUX'
    ]
    return names.map((name, index) => ({
      id: `demo-sub-${index + 1}`,
      name,
      provider: 'Open Subtitles',
      language: code,
      format: 'srt',
      author: index === 0 ? 'demo' : null,
      comment: index === 0 ? 'Demo mode: a sample provider result.' : null,
      downloadCount: 2400 - index * 700,
      rating: 8.1 - index * 0.4,
      isHashMatch: index === 0,
      forced: false,
      hearingImpaired: false
    }))
  })
  ipcMain.handle(
    'subtitles:download',
    (
      _event,
      itemId: string,
      subtitleId: string,
      language: string,
      mediaSourceId: string
    ): DownloadedSubtitle => {
      const code = language === 'es' ? 'es' : language === 'fr' ? 'fr' : 'en'
      const captions = `WEBVTT

00:00.000 --> 00:05.000
Demo subtitles downloaded from ${subtitleId}

00:05.000 --> 00:10.000
This text is drawn over the running video.
`
      return {
        track: {
          index: 9,
          label: `${code.toUpperCase()} · downloaded`,
          language: code,
          codec: 'subrip',
          isText: true,
          deliveryUrl: `http://demo.local/${itemId}/${mediaSourceId}/subtitles/9.vtt`,
          selected: false,
          captions
        },
        captions
      }
    }
  )

  ipcMain.handle('favourites:toggle', (_event, _id: string, on: boolean) => on)
  ipcMain.handle('watch:mark', (_event, _id: string, watched: boolean) => watched)
  ipcMain.handle('watching:stop', (_event, id: string, kind: 'series' | 'movie', title: string) => {
    stoppedItems.set(id, { title, kind })
    return true
  })
  ipcMain.handle('watching:resume', (_event, id: string) => {
    stoppedItems.delete(id)
    return true
  })
  ipcMain.handle('watching:stopped', () =>
    [...stoppedItems].map(([id, entry]) => ({
      id,
      kind: entry.kind,
      title: entry.title,
      stoppedAt: Date.now()
    }))
  )

  ipcMain.handle('calendar:feed', (_event, range: { from: string; to: string; view: CalendarView }) =>
    mockFeed(range)
  )
  ipcMain.handle('calendar:digest', () => mockDigest())
  ipcMain.handle('calendar:digestPage', (_event, from: string) =>
    mockDigest(currentSettings.calendar.homePremieres, from)
  )
  ipcMain.handle('calendar:day', (_event, day: string) => mockDay(day))
  ipcMain.handle('calendar:sources', () => mockSources())
  ipcMain.handle('calendar:networks', () => {
    const counts = new Map<string, { name: string; count: number }>()
    for (const event of calendarEvents()) {
      const name = event.service?.name
      if (!name) continue
      const key = name.toLowerCase()
      const entry = counts.get(key)
      if (entry) entry.count += 1
      else counts.set(key, { name, count: 1 })
    }
    return [...counts.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name)
    )
  })
  ipcMain.handle('calendar:hidden', () =>
    [...hiddenShows].map((id): CalendarHiddenEntry => ({ id, title: id }))
  )
  ipcMain.handle('calendar:hide', (_event, entry: CalendarHiddenEntry) => {
    hiddenShows.add(entry.id)
    return [...hiddenShows].map((id): CalendarHiddenEntry => ({ id, title: id }))
  })
  ipcMain.handle('calendar:unhide', (_event, id: string) => {
    hiddenShows.delete(id)
    return [...hiddenShows].map((entry): CalendarHiddenEntry => ({ id: entry, title: entry }))
  })
  ipcMain.handle('calendar:interest', () => [...interestedShows.values()])
  ipcMain.handle('calendar:setInterest', (_event, entry: CalendarInterest, on: boolean) => {
    if (on) interestedShows.set(entry.id, entry)
    else interestedShows.delete(entry.id)
    return [...interestedShows.values()]
  })
  ipcMain.handle('calendar:clearCache', () => undefined)
  ipcMain.handle('calendar:setTmdbKey', () => mockSources()[1])
  ipcMain.handle('calendar:hasTmdbKey', () => true)

  ipcMain.handle('playback:open', (_event, itemId: string): PlaybackData => {
    const item = detailFor(itemId)
    return {
      itemId,
      title: item.title,
      subtitle: item.kind === 'episode' ? 'Ashfall · S1E3' : undefined,
      image: item.image,
      duration: 600_000,
      resumeAt: item.resumeAt,
      mode: 'hls',
      url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      playSessionId: 'demo-session',
      mediaSourceId: itemId,
      playMethod: 'Transcode',
      audioTracks: [{ index: 1, label: 'English · AAC', language: 'eng', codec: 'aac', channels: 2, selected: true }],
      subtitleTracks: [
        {
          index: 2,
          label: 'English',
          language: 'eng',
          codec: 'subrip',
          isText: true,
          deliveryUrl: 'demo',
          selected: false
        }
      ],
      audioStreamIndex: 1,
      subtitleStreamIndex: null,
      next: { id: 'episode-4', title: 'The Signal', subtitle: 'Ashfall · S1E4', image: episodes[3].image, minutes: 45 }
    }
  })
  ipcMain.handle('playback:start', () => undefined)
  ipcMain.handle('playback:progress', () => undefined)
  ipcMain.handle('playback:stop', () => undefined)
  ipcMain.handle('playback:flush', () => undefined)
  ipcMain.handle('playback:captions', () => 'WEBVTT\n\n00:00.000 --> 00:05.000\nDemo subtitle\n')

  const nativeAvailable = process.env['JELLYFIN_MOCK_NATIVE'] === '1'
  ipcMain.handle('native:status', () => ({
    available: nativeAvailable,
    engine: currentSettings.playerEngine,
    platform: process.platform === 'linux' ? 'linux' : 'other',
    path: nativeAvailable ? 'mock' : null,
    version: nativeAvailable ? 'mock' : null,
    prewarmed: nativeAvailable,
    playing: false,
    reason: nativeAvailable ? null : 'mpv is not installed.'
  }))
  ipcMain.handle('native:prewarm', () => undefined)
  ipcMain.handle('native:start', async () => {
    // Without the env opt-in the mock must behave like a machine without mpv.
    // With it, leave the handoff overlay up so it can be screenshotted.
    if (!nativeAvailable) return { ok: false, reason: 'mpv is not installed.' }
    await new Promise((resolve) => setTimeout(resolve, 500))
    return { ok: true }
  })
  ipcMain.handle('native:stop', () => undefined)
  ipcMain.on('native:uiReady', () => undefined)

  ipcMain.handle('settings:get', () => currentSettings)
  ipcMain.handle('settings:set', (_event, next: Partial<Settings>) => {
    currentSettings = { ...currentSettings, ...next }
    return currentSettings
  })

  registerBackupIpc(
    {
      settings: {
        get: () => currentSettings,
        set: (next) => {
          currentSettings = normalizeSettings({ ...currentSettings, ...next })
          return currentSettings
        }
      },
      calendarHidden: {
        list: () =>
          [...hiddenShows].map((id): CalendarHiddenEntry => ({ id, title: id })),
        replace: (_scope, entries) => {
          hiddenShows.clear()
          for (const entry of entries) hiddenShows.add(entry.id)
          return [...hiddenShows].map((id): CalendarHiddenEntry => ({ id, title: id }))
        }
      },
      calendarInterest: {
        list: () => [...interestedShows.values()],
        replace: (_scope, entries) => {
          interestedShows.clear()
          for (const entry of entries) interestedShows.set(entry.id, entry)
          return [...interestedShows.values()]
        }
      },
      watching: {
        list: () => mockStoppedList(),
        replace: (_scope, entries) => {
          stoppedItems.clear()
          for (const entry of entries) {
            stoppedItems.set(entry.id, { title: entry.title, kind: entry.kind })
          }
          return mockStoppedList()
        }
      },
      scope: () => 'mock:account',
      account: () => ({
        serverId: server.id,
        serverName: server.name,
        userId: user.id,
        userName: user.name
      }),
      appVersion: () => app.getVersion()
    },
    () => undefined
  )

  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:platform', () => process.platform)
  ipcMain.handle('app:quit', () => app.quit())
  ipcMain.handle('app:toggleFullscreen', () => undefined)
  ipcMain.handle('app:initialItem', () => null)
}
