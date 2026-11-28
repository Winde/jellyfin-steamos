/** Types shared by the main process, the preload bridge and the renderer. */

export type CardKind = 'movie' | 'series' | 'episode' | 'season' | 'collection' | 'library' | 'person'
export type CardShape = 'poster' | 'landscape' | 'wide' | 'square'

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
}

export interface Row {
  id: string
  title: string
  shape: CardShape
  items: Card[]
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

export interface SeasonBlock {
  id: string
  title: string
  index: number
  episodes: Card[]
}

export type DetailKind = 'movie' | 'series' | 'season' | 'episode' | 'collection'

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
  image: string | null
  image2x: string | null
  favourite: boolean
  watched: boolean
  /** milliseconds */
  resumeAt: number
  playItemId: string | null
  series: { id: string; title: string } | null
  seasonIndex: number | null
  episodeIndex: number | null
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

/** The media pipeline selected in Settings. */
export type PlayerBackend = 'web' | 'ffmpeg'

export interface SidecarInfo {
  available: boolean
  version: string | null
  platform: string
}

/** The primary display's HDR-related signals. */
export interface DisplayInfo {
  hdr: boolean
  colorDepth: number
  depthPerComponent: number
  colorSpace: string
  summary: string
}

export interface PlaybackOptions {
  startAtMs?: number
  audioStreamIndex?: number | null
  subtitleStreamIndex?: number | null
  maxBitrate?: number
  forceTranscode?: boolean
  capabilities?: PlaybackCapabilities
  /** Internal fallback: never use the local audio sidecar for this request. */
  disableSidecar?: boolean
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
  mode: 'direct' | 'hls' | 'local'
  url: string
  /** For local mode: the absolute position where the local stream starts. */
  timelineOffsetMs?: number
  /** True when the FFmpeg sidecar is feeding the player. */
  localAudio?: boolean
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

export interface Settings {
  maxBitrate: number
  autoplayNext: boolean
  /** Web uses Chromium for audio; ffmpeg remuxes unsupported audio locally. */
  playerBackend: PlayerBackend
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
  /** Library ids shown in the rail, or null for every supported library. */
  railLibraries: string[] | null
  /** Allow HDR direct play when the display and codecs support it. */
  hdrEnabled: boolean
}

export interface JellyfinApi {
  auth: {
    session(): Promise<SessionInfo>
    status(): Promise<AuthStatus>
    storage(): Promise<CredentialStorage>
    signIn(serverUrl: string, username: string, password: string): Promise<AuthStatus>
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
    browseLibrary(libraryId: string, sort: BrowseSort, start?: number): Promise<BrowsePage>
    favourites(): Promise<Card[]>
    item(id: string): Promise<ItemDetail | null>
    cachedItem(id: string): Promise<ItemDetail | null>
    search(query: string): Promise<SearchData>
  }
  favourites: {
    toggle(itemId: string, on: boolean): Promise<boolean>
  }
  watch: {
    mark(itemId: string, watched: boolean): Promise<boolean>
  }
  playback: {
    open(itemId: string, options?: PlaybackOptions): Promise<PlaybackData | null>
    start(report: ProgressReport): Promise<void>
    progress(report: ProgressReport): Promise<void>
    stop(report: StopReport): Promise<void>
    flush(): Promise<void>
    captions(url: string): Promise<string>
  }
  app: {
    version(): Promise<string>
    platform(): Promise<string>
    quit(): void
    toggleFullscreen(): void
    initialItem(): Promise<string | null>
    /** The primary display's HDR signals and a short summary. */
    displayInfo(): Promise<DisplayInfo>
    /** Whether the bundled FFmpeg sidecar is present and runnable. */
    sidecarInfo(): Promise<SidecarInfo>
  }
  settings: {
    get(): Promise<Settings>
    set(next: Partial<Settings>): Promise<Settings>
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
