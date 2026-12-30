/** Types shared by the main process, the preload bridge and the renderer. */

import type {
  BackupApplyResult,
  BackupExportResult,
  BackupOpenResult,
  BackupSection
} from './backup'
import type {
  CalendarDay,
  CalendarDigest,
  CalendarDigestDay,
  CalendarFeed,
  CalendarHiddenEntry,
  CalendarInterest,
  CalendarNetwork,
  CalendarSettings,
  CalendarView,
  SourceStatus
} from './calendar'

export type CardKind = 'movie' | 'series' | 'episode' | 'season' | 'collection' | 'library' | 'person'
export type CardShape = 'poster' | 'landscape' | 'wide' | 'square'
/** Per-Home-row override; library cards remain wide. */
export type HomeRowShape = 'poster' | 'landscape'

export interface Card {
  kind: CardKind
  id: string
  title: string
  subtitle?: string
  image: string | null
  image2x?: string | null
  shape: CardShape
  year?: number | null
  minutes?: number | null
  /** 0..1 */
  progress?: number
  watched?: boolean
  unplayedCount?: number | null
  rating?: string | null
  seriesId?: string | null
  /** ISO air date from Jellyfin, when the server knows it. */
  premiereDate?: string | null
  /** False for a metadata-only placeholder for an episode with no file. */
  available?: boolean
}

export interface Row {
  id: string
  title: string
  shape: CardShape
  items: Card[]
  /** The calendar's Home row draws day cards instead of media tiles. */
  template?: 'day-strip'
  days?: CalendarDigestDay[]
  /** First day of the next day-card batch, for the strip's endless scroll. */
  nextDay?: string
}

export interface HomeData {
  rows: Row[]
}

export interface LibraryView {
  id: string
  name: string
  collectionType: string | null
  itemTypes: string[]
}

export interface BrowseData {
  libraries: LibraryView[]
}

export type BrowseSort = 'newest' | 'oldest' | 'alpha' | 'reverse-alpha'

export interface BrowsePage {
  library: LibraryView
  sort: BrowseSort
  items: Card[]
  total: number
  start: number
}

export interface LibraryScanResult {
  started: boolean
  message: string
}

/** Outcome of asking Jellyfin to delete an item and its files. */
export interface DeleteItemResult {
  deleted: boolean
  message: string
}

export interface SeasonBlock {
  id: string
  title: string
  index: number
  watched: boolean
  episodes: Card[]
}

export type DetailKind = 'movie' | 'series' | 'season' | 'episode' | 'collection'

/** The item a delete confirmation is about. */
export interface DeleteTarget {
  id: string
  title: string
  kind: DetailKind
}

/** What kind of item a stopped entry hides. */
export type StoppedKind = 'series' | 'movie'

/** A series or movie the viewer told this client to stop showing. */
export interface StoppedItem {
  id: string
  kind: StoppedKind
  title: string
  /** Milliseconds since the epoch; newest first in the restore list. */
  stoppedAt: number
}

export interface ItemDetail {
  id: string
  kind: DetailKind
  title: string
  overview: string
  tagline?: string | null
  year: number | null
  minutes: number | null
  rating: string | null
  genres: string[]
  /** External ids from the server; empty when the item never matched. */
  providerIds: Record<string, string>
  image: string | null
  image2x: string | null
  favourite: boolean
  watched: boolean
  /** True when the viewer stopped watching this series in this client. */
  stoppedWatching: boolean
  /** milliseconds */
  resumeAt: number
  playItemId: string | null
  series: { id: string; title: string } | null
  seasonIndex: number | null
  episodeIndex: number | null
  /** ISO air date from Jellyfin, when the server knows it. */
  premiereDate: string | null
  /** False for a metadata-only episode placeholder with no playable file. */
  available: boolean
  /** The server allows this account to delete the item and its files. */
  canDelete: boolean
  seasons: SeasonBlock[]
  people: Card[]
  similar: Card[]
  collection: Card | null
  rows: Row[]
}

export interface SearchData {
  movies: Card[]
  series: Card[]
  episodes: Card[]
  collections: Card[]
}

/** What kind of title a trailer lookup is for. */
export type TrailerKind = 'movie' | 'series' | 'episode'

/**
 * A trailer found for one title. Only YouTube is supported because the player
 * is the embedded YouTube one; `source` says which lookup found it.
 */
export interface Trailer {
  youtubeId: string
  title: string | null
  source: 'tmdb' | 'jellyfin'
}

/** Everything the main process needs to look a trailer up without the token. */
export interface TrailerQuery {
  title: string
  kind: TrailerKind
  /** TMDb's numeric id, when a source or the library knows it. */
  tmdbId?: string | null
  /** The playable episode or movie item, when it is in the library. */
  itemId?: string | null
  /** The series an episode belongs to, so its trailer can stand in. */
  seriesId?: string | null
}

/** The kinds Jellyfin can identify against a metadata provider. */
export type IdentifyKind = 'movie' | 'series'

/** One candidate from Jellyfin's remote metadata search (Identify). */
export interface RemoteMatch {
  /** Stable key for lists; provider id when the provider gave one. */
  key: string
  name: string
  year: number | null
  /** The metadata provider that found it, e.g. `TheMovieDb`. */
  provider: string | null
  overview: string
  /** Absolute provider artwork URL, when the provider has a cover. */
  image: string | null
  /** This candidate's provider ids, compared with the item's to mark the current match. */
  providerIds: Record<string, string>
  /** Jellyfin's untouched result, posted back to apply the match. */
  payload: unknown
}

/** What the identify dialog needs to know about the item being fixed. */
export interface IdentifyTarget {
  id: string
  title: string
  kind: IdentifyKind
  providerIds: Record<string, string>
}

export interface ServerInfo {
  url: string
  name: string
  version: string
  id: string
  product?: string
  localAddress?: string
}

export interface DiscoveredServer {
  url: string
  name: string
  id: string
}

export interface UserInfo {
  id: string
  name: string
  serverName: string
  /** The account may use server-wide administration surfaces. */
  isAdministrator?: boolean
  /** The account's policy allows attaching subtitles from the server's providers. */
  canManageSubtitles?: boolean
  /** Profile image tag from the server; absent when the account has no picture. */
  imageTag?: string | null
}

/** A user the server offers on its login screen, for the account switcher. */
export interface PublicUser {
  id: string
  name: string
  /** Avatar tag, when the account has a profile image. */
  imageTag?: string | null
  /**
   * Older servers report whether the account has a password. Current servers
   * no longer provide it, so treat a missing value as "a password may exist".
   */
  hasPassword?: boolean
  lastLogin?: string | null
}

export type CredentialStorage = 'keyring' | 'plaintext' | 'unavailable'

export interface SessionInfo {
  signedIn: boolean
  server: ServerInfo | null
  user: UserInfo | null
  storage: CredentialStorage
}

export interface AuthStatus extends SessionInfo {}

export interface QuickConnectStart {
  code: string
  secret: string
}

export interface AudioTrack {
  index: number
  label: string
  language: string | null
  codec: string | null
  channels: number | null
  selected: boolean
}

export interface SubtitleTrack {
  index: number
  label: string
  language: string | null
  codec: string | null
  isText: boolean
  deliveryUrl: string | null
  selected: boolean
  /** WebVTT text for a just-downloaded track, so it can show without a second request. */
  captions?: string
}

/** One subtitle the server's providers can download for an item. */
export interface RemoteSubtitle {
  /** Provider-specific id, sent back to download it. */
  id: string
  name: string
  provider: string | null
  /** Short language code (`en`, `es`), when the provider reports one. */
  language: string | null
  format: string | null
  author: string | null
  comment: string | null
  downloadCount: number | null
  rating: number | null
  /** The provider matched the file hash, not just the title. */
  isHashMatch: boolean
  forced: boolean
  hearingImpaired: boolean
}

/** A downloaded subtitle already read as WebVTT. */
export interface DownloadedSubtitle {
  track: SubtitleTrack
  captions: string
}

/** Whether this account and server can download subtitles at all. */
export interface SubtitleCapability {
  /** The account policy allows attaching subtitles. */
  canManage: boolean
  /**
   * Active server plugins that can download subtitles, when the account may
   * list plugins. Null means unknown: a non-administrator cannot check.
   */
  providers: string[] | null
}

export interface NextEpisode {
  id: string
  title: string
  subtitle?: string
  image: string | null
  minutes: number | null
}

export interface PlaybackCapabilities {
  hevc: boolean
  av1: boolean
  vp9: boolean
  ac3: boolean
  eac3: boolean
  /** H.264 is available (probed; defaults to true for older callers). */
  h264?: boolean
  /** HEVC Main 10 is available. */
  hevc10?: boolean
  /** AV1 10-bit is available. */
  av110?: boolean
  /** A progressive `<video>` element can play Matroska. */
  mkv?: boolean
  /** The renderer's dynamic-range media query reports HDR. */
  hdr?: boolean
  /** Output channels the device can use for transcoded audio. */
  maxAudioChannels?: number
}

/** The primary display's HDR-related signals. */
export type HdrMode = 'auto' | 'force' | 'off'

export interface DisplayInfo {
  hdr: boolean
  colorDepth: number
  depthPerComponent: number
  colorSpace: string
  summary: string
  /** Linux session type, e.g. `wayland` or `x11`. */
  sessionType?: string
  /** The compositor reports a Wayland display. */
  wayland?: boolean
  /** An X11 display is also present (the app may be running through XWayland). */
  x11?: boolean
  /** Native windowing backend Electron is actually using, when known. */
  ozonePlatform?: string
  electron?: string
  chromium?: string
}

export type PlayerEngine = 'web' | 'mpv'

export interface PlaybackOptions {
  startAtMs?: number
  audioStreamIndex?: number | null
  subtitleStreamIndex?: number | null
  maxBitrate?: number
  forceTranscode?: boolean
  capabilities?: PlaybackCapabilities
  engine?: PlayerEngine
}

export type PlayMethod = 'DirectPlay' | 'DirectStream' | 'Transcode'

export interface PlaybackData {
  itemId: string
  title: string
  subtitle?: string
  image: string | null
  /** milliseconds */
  duration: number
  /** milliseconds */
  resumeAt: number
  mode: 'direct' | 'hls'
  url: string
  playSessionId: string
  mediaSourceId: string
  playMethod: PlayMethod
  audioTracks: AudioTrack[]
  subtitleTracks: SubtitleTrack[]
  audioStreamIndex: number | null
  subtitleStreamIndex: number | null
  next: NextEpisode | null
}

export interface ProgressReport {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  /** milliseconds */
  positionMs: number
  paused: boolean
  playMethod: PlayMethod
  audioStreamIndex?: number | null
  subtitleStreamIndex?: number | null
}

export interface StopReport {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  positionMs: number
  failed?: boolean
}

export interface NativePlayerStatus {
  available: boolean
  engine: PlayerEngine
  platform: 'linux' | 'other'
  path: string | null
  version: string | null
  prewarmed: boolean
  playing: boolean
  reason: string | null
}

export interface NativePlaybackOptions {
  startAtMs?: number
  audioStreamIndex?: number | null
  subtitleStreamIndex?: number | null
}

export type NativeStartResult = { ok: true } | { ok: false; reason: string }

export interface NativeClosedEvent {
  positionMs: number
  failed: boolean
  message?: string
}

/** What GitHub's latest stable release says about this build. */
export interface UpdateInfo {
  /** The version running now, without a leading `v`. */
  current: string
  /** The newest stable release, without a leading `v`. */
  latest: string
  /** True when `latest` is newer than `current`. */
  available: boolean
  /**
   * True when this build can replace itself: it runs from a writable AppImage.
   * Otherwise there is only a download to point at.
   */
  canInstall: boolean
}

/** One release's notes, for the changelog shown before an update. */
export interface ReleaseNote {
  /** The version the notes belong to, without a leading `v`. */
  version: string
  /** The release body as GitHub stores it (Markdown), empty when there is none. */
  notes: string
}

export interface SubtitleLanguagePreference {
  /** Normalized ISO code, e.g. `es` or `pt-br`. */
  language: string
  /** Turn this language on automatically when the item has it. */
  show: boolean
}

/** One ordering rule for the Your shows shelf. */
export type WatchingSortRule = 'pending' | 'lastPlayed' | 'inProgress' | 'airDate' | 'title'

/** A rule and whether it participates; array order is precedence. */
export interface WatchingSortRuleSetting {
  rule: WatchingSortRule
  enabled: boolean
}

export interface Settings {
  maxBitrate: number
  autoplayNext: boolean
  /** Ordered audio language codes; the first matching track wins. */
  preferredAudioLanguages: string[]
  /** Ordered subtitle languages, each with its own auto-enable flag. */
  preferredSubtitleLanguages: SubtitleLanguagePreference[]
  /** Home shelf ids in display order. Unknown ids are ignored, new shelves append. */
  homeOrder: string[]
  /** Home shelf ids that are hidden. They stay in homeOrder so they can return. */
  hiddenHomeRows: string[]
  /** Home shelf ids that hide cards already marked watched. */
  hideWatchedRows: string[]
  /** Per-row card shape overrides; missing rows use the default shape. */
  homeRowShapes: Record<string, HomeRowShape>
  /** Precedence-ordered rules for the Your shows shelf. */
  watchingSort: WatchingSortRuleSetting[]
  /** Library ids shown in the rail, or null for every supported library. */
  railLibraries: string[] | null
  /** Auto follows the display; force advertises HDR when detection is wrong. */
  hdrMode: HdrMode
  /** Playback engine: the in-app Web player or a native mpv process. */
  playerEngine: PlayerEngine
  /** Release calendar: on/off switch, unit and sources. */
  calendar: CalendarSettings
}

export interface JellyfinApi {
  auth: {
    session(): Promise<SessionInfo>
    status(): Promise<AuthStatus>
    storage(): Promise<CredentialStorage>
    signIn(serverUrl: string, username: string, password: string): Promise<AuthStatus>
    /** Accounts the signed-in server offers on its login screen. */
    users(): Promise<PublicUser[]>
    /**
     * Sign in as another account on the same server. The current session stays
     * active until the server accepts the new credentials.
     */
    switchUser(userId: string, password: string): Promise<AuthStatus>
    /**
     * Ask for an image file and upload it as the account's profile picture.
     * Resolves null when the file dialog is cancelled.
     */
    setAvatar(): Promise<AuthStatus | null>
    /** Remove the account's profile picture. */
    removeAvatar(): Promise<AuthStatus>
    /** Change this account's password; other devices are signed out by the server. */
    changePassword(currentPassword: string, newPassword: string): Promise<void>
    quickConnectStart(serverUrl: string): Promise<QuickConnectStart>
    quickConnectPoll(secret: string): Promise<AuthStatus | null>
    quickConnectCancel(): Promise<void>
    signOut(): Promise<void>
    servers(): Promise<ServerInfo[]>
    addServer(serverUrl: string): Promise<ServerInfo>
    discover(): Promise<DiscoveredServer[]>
  }
  catalog: {
    home(): Promise<HomeData>
    cachedHome(): Promise<HomeData | null>
    browse(): Promise<BrowseData>
    browseLibrary(
      libraryId: string,
      sort: BrowseSort,
      unwatchedOnly?: boolean,
      start?: number
    ): Promise<BrowsePage>
    favourites(): Promise<Card[]>
    item(id: string): Promise<ItemDetail | null>
    cachedItem(id: string): Promise<ItemDetail | null>
    search(query: string): Promise<SearchData>
  }
  identify: {
    /**
     * Search the server's metadata providers for the right title, for an item
     * whose match is wrong or missing. No year is sent: a year read from the
     * file name is a common reason the scan matched nothing.
     */
    search(kind: IdentifyKind, query: string): Promise<RemoteMatch[]>
    /** Apply one result, replacing the item's match, metadata and images (administrator only). */
    apply(itemId: string, match: RemoteMatch): Promise<void>
  }
  subtitles: {
    /**
     * Whether this account may download subtitles and, for an administrator,
     * which active server plugins can provide them.
     */
    capability(): Promise<SubtitleCapability>
    /**
     * Search the subtitle providers installed on the server. An empty list is
     * normal: no provider matched, or the server has no provider installed.
     */
    search(itemId: string, language: string): Promise<RemoteSubtitle[]>
    /**
     * Download one result onto the server and return its new text track. The
     * server attaches the file to the item; playback does not need restarting.
     */
    download(
      itemId: string,
      subtitleId: string,
      language: string,
      mediaSourceId: string
    ): Promise<DownloadedSubtitle>
  }
  library: {
    /** Ask Jellyfin to scan all libraries (administrator only). */
    scan(): Promise<LibraryScanResult>
    /** Ask Jellyfin to refresh metadata/images for all libraries (administrator only). */
    refreshMetadata(): Promise<LibraryScanResult>
    /** Ask Jellyfin to refresh metadata/images for one movie, series or episode. */
    refreshItem(itemId: string): Promise<LibraryScanResult>
    /**
     * Delete one item and its files from the server, for every user. The server
     * only allows it for an administrator and only where the library permits
     * media deletion, so a refusal comes back as `deleted: false`.
     */
    deleteItem(itemId: string): Promise<DeleteItemResult>
  }
  favourites: {
    toggle(itemId: string, on: boolean): Promise<boolean>
  }
  watch: {
    mark(itemId: string, watched: boolean): Promise<boolean>
  }
  watching: {
    /** Stop showing a series on the series shelf or a movie in Continue watching. */
    stop(id: string, kind: StoppedKind, title: string): Promise<boolean>
    /** Bring a stopped series or movie back. */
    resume(id: string): Promise<boolean>
    /** Series and movies stopped on this account, newest first. */
    stopped(): Promise<StoppedItem[]>
  }
  calendar: {
    /** Releases between two local days, one card per show per day. */
    feed(range: { from: string; to: string; view: CalendarView }): Promise<CalendarFeed>
    /** The next two weeks in Home-row form; null while the first refresh runs. */
    digest(): Promise<CalendarDigest | null>
    /** The next day-card batch for Home's Upcoming strip. Waits for an uncached month. */
    digestPage(from: string): Promise<CalendarDigest | null>
    /**
     * One Home day with the releases its card counted. Reads the cached month
     * only; null when the calendar is off or the month is not cached.
     */
    day(day: string): Promise<CalendarDay | null>
    /** Per-source state for Settings. */
    sources(): Promise<SourceStatus[]>
    /** Networks seen in the calendar data, for the Settings toggles. */
    networks(): Promise<CalendarNetwork[]>
    /** Series hidden from this account's calendar. */
    hidden(): Promise<CalendarHiddenEntry[]>
    hide(entry: CalendarHiddenEntry): Promise<CalendarHiddenEntry[]>
    unhide(id: string): Promise<CalendarHiddenEntry[]>
    /** Shows outside the library the viewer wants on Home. */
    interest(): Promise<CalendarInterest[]>
    setInterest(entry: CalendarInterest, on: boolean): Promise<CalendarInterest[]>
    clearCache(): Promise<void>
    /** Store (or clear, with null) the TMDb key for premieres. */
    setTmdbKey(key: string | null): Promise<SourceStatus>
    hasTmdbKey(): Promise<boolean>
  }
  trailers: {
    /**
     * A YouTube trailer for a library item or an external title, or null when
     * none exists. Reads the library's remote trailers first, then TMDb when a
     * key is configured.
     */
    find(query: TrailerQuery): Promise<Trailer | null>
  }
  playback: {
    open(itemId: string, options?: PlaybackOptions): Promise<PlaybackData | null>
    start(report: ProgressReport): Promise<void>
    progress(report: ProgressReport): Promise<void>
    stop(report: StopReport): Promise<void>
    flush(): Promise<void>
    captions(url: string): Promise<string>
  }
  native: {
    status(): Promise<NativePlayerStatus>
    prewarm(): Promise<void>
    start(itemId: string, options?: NativePlaybackOptions): Promise<NativeStartResult>
    stop(): Promise<void>
    /** Fired when mpv ends playback; subscribe from the hidden renderer. */
    onClosed(listener: (event: NativeClosedEvent) => void): () => void
    /** Acknowledge that the renderer is ready for the window to return. */
    uiReady(): void
  }
  app: {
    version(): Promise<string>
    platform(): Promise<string>
    quit(): void
    toggleFullscreen(): void
    initialItem(): Promise<string | null>
    /** The primary display's HDR signals and a short summary. */
    displayInfo(): Promise<DisplayInfo>
    /** Third-party notices and every licence text, for the in-app viewer. */
    licences(): Promise<string>
  }
  backup: {
    /** Write the selected local sections to a JSON file chosen by the viewer. */
    export(sections: BackupSection[]): Promise<BackupExportResult>
    /** Choose and parse a backup without applying it yet. */
    open(): Promise<BackupOpenResult>
    /** Apply the selected sections of the backup chosen by `open`. */
    apply(sections: BackupSection[]): Promise<BackupApplyResult>
  }
  settings: {
    get(): Promise<Settings>
    set(next: Partial<Settings>): Promise<Settings>
  }
  /** Server-pushed changes, kept in the main process. */
  content: {
    /** Subscribe to library changes; returns an unsubscribe function. */
    onChanged(listener: () => void): () => void
  }
  /**
   * GitHub Releases is the only update channel. `install` replaces this
   * AppImage in place, then closes the app; on SteamOS it is opened again from
   * Steam. The promise rejects when the install is not possible.
   */
  updates: {
    check(): Promise<UpdateInfo>
    /**
     * Notes for every stable release between the running version and the one
     * a check found, newest first. Read when the dialog opens, and cached in
     * the main process for as long as that release is pending.
     */
    notes(): Promise<ReleaseNote[]>
    install(): Promise<void>
  }
}
