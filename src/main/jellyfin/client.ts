import { nativeImage, net, screen } from 'electron'
import type {
  AudioTrack,
  AuthStatus,
  BrowseData,
  BrowsePage,
  BrowseSort,
  Card,
  DeleteItemResult,
  DetailKind,
  DiscoveredServer,
  DownloadedSubtitle,
  HomeData,
  HomeRowShape,
  IdentifyKind,
  ItemDetail,
  LibraryScanResult,
  LibraryView,
  NextEpisode,
  PlaybackData,
  PlaybackOptions,
  ProgressReport,
  PublicUser,
  QuickConnectStart,
  RemoteMatch,
  RemoteSubtitle,
  Row,
  SeasonBlock,
  SearchData,
  ServerInfo,
  SessionInfo,
  Settings,
  StoppedItem,
  StoppedKind,
  StopReport,
  SubtitleCapability,
  SubtitleTrack
} from '@shared/types'
import { HomeStore, PageStore } from '../cache'
import { hdrAllowedFor, hdrDisplayFrom } from '../display'
import { ProgressQueue, type ProgressEvent } from '../progress-queue'
import { SessionStore, serverInfo, type StoredSession } from '../session'
import { SettingsStore } from '../settings'
import { WatchingStore } from '../watching'
import {
  DEFAULT_HOME_ROW_SHAPES,
  HOME_ROW_LABELS,
  activeWatchingSort,
  jellyfinLanguageCode,
  normalizeHiddenRows,
  normalizeHideWatchedRows,
  normalizeHomeOrder,
  normalizeHomeRowShapes,
  normalizeLanguageCode,
  UNLIMITED_BITRATE
} from '@shared/settings'
import { authHeader } from './auth'
import { filterHomeRows } from './home-rows'
import { languageMatches, pickAudioTrack, pickSubtitleTrack } from './language'
import { playMethodFor } from './playback'
import {
  buildWatchingCards,
  filterStopped,
  WATCHING_LIMIT,
  watchingEntries,
  type WatchingEntry
} from './watching'
import {
  buildDeviceProfile,
  buildNativeDeviceProfile,
  isTextSubtitle,
  msFromTicks,
  nativeStreamUrl,
  normalizeServerUrl,
  resolveServerUrl,
  streamUrl,
  subtitleUrl,
  ticks
} from './profile'
import { backdropUrl, episodeLabel, kindOf, minutesOf, primaryUrl, thumbUrl, toCard, toPersonCard } from './map'
import type {
  AuthenticationResult,
  BaseItem,
  MediaStream,
  PlaybackInfoResponse,
  PluginInfo,
  PublicSystemInfo,
  PublicUserDto,
  QueryResult,
  QuickConnectResult,
  RemoteSearchResult,
  RemoteSubtitleInfo,
  SessionUser
} from './types'

const CARD_FIELDS = 'ProductionYear,SeriesId,PrimaryImageAspectRatio,ChildCount,RecursiveItemCount'
const DETAIL_FIELDS =
  'Overview,Genres,ProductionYear,People,ProviderIds,Taglines,PrimaryImageAspectRatio,ChildCount,RecursiveItemCount'

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export interface JellyfinClientOptions {
  session: SessionStore
  settings: SettingsStore
  watching: WatchingStore
  homeStore: HomeStore
  pageStore: PageStore
  progressPath: string
  fetchImpl?: FetchImpl
  onDataChanged?: () => void
}

type SubtitlePolicy =
  | { IsAdministrator?: boolean; EnableSubtitleManagement?: boolean }
  | undefined

/**
 * Jellyfin's authorization handler lets administrators manage subtitles even
 * when the account policy flag is off, and Jellyfin Web shows the same rule.
 * `EnableSubtitleManagement` defaults to false, including for a fresh admin.
 */
function allowsSubtitleManagement(policy: SubtitlePolicy): boolean {
  return policy?.IsAdministrator === true || policy?.EnableSubtitleManagement === true
}

function sameServer(a: string, b: string): boolean {
  return a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase()
}

function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export class JellyfinClient {
  private static readonly VIRTUAL_CACHE_MS = 5 * 60_000
  private static readonly PLAYED_CACHE_MS = 5 * 60_000
  private static readonly CAPABILITY_CACHE_MS = 10 * 60_000
  private static readonly PLAYED_HISTORY_LIMIT = 5_000
  private readonly fetchImpl: FetchImpl
  private readonly progress: ProgressQueue
  private quickConnect: { serverUrl: string; secret: string } | null = null
  private virtualCache: { scope: string; at: number; items: BaseItem[] } | null = null
  private virtualLoad: Promise<BaseItem[]> | null = null
  private playedCache: { scope: string; at: number; items: BaseItem[] } | null = null
  private subtitleCapabilityCache: { scope: string; at: number; value: SubtitleCapability } | null =
    null
  private calendarRowProvider: (() => Promise<Row | null>) | null = null

  constructor(private readonly options: JellyfinClientOptions) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => net.fetch(input, init))
    this.progress = new ProgressQueue(
      options.progressPath,
      (event) => this.sendProgress(event),
      () => {}
    )
  }

  // ---------------------------------------------------------------- session

  sessionInfo(): SessionInfo {
    return this.options.session.info()
  }

  async status(): Promise<AuthStatus> {
    const session = this.options.session.read()
    if (!session) return this.options.session.info()
    try {
      return this.options.session.info(await this.refreshUser(session))
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        await this.signOut()
        return this.options.session.info()
      }
      return this.options.session.info(session)
    }
  }

  /** Re-read the signed-in account and cache the values the shell shows. */
  private async refreshUser(session: StoredSession): Promise<StoredSession> {
    const me = await this.request<SessionUser>(session.serverUrl, '/Users/Me', {
      token: session.token
    })
    if (!me.Id || !me.Name) return session
    const next: StoredSession = {
      ...session,
      userId: me.Id,
      userName: me.Name,
      isAdministrator: me.Policy?.IsAdministrator === true,
      canManageSubtitles: allowsSubtitleManagement(me.Policy),
      imageTag: me.PrimaryImageTag ?? null
    }
    this.options.session.save(next)
    return next
  }

  async signIn(serverUrl: string, username: string, password: string): Promise<AuthStatus> {
    const previous = this.options.session.read()
    const server = await this.publicInfo(serverUrl)
    const deviceId = this.options.session.deviceId()
    const result = await this.request<AuthenticationResult>(server.url, '/Users/AuthenticateByName', {
      method: 'POST',
      token: null,
      body: { Username: username.trim(), Pw: password }
    })
    if (!result.AccessToken || !result.User?.Id) {
      throw new Error('The server did not return a session.')
    }
    const session: StoredSession = {
      serverUrl: server.url,
      serverId: server.id,
      serverName: server.name,
      serverVersion: server.version,
      userId: result.User.Id,
      userName: result.User.Name ?? username.trim(),
      isAdministrator: result.User.Policy?.IsAdministrator === true,
      canManageSubtitles: allowsSubtitleManagement(result.User.Policy),
      imageTag: result.User.PrimaryImageTag ?? null,
      token: result.AccessToken,
      deviceId
    }
    this.adoptSession(session)
    if (previous && previous.token !== session.token) this.revoke(previous)
    return this.options.session.info(session)
  }

  /** Accounts the server offers on its login screen, the current one included. */
  async users(): Promise<PublicUser[]> {
    const session = this.requireSession()
    const users = await this.request<PublicUserDto[]>(session.serverUrl, '/Users/Public', {
      token: null
    })
    return users.flatMap((user) =>
      user.Id && user.Name
        ? [
            {
              id: user.Id,
              name: user.Name,
              imageTag: user.PrimaryImageTag ?? null,
              hasPassword: user.HasPassword ?? undefined,
              lastLogin: user.LastLoginDate ?? null
            }
          ]
        : []
    )
  }

  /**
   * Sign in as another account on the same server. Nothing changes until the
   * server accepts the credentials, so a wrong password leaves the current
   * viewer signed in. The old token is revoked once the new session is saved.
   */
  async switchUser(userId: string, password: string): Promise<AuthStatus> {
    const previous = this.requireSession()
    if (userId === previous.userId) return this.options.session.info(previous)

    const users = await this.request<PublicUserDto[]>(previous.serverUrl, '/Users/Public', {
      token: null
    })
    const target = users.find((user) => user.Id === userId)
    if (!target?.Name) throw new Error('That account is not available on this server.')

    const result = await this.request<AuthenticationResult>(
      previous.serverUrl,
      '/Users/AuthenticateByName',
      {
        method: 'POST',
        token: null,
        body: { Username: target.Name, Pw: password }
      }
    )
    if (!result.AccessToken || !result.User?.Id) {
      throw new Error('The server did not return a session.')
    }
    if (result.User.Id !== target.Id) {
      throw new Error('The server signed in a different account.')
    }

    const next: StoredSession = {
      ...previous,
      userId: result.User.Id,
      userName: result.User.Name ?? target.Name,
      isAdministrator: result.User.Policy?.IsAdministrator === true,
      canManageSubtitles: allowsSubtitleManagement(result.User.Policy),
      imageTag: result.User.PrimaryImageTag ?? null,
      token: result.AccessToken,
      deviceId: this.options.session.deviceId()
    }
    this.adoptSession(next)
    this.revoke(previous)
    return this.options.session.info(next)
  }

  /** Square-crop and upload an image as this account's profile picture. */
  async setUserImage(path: string): Promise<AuthStatus> {
    const session = this.requireSession()
    const source = nativeImage.createFromPath(path)
    if (source.isEmpty()) throw new Error('That file is not an image Jellyfin TV can read.')
    const { width, height } = source.getSize()
    const side = Math.min(width, height)
    if (!side) throw new Error('That image has no pixels.')
    // Jellyfin shows profile pictures as squares; crop the centre so the same
    // image looks right in every client, and keep the upload small.
    const square = source.crop({
      x: Math.floor((width - side) / 2),
      y: Math.floor((height - side) / 2),
      width: side,
      height: side
    })
    const edge = Math.min(512, side)
    const image =
      edge < side ? square.resize({ width: edge, height: edge, quality: 'best' }) : square
    await this.requestImage(
      session,
      `/UserImage${query({ userId: session.userId })}`,
      'POST',
      image.toPNG().toString('base64'),
      'image/png'
    )
    return this.options.session.info(await this.refreshUser(session))
  }

  async removeUserImage(): Promise<AuthStatus> {
    const session = this.requireSession()
    await this.requestImage(
      session,
      `/UserImage${query({ userId: session.userId })}`,
      'DELETE'
    )
    return this.options.session.info(await this.refreshUser(session))
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const session = this.requireSession()
    await this.request(session.serverUrl, '/Users/Password', {
      method: 'POST',
      token: session.token,
      body: { CurrentPw: currentPassword, NewPw: newPassword, ResetPassword: false }
    })
  }

  /** End a device session whose token is no longer in use. */
  private revoke(session: StoredSession): void {
    void this.request(session.serverUrl, '/Sessions/Logout', {
      method: 'POST',
      token: session.token
    }).catch(() => undefined)
  }

  async quickConnectStart(serverUrl: string): Promise<QuickConnectStart> {
    const server = await this.publicInfo(serverUrl)
    const result = await this.request<QuickConnectResult>(server.url, '/QuickConnect/Initiate', {
      method: 'POST',
      token: null
    })
    if (!result.Secret || !result.Code) throw new Error('Quick Connect is not available.')
    this.quickConnect = { serverUrl: server.url, secret: result.Secret }
    return { code: result.Code, secret: result.Secret }
  }

  async quickConnectPoll(secret: string): Promise<AuthStatus | null> {
    if (!this.quickConnect) throw new Error('Start Quick Connect first.')
    const previous = this.options.session.read()
    const { serverUrl } = this.quickConnect
    const state = await this.request<QuickConnectResult>(
      serverUrl,
      `/QuickConnect/Connect${query({ secret })}`,
      { token: null }
    )
    if (!state.Authenticated) return null
    const result = await this.request<AuthenticationResult>(
      serverUrl,
      '/Users/AuthenticateWithQuickConnect',
      { method: 'POST', token: null, body: { Secret: secret } }
    )
    if (!result.AccessToken || !result.User?.Id) throw new Error('Quick Connect did not return a session.')
    const server = await this.publicInfo(serverUrl)
    const session: StoredSession = {
      serverUrl: server.url,
      serverId: server.id,
      serverName: server.name,
      serverVersion: server.version,
      userId: result.User.Id,
      userName: result.User.Name ?? 'Jellyfin user',
      isAdministrator: result.User.Policy?.IsAdministrator === true,
      canManageSubtitles: allowsSubtitleManagement(result.User.Policy),
      imageTag: result.User.PrimaryImageTag ?? null,
      token: result.AccessToken,
      deviceId: this.options.session.deviceId()
    }
    this.quickConnect = null
    this.adoptSession(session)
    if (previous && previous.token !== session.token) this.revoke(previous)
    return this.options.session.info(session)
  }

  async quickConnectCancel(): Promise<void> {
    this.quickConnect = null
  }

  async signOut(): Promise<void> {
    const signedIn = this.options.session.read()
    if (signedIn) this.revoke(signedIn)
    this.options.session.clear()
    this.progress.clear()
    this.options.homeStore.clear()
    this.options.pageStore.clear()
    this.quickConnect = null
    this.subtitleCapabilityCache = null
    this.clearContentCache()
    this.options.onDataChanged?.()
  }

  /** Drop catalog data that lives only in memory, after a scan or library event. */
  clearContentCache(): void {
    this.virtualCache = null
    this.virtualLoad = null
    this.playedCache = null
  }

  async publicInfo(serverUrl: string): Promise<ServerInfo> {
    const url = normalizeServerUrl(serverUrl)
    const info = await this.request<PublicSystemInfo>(url, '/System/Info/Public', { token: null })
    if (!info.Id || !info.ServerName) throw new Error('That address is not a Jellyfin server.')
    return {
      url,
      name: info.ServerName,
      version: info.Version ?? '',
      id: info.Id,
      product: info.ProductName,
      localAddress: info.LocalAddress
    }
  }

  async discover(): Promise<DiscoveredServer[]> {
    return discoverServers()
  }

  async servers(): Promise<ServerInfo[]> {
    const current = this.options.session.read()
    return current ? [serverInfo(current)] : []
  }

  private adoptSession(session: StoredSession): void {
    this.options.homeStore.clear()
    this.options.pageStore.clear()
    this.subtitleCapabilityCache = null
    this.options.session.save(session)
    this.ensureQueue()
    this.clearContentCache()
    this.options.onDataChanged?.()
  }

  private ensureQueue(): void {
    const session = this.options.session.read()
    if (session) this.progress.load(`${session.serverId}:${session.userId}`)
  }

  private scope(): string {
    const session = this.requireSession()
    return `${session.serverId}:${session.userId}`
  }

  private requireSession(): StoredSession {
    const session = this.options.session.read()
    if (!session) throw new Error('Sign in first.')
    return session
  }

  private async request<T>(
    serverUrl: string,
    path: string,
    options: {
      method?: string
      body?: unknown
      token?: string | null
    } = {}
  ): Promise<T> {
    const session = this.options.session.read()
    const explicit = options.token
    const token =
      explicit !== undefined
        ? explicit
        : session && sameServer(session.serverUrl, serverUrl)
          ? session.token
          : null
    const headers = new Headers()
    headers.set('Accept', 'application/json')
    headers.set('Authorization', authHeader(this.options.session.deviceId(), token))
    if (options.body !== undefined) headers.set('Content-Type', 'application/json')
    const response = await this.fetchImpl(`${serverUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    })
    if (!response.ok) {
      let message = response.statusText
      try {
        message = (await response.text()) || message
      } catch {
        // Keep the status text.
      }
      throw new HttpError(response.status, message)
    }
    if (response.status === 204) return undefined as T
    const text = await response.text()
    return (text ? JSON.parse(text) : undefined) as T
  }

  /**
   * Post image bytes the way Jellyfin's image endpoints expect them: the body
   * is base64 text and the content type names the image format.
   */
  private async requestImage(
    session: StoredSession,
    path: string,
    method: 'POST' | 'DELETE',
    body?: string,
    contentType?: string
  ): Promise<void> {
    const headers = new Headers()
    headers.set('Accept', 'application/json')
    headers.set('Authorization', authHeader(this.options.session.deviceId(), session.token))
    if (body !== undefined) headers.set('Content-Type', contentType ?? 'application/octet-stream')
    const response = await this.fetchImpl(`${session.serverUrl}${path}`, {
      method,
      headers,
      body
    })
    if (!response.ok) {
      let message = response.statusText
      try {
        message = (await response.text()) || message
      } catch {
        // Keep the status text.
      }
      throw new HttpError(response.status, message)
    }
  }

  // ---------------------------------------------------------------- catalog

  async views(): Promise<LibraryView[]> {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(session.serverUrl, `/UserViews${query({ includeHidden: false })}`)
    return (result.Items ?? [])
      .filter((item) => item.Type === 'CollectionFolder' || item.Type === 'UserView')
      .map((item) => ({
        id: item.Id ?? '',
        name: item.Name ?? 'Library',
        collectionType: item.CollectionType ?? null,
        itemTypes: itemTypesFor(item.CollectionType ?? null)
      }))
      .filter((view) => view.itemTypes.length > 0 && view.id)
  }

  async home(): Promise<HomeData> {
    const session = this.requireSession()
    const views = await this.views()
    const settings = this.options.settings.get()
    const shapes: Record<string, HomeRowShape> = {
      ...DEFAULT_HOME_ROW_SHAPES,
      ...normalizeHomeRowShapes(settings.homeRowShapes)
    }
    const hidden = normalizeHiddenRows(settings.hiddenHomeRows)
    const watchingEnabled = !hidden.includes('watching')
    // One Next Up read feeds both the episode row and the series row; when the
    // series row is hidden there is no reason to ask for the larger pool.
    const nextUpLimit = watchingEnabled ? WATCHING_LIMIT + 4 : 12
    const stopped = this.options.watching.ids(`${session.serverId}:${session.userId}`)
    // Caught-up shows need playback history and virtual episodes; only read
    // them when the shelf is visible.
    const playedRequest = watchingEnabled
      ? this.recentPlayedItems().catch(() => [] as BaseItem[])
      : Promise.resolve([] as BaseItem[])
    const virtualRequest = this.allVirtualEpisodes().catch(() => [] as BaseItem[])
    const [resume, nextUpItems, playedItems, virtualItems, latestMovies, latestEpisodes, favourites] = await Promise.all([
      this.resumeRow(shapes.continue).catch(() => [] as Card[]),
      this.nextUpItems(nextUpLimit).catch(() => [] as BaseItem[]),
      playedRequest,
      virtualRequest,
      this.latestRow(views, 'movies', 'Movie', shapes['latest-movies']).catch(() => [] as Card[]),
      this.latestEpisodesRow(views, shapes['latest-episodes']).catch(() => [] as Card[]),
      this.favouritesRow(shapes.favourites).catch(() => [] as Card[])
    ])
    const continueWatching = filterStopped(resume, stopped)
    const nextUp = filterStopped(
      nextUpItems.map((item) => toCard(session.serverUrl, item, shapes.nextup)),
      stopped
    )
    const entries = watchingEnabled
      ? watchingEntries(
          nextUpItems,
          playedItems,
          virtualItems,
          stopped,
          activeWatchingSort(settings.watchingSort)
        )
      : []
    const watching = entries.length
      ? await this.watchingRow(entries, shapes.watching).catch(() => [] as Card[])
      : []

    const rows: HomeData['rows'] = []
    if (continueWatching.length) {
      rows.push({ id: 'continue', title: 'Continue watching', shape: shapes.continue, items: continueWatching })
    }
    if (watching.length) {
      rows.push({ id: 'watching', title: HOME_ROW_LABELS.watching, shape: shapes.watching, items: watching })
    }
    if (nextUp.length) {
      rows.push({ id: 'nextup', title: 'Next up', shape: shapes.nextup, items: nextUp.slice(0, 12) })
    }
    if (views.length) {
      rows.push({
        id: 'media',
        title: 'My media',
        shape: 'wide',
        items: views.map((view) => libraryCard(view))
      })
    }
    if (latestMovies.length) rows.push({ id: 'latest-movies', title: 'Recently added movies', shape: shapes['latest-movies'], items: latestMovies })
    if (latestEpisodes.length) rows.push({ id: 'latest-episodes', title: 'Recently added episodes', shape: shapes['latest-episodes'], items: latestEpisodes })
    if (favourites.length) rows.push({ id: 'favourites', title: 'Favourites', shape: shapes.favourites, items: favourites })

    if (settings.calendar.enabled && this.calendarRowProvider) {
      const row = await withBudget(this.calendarRowProvider(), 250)
      if (row) rows.push({ ...row, shape: shapes[row.id] ?? row.shape })
    }

    const visible = filterHomeRows(
      rows,
      hidden,
      normalizeHideWatchedRows(settings.hideWatchedRows)
    )
    const order = normalizeHomeOrder(settings.homeOrder)
    const rank = new Map(order.map((id, index) => [id, index]))
    visible.sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999))

    const data = { rows: visible }
    if (visible.length) this.options.homeStore.save(this.scope(), data)
    return data
  }

  async stopWatching(id: string, kind: StoppedKind, title: string): Promise<boolean> {
    this.options.watching.stop(this.scope(), { id, kind, title })
    // The row and every episode shelf change, so the boot cache cannot survive.
    this.options.homeStore.clear()
    this.options.onDataChanged?.()
    return true
  }

  async resumeWatching(id: string): Promise<boolean> {
    this.options.watching.resume(this.scope(), id)
    this.options.homeStore.clear()
    this.options.onDataChanged?.()
    return true
  }

  async stoppedItems(): Promise<StoppedItem[]> {
    return this.options.watching.list(this.scope())
  }

  /** Wired by the calendar service so Home can draw the day strip. */
  setCalendarRowProvider(provider: (() => Promise<Row | null>) | null): void {
    this.calendarRowProvider = provider
  }

  currentServerUrl(): string {
    return this.requireSession().serverUrl
  }

  /**
   * The episodes the library knows in a window: files plus virtual items the
   * server created for missing and unaired episodes.
   */
  async calendarLibraryEpisodes(
    from: string,
    to: string
  ): Promise<{ owned: BaseItem[]; virtual: BaseItem[] }> {
    const session = this.requireSession()
    const common = {
      recursive: true,
      includeItemTypes: 'Episode',
      fields: CARD_FIELDS,
      enableUserData: true,
      enableImages: true,
      imageTypeLimit: 1,
      sortBy: 'PremiereDate',
      sortOrder: 'Ascending',
      limit: 500,
      minPremiereDate: `${from}T00:00:00Z`,
      maxPremiereDate: `${to}T23:59:59Z`
    }
    const [owned, virtual] = await Promise.all([
      this.request<QueryResult>(
        session.serverUrl,
        `/Items${query({ ...common, excludeLocationTypes: 'Virtual' })}`,
        { token: session.token }
      ),
      this.request<QueryResult>(
        session.serverUrl,
        `/Items${query({ ...common, locationTypes: 'Virtual' })}`,
        { token: session.token }
      )
    ])
    return { owned: owned.Items ?? [], virtual: virtual.Items ?? [] }
  }

  /** TMDb/TVDB/IMDb ids for the series this account can see, for premiere matching. */
  async calendarSeriesProviders(): Promise<
    { id: string; name: string; tmdb?: string; tvdb?: string; imdb?: string }[]
  > {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/Items${query({
        recursive: true,
        includeItemTypes: 'Series',
        fields: 'ProviderIds',
        enableImages: false,
        enableUserData: false,
        limit: 2000
      })}`,
      { token: session.token }
    )
    return (result.Items ?? [])
      .filter((item) => Boolean(item.Id))
      .map((item) => ({
        id: item.Id as string,
        name: item.Name ?? 'Series',
        tmdb: item.ProviderIds?.Tmdb,
        tvdb: item.ProviderIds?.Tvdb,
        imdb: item.ProviderIds?.Imdb
      }))
  }

  /** Trailer links the server holds for one item; empty when it has none. */
  async remoteTrailers(itemId: string): Promise<{ url: string; name?: string }[]> {
    const session = this.requireSession()
    try {
      const item = await this.request<BaseItem>(
        session.serverUrl,
        `/Items/${encodeURIComponent(itemId)}${query({
          userId: session.userId,
          fields: 'RemoteTrailers',
          enableUserData: false,
          enableImages: false
        })}`,
        { token: session.token }
      )
      return (item.RemoteTrailers ?? [])
        .filter((trailer): trailer is { Url: string; Name?: string } =>
          Boolean(trailer.Url)
        )
        .map((trailer) => ({
          url: trailer.Url,
          ...(trailer.Name ? { name: trailer.Name } : {})
        }))
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return []
      throw error
    }
  }

  async cachedHome(): Promise<HomeData | null> {
    const session = this.options.session.read()
    if (!session) return null
    return this.options.homeStore.read(`${session.serverId}:${session.userId}`)
  }

  async scanLibraries(): Promise<LibraryScanResult> {
    const session = this.requireSession()
    try {
      await this.request<void>(session.serverUrl, '/Library/Refresh', {
        method: 'POST',
        token: session.token
      })
      this.clearContentCache()
      return {
        started: true,
        message:
          'Library scan started. Jellyfin removes items whose files are gone when the scan finishes.'
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        return {
          started: false,
          message: 'A Jellyfin administrator account is required to scan libraries.'
        }
      }
      throw error
    }
  }

  async refreshMetadata(): Promise<LibraryScanResult> {
    try {
      const views = await this.views()
      if (!views.length) {
        return { started: false, message: 'No libraries are visible to this account.' }
      }
      for (const view of views) {
        await this.refreshItem(view.id)
      }
      this.clearContentCache()
      return {
        started: true,
        message:
          'Metadata and image refresh requested for all libraries. This can take several minutes.'
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        return {
          started: false,
          message: 'A Jellyfin administrator account is required to refresh metadata.'
        }
      }
      throw error
    }
  }

  async refreshItemMetadata(itemId: string): Promise<LibraryScanResult> {
    try {
      await this.refreshItem(itemId)
      this.clearContentCache()
      return {
        started: true,
        message: 'Metadata and image refresh requested. This can take a moment.'
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        return {
          started: false,
          message: 'A Jellyfin administrator account is required to refresh metadata.'
        }
      }
      throw error
    }
  }

  /**
   * Delete one item and its files. The server allows this only for an
   * administrator, and newer servers also require the library to permit media
   * deletion, so a refusal is a normal result rather than a thrown error.
   */
  async deleteItem(itemId: string): Promise<DeleteItemResult> {
    const session = this.requireSession()
    try {
      await this.request<void>(session.serverUrl, `/Items/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
        token: session.token
      })
      this.options.homeStore.clear()
      this.options.pageStore.clear()
      this.clearContentCache()
      this.options.onDataChanged?.()
      return { deleted: true, message: 'Deleted from the server.' }
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status === 401 || error.status === 403) {
          return {
            deleted: false,
            message:
              'The server did not allow deleting this item. Deleting needs a Jellyfin administrator account and a library that allows media deletion.'
          }
        }
        if (error.status === 404) {
          return { deleted: false, message: 'That item is no longer in the library.' }
        }
      }
      throw error
    }
  }

  private async refreshItem(itemId: string): Promise<void> {
    const session = this.requireSession()
    await this.request<void>(
      session.serverUrl,
      `/Items/${encodeURIComponent(itemId)}/Refresh${query({
        recursive: true,
        metadataRefreshMode: 'FullRefresh',
        imageRefreshMode: 'FullRefresh',
        replaceAllMetadata: false,
        replaceAllImages: true
      })}`,
      { method: 'POST', token: session.token }
    )
  }

  /**
   * The server's own Identify search. It goes through whichever metadata
   * providers the library has enabled, so it finds titles the scan missed.
   */
  async searchRemoteMatches(kind: IdentifyKind, queryText: string): Promise<RemoteMatch[]> {
    const session = this.requireSession()
    const name = queryText.trim()
    if (name.length < 2) return []
    const results = await this.request<RemoteSearchResult[]>(
      session.serverUrl,
      `/Items/RemoteSearch/${kind === 'movie' ? 'Movie' : 'Series'}`,
      {
        method: 'POST',
        token: session.token,
        // Name only on purpose: the item's stored year is usually what broke
        // the match, so sending it again would hide the right result.
        body: { SearchInfo: { Name: name } }
      }
    )
    return (results ?? []).map((result, index) => {
      const providerIds = result.ProviderIds ?? {}
      const identity = Object.keys(providerIds)
        .sort()
        .map((key) => `${key}:${providerIds[key]}`)
        .join(',')
      return {
        key: `${result.SearchProviderName ?? 'provider'}:${
          identity || `${result.Name ?? ''}:${result.ProductionYear ?? ''}:${index}`
        }`,
        name: result.Name ?? 'Untitled',
        year: result.ProductionYear ?? null,
        provider: result.SearchProviderName ?? null,
        overview: result.Overview ?? '',
        image: result.ImageUrl ?? null,
        providerIds,
        payload: result
      }
    })
  }

  /**
   * Apply one Identify result. The server stores the provider ids and fetches
   * the rest, including seasons and episodes for a series, before it answers.
   */
  async applyRemoteMatch(itemId: string, match: RemoteMatch): Promise<void> {
    const session = this.requireSession()
    try {
      await this.request<void>(
        session.serverUrl,
        `/Items/RemoteSearch/Apply/${encodeURIComponent(itemId)}${query({
          replaceAllImages: true
        })}`,
        { method: 'POST', token: session.token, body: match.payload }
      )
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        throw new Error('A Jellyfin administrator account is required to fix a match.')
      }
      throw error
    }
    this.options.homeStore.clear()
    this.options.pageStore.clear()
    this.clearContentCache()
    this.options.onDataChanged?.()
  }

  /**
   * Jellyfin has no endpoint that lists subtitle providers, so an
   * administrator's installed-plugin list is the closest check. A non-admin
   * still gets the account answer, and the first search reveals the rest.
   */
  async subtitleCapability(): Promise<SubtitleCapability> {
    const session = this.requireSession()
    // Include the policy bits: a refreshed /Users/Me can change either one
    // without changing the account, and the cached answer would then be stale.
    const scope = `${session.serverId}:${session.userId}:${
      session.canManageSubtitles ? 1 : 0
    }:${session.isAdministrator ? 1 : 0}`
    if (
      this.subtitleCapabilityCache?.scope === scope &&
      Date.now() - this.subtitleCapabilityCache.at < JellyfinClient.CAPABILITY_CACHE_MS
    ) {
      return this.subtitleCapabilityCache.value
    }
    const value = await this.resolveSubtitleCapability(session)
    this.subtitleCapabilityCache = { scope, at: Date.now(), value }
    return value
  }

  private async resolveSubtitleCapability(session: StoredSession): Promise<SubtitleCapability> {
    // Jellyfin lets administrators manage subtitles regardless of the policy
    // flag, which defaults to false even for the first admin of a server.
    const canManage = session.isAdministrator === true || session.canManageSubtitles === true
    if (!canManage) return { canManage: false, providers: null }
    if (!session.isAdministrator) return { canManage: true, providers: null }
    try {
      const plugins = await this.request<PluginInfo[]>(session.serverUrl, '/Plugins', {
        token: session.token
      })
      const providers = (plugins ?? [])
        .filter((plugin) => plugin.Status === 'Active')
        .filter((plugin) => {
          const text = `${plugin.Name ?? ''} ${plugin.Description ?? ''}`.toLowerCase()
          return text.includes('subtitle') && !text.includes('extract')
        })
        .map((plugin) => plugin.Name ?? 'Subtitle provider')
      return { canManage: true, providers }
    } catch {
      // The plugin list only refines the empty state. A failed listing must
      // never hide search, especially in the native player, which has no
      // renderer-side fallback; the search itself reports a server problem.
      return { canManage: true, providers: null }
    }
  }

  /**
   * Search the subtitle providers installed on the server. The endpoint takes
   * an ISO 639-2 code, while the app stores short codes. A server with no
   * subtitle provider answers with an empty list, which is not an error.
   */
  async searchRemoteSubtitles(itemId: string, language: string): Promise<RemoteSubtitle[]> {
    const session = this.requireSession()
    const code = jellyfinLanguageCode(language)
    try {
      const results = await this.request<RemoteSubtitleInfo[]>(
        session.serverUrl,
        `/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(code)}`,
        { token: session.token }
      )
      return (results ?? []).flatMap((result) =>
        result.Id
          ? [
              {
                id: result.Id,
                name: result.Name?.trim() || 'Untitled subtitle',
                provider: result.ProviderName ?? null,
                language:
                  normalizeLanguageCode(result.ThreeLetterISOLanguageName) ??
                  result.ThreeLetterISOLanguageName ??
                  null,
                format: result.Format ?? null,
                author: result.Author ?? null,
                comment: result.Comment ?? null,
                downloadCount: result.DownloadCount ?? null,
                rating: result.CommunityRating ?? null,
                isHashMatch: result.IsHashMatch === true,
                forced: result.Forced === true,
                hearingImpaired: result.HearingImpaired === true
              }
            ]
          : []
      )
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        throw new Error(
          'This account cannot download subtitles. A Jellyfin administrator can allow it in the user profile.'
        )
      }
      throw error
    }
  }

  /**
   * Download one provider result and wait for the server to attach it. The new
   * stream is returned as a text track with its WebVTT already read, so the
   * player can show it on the running stream instead of renegotiating playback.
   */
  async downloadRemoteSubtitle(
    itemId: string,
    subtitleId: string,
    language: string,
    mediaSourceId: string
  ): Promise<DownloadedSubtitle> {
    const session = this.requireSession()
    const itemBefore = await this.getItem(itemId)
    const before = new Set(
      subtitleStreamsFor(itemBefore, mediaSourceId).map((stream) => subtitleStreamKey(stream))
    )

    try {
      await this.request<void>(
        session.serverUrl,
        `/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(subtitleId)}`,
        { method: 'POST', token: session.token }
      )
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        throw new Error(
          'This account cannot download subtitles. A Jellyfin administrator can allow it in the user profile.'
        )
      }
      throw error
    }

    // The provider download is synchronous, but the item's stream list can take
    // a moment to reflect the saved file. Poll briefly instead of guessing.
    const deadline = Date.now() + 8_000
    const fallbackAt = Date.now() + 3_000
    let stream: MediaStream | undefined
    while (!stream && Date.now() < deadline) {
      const streams = subtitleStreamsFor(await this.getItem(itemId), mediaSourceId)
      const added = streams.filter(
        (candidate) => candidate.Index != null && !before.has(subtitleStreamKey(candidate))
      )
      stream =
        added.find((candidate) => languageMatches(candidate.Language, language)) ?? added[0]
      if (!stream && Date.now() >= fallbackAt) {
        // Downloading another subtitle in a language the item already has can
        // reuse its stream index instead of adding one. Prefer the external
        // text file the provider just wrote over an embedded track.
        stream =
          streams.find(
            (candidate) =>
              candidate.IsExternal &&
              candidate.Index != null &&
              languageMatches(candidate.Language, language)
          ) ??
          streams.find(
            (candidate) => candidate.Index != null && languageMatches(candidate.Language, language)
          )
      }
      if (!stream) await delay(150)
    }
    if (!stream || stream.Index == null) {
      throw new Error(
        'Jellyfin saved the subtitle but has not attached it to this item yet. Try again in a moment.'
      )
    }

    const index = stream.Index
    const deliveryUrl = this.subtitleDelivery(
      session,
      itemId,
      mediaSourceId,
      index,
      stream.DeliveryUrl
    )
    const captions = await this.readSubtitleText(deliveryUrl)
    return {
      track: {
        index,
        label: stream.DisplayTitle ?? stream.Language ?? `Subtitle ${index}`,
        language: normalizeLanguageCode(stream.Language) ?? stream.Language ?? null,
        codec: stream.Codec ?? null,
        isText: isTextSubtitle(stream.Codec, stream.IsTextSubtitleStream),
        deliveryUrl,
        selected: false,
        ...(captions ? { captions } : {})
      },
      captions
    }
  }

  /** A just-saved subtitle can 404 for a moment while the server indexes it. */
  private async readSubtitleText(url: string): Promise<string> {
    const deadline = Date.now() + 4_000
    while (Date.now() < deadline) {
      try {
        const text = await this.captions(url)
        if (text.trim()) return text
      } catch {
        // Try again until the deadline.
      }
      await delay(150)
    }
    return ''
  }

  async browse(): Promise<BrowseData> {
    return { libraries: await this.views() }
  }

  async favourites(): Promise<Card[]> {
    return this.favouritesRow()
  }

  private async resumeRow(shape: 'poster' | 'landscape'): Promise<Card[]> {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/UserItems/Resume${query({
        limit: 12,
        mediaTypes: 'Video',
        includeItemTypes: 'Movie,Episode',
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    return (result.Items ?? []).map((item) => toCard(session.serverUrl, item, shape))
  }

  private async nextUpItems(limit: number): Promise<BaseItem[]> {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/Shows/NextUp${query({
        limit,
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1,
        enableResumable: true
      })}`,
      { token: session.token }
    )
    return result.Items ?? []
  }

  /**
   * Recently played or in-progress episodes with their LastPlayedDate. Used to
   * find the furthest point reached in each series and to order the shelf.
   */
  private async recentPlayedItems(): Promise<BaseItem[]> {
    const session = this.requireSession()
    const scope = `${session.serverId}:${session.userId}`
    if (
      this.playedCache &&
      this.playedCache.scope === scope &&
      Date.now() - this.playedCache.at < JellyfinClient.PLAYED_CACHE_MS
    ) {
      return this.playedCache.items
    }
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/Items${query({
        recursive: true,
        includeItemTypes: 'Episode',
        sortBy: 'DatePlayed',
        sortOrder: 'Descending',
        limit: JellyfinClient.PLAYED_HISTORY_LIMIT,
        enableUserData: true,
        enableImages: false
      })}`,
      { token: session.token }
    )
    const items = (result.Items ?? []).filter(
      (item) =>
        Boolean(item.UserData?.LastPlayedDate) ||
        Boolean(item.UserData?.Played) ||
        (item.UserData?.PlaybackPositionTicks ?? 0) > 0
    )
    this.playedCache = { scope, at: Date.now(), items }
    return items
  }

  /**
   * Resolve the series behind the entries in one read. Series progress and
   * unplayed counts come with it; a fully played series is still kept, because
   * the entry can come from a missing or announced episode after it.
   */
  private async watchingRow(
    entries: readonly WatchingEntry[],
    shape: HomeRowShape
  ): Promise<Card[]> {
    if (!entries.length) return []
    const session = this.requireSession()
    const ids = entries.map((entry) => entry.seriesId)
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/Items${query({
        ids: ids.join(','),
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    return buildWatchingCards(session.serverUrl, result.Items ?? [], entries, shape)
  }

  private async latestRow(
    views: LibraryView[],
    collectionType: string,
    itemType: string,
    shape: 'poster' | 'landscape'
  ): Promise<Card[]> {
    const session = this.requireSession()
    const view = views.find((item) => item.collectionType === collectionType)
    if (!view) return []
    const result = await this.request<BaseItem[]>(
      session.serverUrl,
      `/Items/Latest${query({
        parentId: view.id,
        limit: 18,
        includeItemTypes: itemType,
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    return result.map((item) => toCard(session.serverUrl, item, shape))
  }

  private async latestEpisodesRow(
    views: LibraryView[],
    shape: 'poster' | 'landscape'
  ): Promise<Card[]> {
    const session = this.requireSession()
    const view = views.find((item) => item.collectionType === 'tvshows')
    if (!view) return []
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/Items${query({
        parentId: view.id,
        recursive: true,
        includeItemTypes: 'Episode',
        // Virtual missing entries can be the newest items on the server. Filter
        // them in the query so they cannot fill the limit and leave the row empty.
        excludeLocationTypes: 'Virtual',
        sortBy: 'DateCreated',
        sortOrder: 'Descending',
        limit: 18,
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    return (result.Items ?? [])
      .filter((item) => item.LocationType !== 'Virtual')
      .map((item) => toCard(session.serverUrl, item, shape))
  }

  private async favouritesRow(shape: 'poster' | 'landscape' = 'poster'): Promise<Card[]> {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/Items${query({
        filters: 'IsFavorite',
        recursive: true,
        includeItemTypes: 'Movie,Series,BoxSet',
        sortBy: 'DateCreated',
        sortOrder: 'Descending',
        limit: 100,
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    return (result.Items ?? []).map((item) => toCard(session.serverUrl, item, shape))
  }

  async browseLibrary(
    libraryId: string,
    sort: BrowseSort,
    unwatchedOnly = false,
    start = 0
  ): Promise<BrowsePage> {
    const session = this.requireSession()
    const libraries = await this.views()
    const library =
      libraries.find((item) => item.id === libraryId) ??
      ({ id: libraryId, name: 'Library', collectionType: null, itemTypes: ['Movie', 'Series', 'BoxSet'] } as LibraryView)
    const sortBy = sort === 'newest' || sort === 'oldest' ? 'DateCreated' : 'SortName'
    const sortOrder = sort === 'newest' || sort === 'reverse-alpha' ? 'Descending' : 'Ascending'
    const path = `/Items${query({
      parentId: libraryId,
      recursive: true,
      includeItemTypes: library.itemTypes.join(','),
      filters: unwatchedOnly ? 'IsUnplayed' : undefined,
      sortBy,
      sortOrder,
      startIndex: start,
      limit: 120,
      fields: CARD_FIELDS,
      enableUserData: true,
      enableImages: true,
      imageTypeLimit: 1,
      enableTotalRecordCount: true
    })}`
    const result = await this.request<QueryResult>(session.serverUrl, path)
    return {
      library,
      sort,
      items: (result.Items ?? []).map((item) => toCard(session.serverUrl, item)),
      total: result.TotalRecordCount ?? result.Items?.length ?? 0,
      start
    }
  }

  async item(id: string): Promise<ItemDetail | null> {
    const session = this.requireSession()
    const item = await this.getItem(id)
    if (!item) return null
    const kind = kindOf(item)
    if (kind === 'library' || kind === 'person') return null
    const detailKind = kind as DetailKind

    const detail: ItemDetail = {
      id: item.Id ?? id,
      kind: detailKind,
      title: item.Name ?? 'Untitled',
      overview: item.Overview ?? '',
      tagline: item.Taglines?.[0] ?? null,
      year: item.ProductionYear ?? null,
      minutes: minutesOf(item),
      rating: item.OfficialRating ?? null,
      genres: item.Genres ?? [],
      providerIds: item.ProviderIds ?? {},
      image: backdropUrl(session.serverUrl, item, 1920),
      image2x: backdropUrl(session.serverUrl, item, 2560),
      favourite: Boolean(item.UserData?.IsFavorite),
      watched: Boolean(item.UserData?.Played),
      stoppedWatching:
        (kind === 'series' || kind === 'movie') &&
        this.options.watching.isStopped(`${session.serverId}:${session.userId}`, item.Id ?? id),
      resumeAt: msFromTicks(item.UserData?.PlaybackPositionTicks),
      playItemId:
        (kind === 'movie' || kind === 'episode') && item.LocationType !== 'Virtual'
          ? item.Id ?? null
          : null,
      series: item.SeriesId
        ? { id: item.SeriesId, title: item.SeriesName ?? 'Series' }
        : null,
      seasonIndex: item.ParentIndexNumber ?? null,
      episodeIndex: item.IndexNumber ?? null,
      premiereDate: item.PremiereDate ?? null,
      available: item.LocationType !== 'Virtual',
      canDelete: Boolean(item.CanDelete),
      seasons: [],
      people: [],
      similar: [],
      collection: null,
      rows: []
    }

    if (kind === 'movie') {
      const [similar, collection] = await Promise.all([
        this.similar(session.serverUrl, detail.id).catch(() => [] as Card[]),
        this.collectionFor(session.serverUrl, detail.id).catch(() => null)
      ])
      detail.similar = similar
      detail.collection = collection
      detail.people = peopleCards(session.serverUrl, item)
      detail.rows = rowsFor(detail)
    }

    if (kind === 'series') {
      const seasons = await this.seasonsFor(session.serverUrl, detail.id)
      detail.seasons = seasons
      detail.people = peopleCards(session.serverUrl, item)
      detail.similar = await this.similar(session.serverUrl, detail.id).catch(() => [])
      const next = await this.nextUpForSeries(session.serverUrl, detail.id).catch(() => null)
      const playable = seasons
        .flatMap((season) => season.episodes)
        .filter((episode) => episode.available !== false)
      detail.playItemId =
        (next && next.available !== false ? next.id : null) ??
        playable.find((episode) => !episode.watched)?.id ??
        playable[0]?.id ??
        null
      detail.rows = rowsFor(detail)
    }

    if (kind === 'season') {
      const episodes = item.SeriesId
        ? await this.episodesForSeason(session.serverUrl, item.SeriesId, detail.id)
        : (await this.children(detail.id)).map((child) => toCard(session.serverUrl, child, 'landscape'))
      detail.seasons = [
        {
          id: detail.id,
          title: item.Name ?? 'Season',
          index: item.IndexNumber ?? 0,
          watched: Boolean(item.UserData?.Played),
          episodes
        }
      ]
      const playable = episodes.filter((episode) => episode.available !== false)
      detail.playItemId = playable.find((episode) => !episode.watched)?.id ?? playable[0]?.id ?? null
    }

    if (kind === 'episode') {
      const next = await this.nextEpisode(session.serverUrl, item).catch(() => null)
      if (next) {
        detail.rows.push({
          id: 'next',
          title: 'Next episode',
          shape: 'landscape',
          items: [cardForNext(next)]
        })
      }
      if (item.SeriesId && item.SeasonId) {
        const episodes = await this.episodesForSeason(session.serverUrl, item.SeriesId, item.SeasonId)
        const more = episodes.filter((episode) => episode.id !== detail.id).slice(0, 12)
        if (more.length) detail.rows.push({ id: 'season', title: 'More from this season', shape: 'landscape', items: more })
      }
    }

    if (kind === 'collection') {
      const children = await this.children(detail.id)
      const cards = children.map((child) => toCard(session.serverUrl, child))
      if (cards.length) detail.rows.push({ id: 'collection', title: 'In this collection', shape: 'poster', items: cards })
    }

    this.options.pageStore.save(this.scope(), id, detail)
    return detail
  }

  async cachedItem(id: string): Promise<ItemDetail | null> {
    const session = this.options.session.read()
    if (!session) return null
    return this.options.pageStore.read(`${session.serverId}:${session.userId}`, id)
  }

  async search(queryText: string): Promise<SearchData> {
    const empty: SearchData = { movies: [], series: [], episodes: [], collections: [] }
    const trimmed = queryText.trim()
    if (trimmed.length < 2) return empty
    const session = this.requireSession()
    const path = `/Items${query({
      searchTerm: trimmed,
      recursive: true,
      includeItemTypes: 'Movie,Series,Episode,BoxSet',
      limit: 36,
      fields: CARD_FIELDS,
      enableUserData: true,
      enableImages: true,
      imageTypeLimit: 1
    })}`
    const result = await this.request<QueryResult>(session.serverUrl, path)
    const data: SearchData = { movies: [], series: [], episodes: [], collections: [] }
    for (const item of result.Items ?? []) {
      if (item.Type === 'Movie') data.movies.push(toCard(session.serverUrl, item))
      else if (item.Type === 'Series') data.series.push(toCard(session.serverUrl, item))
      else if (item.Type === 'Episode') data.episodes.push(toCard(session.serverUrl, item, 'landscape'))
      else if (item.Type === 'BoxSet') data.collections.push(toCard(session.serverUrl, item))
    }
    return data
  }

  // ---------------------------------------------------------------- user data

  async toggleFavourite(itemId: string, on: boolean): Promise<boolean> {
    const session = this.requireSession()
    await this.request(session.serverUrl, `/UserFavoriteItems/${encodeURIComponent(itemId)}`, {
      method: on ? 'POST' : 'DELETE',
      token: session.token
    })
    this.options.homeStore.clear()
    this.options.pageStore.clear()
    this.clearContentCache()
    this.options.onDataChanged?.()
    return on
  }

  async markWatched(itemId: string, watched: boolean): Promise<boolean> {
    const session = this.requireSession()
    await this.request(session.serverUrl, `/UserPlayedItems/${encodeURIComponent(itemId)}`, {
      method: watched ? 'POST' : 'DELETE',
      token: session.token
    })
    this.options.homeStore.clear()
    this.options.pageStore.clear()
    this.clearContentCache()
    this.options.onDataChanged?.()
    return watched
  }

  // ---------------------------------------------------------------- playback

  async playbackInfo(itemId: string, options: PlaybackOptions = {}): Promise<PlaybackData | null> {
    const session = this.requireSession()
    const item = await this.getItem(itemId)
    if (!item) return null
    const settings = this.options.settings.get()
    const native = options.engine === 'mpv'
    const maxBitrate = native ? UNLIMITED_BITRATE : options.maxBitrate ?? settings.maxBitrate
    const resumeAt = options.startAtMs ?? msFromTicks(item.UserData?.PlaybackPositionTicks)
    const itemStreams = item.MediaStreams ?? []
    const requestedAudio =
      typeof options.audioStreamIndex === 'number'
        ? options.audioStreamIndex
        : pickAudioTrack(itemStreams, settings.preferredAudioLanguages)?.Index ?? undefined
    let requestedSubtitle: number | null | undefined
    if (options.subtitleStreamIndex !== undefined) {
      requestedSubtitle = options.subtitleStreamIndex
    } else {
      const preferred = pickSubtitleTrack(itemStreams, settings.preferredSubtitleLanguages)
      requestedSubtitle = preferred === undefined ? undefined : preferred?.Index ?? null
    }
    // mpv owns the HDR-capable Vulkan window, so it is not gated by the
    // Chromium display signal or the renderer's HDR setting.
    const detectedHdr =
      hdrDisplayFrom(screen.getPrimaryDisplay()).hdr || Boolean(options.capabilities?.hdr)
    const hdrAllowed = native ? true : hdrAllowedFor(settings.hdrMode, detectedHdr)
    const profile = native
      ? buildNativeDeviceProfile(maxBitrate)
      : buildDeviceProfile(options.capabilities, maxBitrate, hdrAllowed)
    const body = {
      UserId: session.userId,
      StartTimeTicks: ticks(resumeAt),
      MaxStreamingBitrate: maxBitrate,
      AudioStreamIndex: requestedAudio,
      SubtitleStreamIndex: requestedSubtitle === null ? -1 : requestedSubtitle,
      DeviceProfile: profile,
      EnableDirectPlay: !options.forceTranscode,
      EnableDirectStream: !options.forceTranscode,
      EnableTranscoding: true,
      AllowVideoStreamCopy: true,
      AllowAudioStreamCopy: true
    }
    const response = await this.request<PlaybackInfoResponse>(
      session.serverUrl,
      `/Items/${encodeURIComponent(itemId)}/PlaybackInfo${query({ userId: session.userId })}`,
      { method: 'POST', body, token: session.token }
    )
    if (response.ErrorCode) throw new Error(String(response.ErrorCode))
    const source = response.MediaSources?.[0]
    if (!source) throw new Error('This item has no playable source.')
    // Pressing play on a show or movie the viewer stopped is a clear
    // "watching again" signal. Restore it before progress lands so Home brings
    // the series or the movie's resume point back.
    const stopId =
      item.Type === 'Series' || item.Type === 'Movie' ? item.Id : item.SeriesId
    if (stopId) {
      const scope = `${session.serverId}:${session.userId}`
      if (this.options.watching.isStopped(scope, stopId)) {
        this.options.watching.resume(scope, stopId)
        this.options.homeStore.clear()
      }
    }
    const mediaSourceId = source.Id ?? item.Id ?? itemId
    const playSessionId = response.PlaySessionId ?? `local-${Date.now()}`
    const streams = source.MediaStreams ?? item.MediaStreams ?? []
    const defaultAudio =
      source.DefaultAudioStreamIndex != null && source.DefaultAudioStreamIndex >= 0
        ? source.DefaultAudioStreamIndex
        : streams.find((stream) => stream.Type === 'Audio')?.Index ?? null
    // No configured preference means "use the server's declared default", not
    // "turn on the first subtitle track on the item".
    const defaultSubtitle =
      source.DefaultSubtitleStreamIndex != null && source.DefaultSubtitleStreamIndex >= 0
        ? source.DefaultSubtitleStreamIndex
        : streams.find((stream) => stream.Type === 'Subtitle' && stream.IsDefault)?.Index ?? null
    const preferredAudioTrack = pickAudioTrack(streams, settings.preferredAudioLanguages)
    const selectedAudio =
      typeof options.audioStreamIndex === 'number'
        ? options.audioStreamIndex
        : preferredAudioTrack?.Index ?? defaultAudio
    const preferredSubtitle = pickSubtitleTrack(streams, settings.preferredSubtitleLanguages)
    const selectedSubtitle =
      options.subtitleStreamIndex !== undefined
        ? options.subtitleStreamIndex
        : preferredSubtitle === undefined
          ? defaultSubtitle
          : preferredSubtitle?.Index ?? null
    const videoStream = streams.find((stream) => stream.Type === 'Video')
    const selectedAudioStream = streams.find(
      (stream) => stream.Type === 'Audio' && stream.Index === selectedAudio
    )

    const direct = !options.forceTranscode && source.SupportsDirectPlay && !source.TranscodingUrl
    let mode: PlaybackData['mode'] = 'direct'
    let url: string
    let playMethod: PlaybackData['playMethod']

    if (direct) {
      url = streamUrl(session.serverUrl, itemId, mediaSourceId, session.deviceId, session.token)
      playMethod = 'DirectPlay'
    } else if (source.TranscodingUrl) {
      url = resolveServerUrl(session.serverUrl, source.TranscodingUrl)
      mode = source.TranscodingSubProtocol === 'hls' || /\.m3u8/i.test(url) ? 'hls' : 'direct'
      let targetVideo: string | null = null
      let targetAudio: string | null = null
      let reasons: string | null = null
      try {
        const target = new URL(url)
        targetVideo = target.searchParams.get('VideoCodec')
        targetAudio = target.searchParams.get('AudioCodec')
        reasons = target.searchParams.get('TranscodeReasons')
      } catch {
        // Keep the conservative target-codec comparison below.
      }
      playMethod = playMethodFor({
        hasTranscodingUrl: true,
        sourceVideoCodec: videoStream?.Codec,
        targetVideoCodec: targetVideo,
        sourceAudioCodec: selectedAudioStream?.Codec,
        targetAudioCodec: targetAudio,
        transcodeReasons: reasons
      })
    } else if (source.SupportsDirectStream) {
      url = streamUrl(session.serverUrl, itemId, mediaSourceId, session.deviceId, session.token)
      playMethod = 'DirectStream'
    } else {
      throw new Error('The server did not offer a playable stream.')
    }

    const audioTracks: AudioTrack[] = streams
      .filter((stream) => stream.Type === 'Audio')
      .map((stream, position) => ({
        index: stream.Index ?? position,
        label: stream.DisplayTitle ?? stream.Language ?? `Track ${position + 1}`,
        language: stream.Language ?? null,
        codec: stream.Codec ?? null,
        channels: stream.Channels ?? null,
        selected: (stream.Index ?? position) === selectedAudio
      }))

    const subtitleTracks: SubtitleTrack[] = streams
      .filter((stream) => stream.Type === 'Subtitle')
      .map((stream, position) => {
        const index = stream.Index ?? position
        const text = isTextSubtitle(stream.Codec, stream.IsTextSubtitleStream)
        return {
          index,
          label: stream.DisplayTitle ?? stream.Language ?? `Subtitle ${position + 1}`,
          language: stream.Language ?? null,
          codec: stream.Codec ?? null,
          isText: text,
          deliveryUrl: text
            ? this.subtitleDelivery(session, itemId, mediaSourceId, index, stream.DeliveryUrl)
            : null,
          selected: index === selectedSubtitle
        }
      })

    const runtimeTicks = source.RunTimeTicks ?? item.RunTimeTicks
    const next = item.Type === 'Episode' ? await this.nextEpisode(session.serverUrl, item).catch(() => null) : null

    return {
      itemId,
      title: item.Name ?? 'Untitled',
      subtitle: item.Type === 'Episode' ? episodeTitle(item) : undefined,
      image: thumbUrl(session.serverUrl, item, 640) ?? primaryUrl(session.serverUrl, item, 640),
      duration: msFromTicks(runtimeTicks),
      resumeAt,
      mode,
      url,
      playSessionId,
      mediaSourceId,
      playMethod,
      audioTracks,
      subtitleTracks,
      audioStreamIndex: selectedAudio,
      subtitleStreamIndex: selectedSubtitle,
      next: next ? { ...next, image: next.image } : null
    }
  }

  async startPlayback(report: ProgressReport): Promise<void> {
    this.ensureQueue()
    try {
      await this.sendProgress({ kind: 'start', report, tries: 0 })
    } catch {
      this.progress.add({ kind: 'start', report })
    }
  }

  async reportProgress(report: ProgressReport): Promise<void> {
    this.ensureQueue()
    this.progress.add({ kind: 'progress', report })
  }

  async stopPlayback(
    report: StopReport,
    options: { refresh?: boolean; flush?: boolean } = {}
  ): Promise<void> {
    this.ensureQueue()
    this.progress.add({ kind: 'stop', report })
    // Native return does not wait for the network or clear catalog caches. The
    // queue persists the stop and retries in the background.
    if (options.flush !== false) await this.progress.flush()
    if (options.refresh !== false) {
      this.options.homeStore.clear()
      // A finished play changes last-watched and the furthest position. Virtual
      // episodes did not change, so keep that (much larger) cache.
      this.playedCache = null
      this.options.onDataChanged?.()
    }
  }

  async flushProgress(): Promise<void> {
    this.ensureQueue()
    await this.progress.flush()
  }

  nativeAuthHeader(): string | null {
    const session = this.options.session.read()
    return session ? authHeader(session.deviceId, session.token) : null
  }

  nativeStreamUrl(playbackUrl: string): string {
    return nativeStreamUrl(playbackUrl)
  }

  async captions(url: string): Promise<string> {
    const response = await this.fetchImpl(url, {
      headers: { Accept: 'text/vtt,text/plain,*/*' }
    })
    if (!response.ok) throw new HttpError(response.status, 'Could not load subtitles.')
    return response.text()
  }

  // ---------------------------------------------------------------- settings

  getSettings(): Settings {
    return this.options.settings.get()
  }

  setSettings(next: Partial<Settings>): Settings {
    const saved = this.options.settings.set(next)
    if (
      next.homeOrder ||
      next.hiddenHomeRows ||
      next.hideWatchedRows ||
      next.homeRowShapes
    ) {
      this.options.homeStore.clear()
    }
    return saved
  }

  // ---------------------------------------------------------------- internals

  private async getItem(id: string): Promise<BaseItem | null> {
    const session = this.requireSession()
    try {
      return await this.request<BaseItem>(
        session.serverUrl,
        `/Items/${encodeURIComponent(id)}${query({
          userId: session.userId,
          fields: `${DETAIL_FIELDS},MediaStreams`,
          enableUserData: true,
          enableImages: true,
          imageTypeLimit: 1
        })}`,
        { token: session.token }
      )
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return null
      throw error
    }
  }

  private async similar(serverUrl: string, id: string): Promise<Card[]> {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(
      serverUrl,
      `/Items/${encodeURIComponent(id)}/Similar${query({
        limit: 12,
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    return (result.Items ?? []).map((item) => toCard(serverUrl, item))
  }

  private async collectionFor(serverUrl: string, id: string): Promise<Card | null> {
    const session = this.requireSession()
    const result = await this.request<BaseItem[] | QueryResult>(
      serverUrl,
      `/Items/${encodeURIComponent(id)}/Collections${query({
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    const items = Array.isArray(result) ? result : (result.Items ?? [])
    const box = items.find((item) => item.Type === 'BoxSet')
    return box ? toCard(serverUrl, box) : null
  }

  private async seasonsFor(serverUrl: string, seriesId: string): Promise<SeasonBlock[]> {
    const session = this.requireSession()
    const [result, virtual] = await Promise.all([
      this.request<QueryResult>(
        serverUrl,
        `/Shows/${encodeURIComponent(seriesId)}/Seasons${query({
          enableUserData: true,
          enableImages: true,
          imageTypeLimit: 1,
          fields: CARD_FIELDS
        })}`,
        { token: session.token }
      ),
      this.virtualEpisodesForSeries(seriesId)
    ])
    const virtualBySeason = new Map<string, BaseItem[]>()
    for (const episode of virtual) {
      if (!episode.SeasonId) continue
      const list = virtualBySeason.get(episode.SeasonId) ?? []
      list.push(episode)
      virtualBySeason.set(episode.SeasonId, list)
    }
    const seasonItems = (result.Items ?? []).slice()
    const knownSeasonIds = new Set(seasonItems.map((season) => season.Id).filter(Boolean) as string[])
    // A season with no files may be filtered from /Seasons even though its
    // virtual episodes exist, so recover it from the episode's parent.
    for (const episode of virtual) {
      if (!episode.SeasonId || knownSeasonIds.has(episode.SeasonId)) continue
      knownSeasonIds.add(episode.SeasonId)
      const index = episode.ParentIndexNumber ?? 0
      seasonItems.push({
        Id: episode.SeasonId,
        Name: index === 0 ? 'Specials' : `Season ${index}`,
        Type: 'Season',
        IndexNumber: index
      })
    }
    const seasons = seasonItems.slice().sort((a, b) => (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0))
    return Promise.all(
      seasons.map(async (season) => {
        const index = season.IndexNumber ?? 0
        return {
          id: season.Id ?? '',
          title: index === 0 ? 'Specials' : (season.Name ?? `Season ${index}`),
          index,
          watched: Boolean(season.UserData?.Played),
          episodes: season.Id
            ? await this.episodesForSeason(serverUrl, seriesId, season.Id, virtualBySeason.get(season.Id) ?? [])
            : []
        }
      })
    )
  }

  /**
   * Metadata providers create missing and unaired episodes as virtual items.
   * Jellyfin 12.1 ignores `locationTypes` when `parentId` is a series, so read
   * the virtual episodes once for the whole library and keep them briefly.
   */
  private async allVirtualEpisodes(): Promise<BaseItem[]> {
    const session = this.requireSession()
    const scope = `${session.serverId}:${session.userId}`
    if (
      this.virtualCache &&
      this.virtualCache.scope === scope &&
      Date.now() - this.virtualCache.at < JellyfinClient.VIRTUAL_CACHE_MS
    ) {
      return this.virtualCache.items
    }
    if (this.virtualLoad) return this.virtualLoad
    this.virtualLoad = this.fetchVirtualEpisodes(session)
      .then((items) => {
        this.virtualCache = { scope, at: Date.now(), items }
        return items
      })
      .finally(() => {
        this.virtualLoad = null
      })
    return this.virtualLoad
  }

  private async fetchVirtualEpisodes(session: StoredSession): Promise<BaseItem[]> {
    const items: BaseItem[] = []
    const pageSize = 500
    let start = 0
    while (true) {
      const result = await this.request<QueryResult>(
        session.serverUrl,
        `/Items${query({
          recursive: true,
          includeItemTypes: 'Episode',
          locationTypes: 'Virtual',
          startIndex: start,
          limit: pageSize,
          enableTotalRecordCount: true,
          fields: CARD_FIELDS,
          enableUserData: true,
          enableImages: true,
          imageTypeLimit: 1
        })}`,
        { token: session.token }
      )
      const page = result.Items ?? []
      items.push(...page)
      start += page.length
      const total = result.TotalRecordCount ?? items.length
      if (!page.length || items.length >= total) break
    }
    return items
  }

  private async virtualEpisodesForSeries(seriesId: string): Promise<BaseItem[]> {
    try {
      const items = await this.allVirtualEpisodes()
      return items.filter((episode) => episode.SeriesId === seriesId)
    } catch {
      return []
    }
  }

  private async episodesForSeason(
    serverUrl: string,
    seriesId: string,
    seasonId: string,
    virtual?: BaseItem[]
  ): Promise<Card[]> {
    const session = this.requireSession()
    const [result, extra] = await Promise.all([
      this.request<QueryResult>(
        serverUrl,
        `/Shows/${encodeURIComponent(seriesId)}/Episodes${query({
          seasonId,
          fields: CARD_FIELDS,
          enableUserData: true,
          enableImages: true,
          imageTypeLimit: 1,
          sortBy: 'ParentIndexNumber,IndexNumber',
          sortOrder: 'Ascending'
        })}`,
        { token: session.token }
      ),
      virtual !== undefined
        ? Promise.resolve(virtual)
        : this.virtualEpisodesForSeries(seriesId).then((items) =>
            items.filter((episode) => episode.SeasonId === seasonId)
          )
    ])
    const items: BaseItem[] = []
    const bySlot = new Map<string, number>()
    for (const item of [...(result.Items ?? []), ...extra]) {
      if (!item.Id) continue
      // Some providers leave a virtual duplicate next to the file it mirrors.
      // Keep one entry per season/episode number, preferring the real file.
      const slot =
        item.IndexNumber != null
          ? `${item.ParentIndexNumber ?? 0}:${item.IndexNumber}`
          : `id:${item.Id}`
      const at = bySlot.get(slot)
      if (at === undefined) {
        bySlot.set(slot, items.length)
        items.push(item)
      } else if (items[at].LocationType === 'Virtual' && item.LocationType !== 'Virtual') {
        items[at] = item
      }
    }
    items.sort(
      (a, b) =>
        (a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) ||
        (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0)
    )
    return items.map((item) => toCard(serverUrl, item, 'landscape'))
  }

  private async children(id: string): Promise<BaseItem[]> {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(
      session.serverUrl,
      `/Items${query({
        parentId: id,
        recursive: true,
        includeItemTypes: 'Movie,Series,BoxSet',
        sortBy: 'SortName',
        sortOrder: 'Ascending',
        fields: CARD_FIELDS,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1
      })}`,
      { token: session.token }
    )
    return result.Items ?? []
  }

  private async nextUpForSeries(serverUrl: string, seriesId: string): Promise<Card | null> {
    const session = this.requireSession()
    const result = await this.request<QueryResult>(
      serverUrl,
      `/Shows/NextUp${query({
        seriesId,
        limit: 1,
        enableUserData: true,
        enableImages: true,
        imageTypeLimit: 1,
        enableResumable: true
      })}`,
      { token: session.token }
    )
    const item = result.Items?.[0]
    return item ? toCard(serverUrl, item, 'landscape') : null
  }

  private async nextEpisode(serverUrl: string, item: BaseItem): Promise<NextEpisode | null> {
    if (!item.SeriesId || !item.SeasonId || item.IndexNumber == null) return null
    const episodes = (await this.episodesForSeason(serverUrl, item.SeriesId, item.SeasonId, [])).filter(
      (episode) => episode.available !== false
    )
    const current = episodes.findIndex((episode) => episode.id === item.Id)
    if (current >= 0 && current + 1 < episodes.length) {
      return nextFromCard(episodes[current + 1])
    }
    const fallback = await this.nextUpForSeries(serverUrl, item.SeriesId).catch(() => null)
    if (fallback && fallback.id !== item.Id) return nextFromCard(fallback)
    return null
  }

  private subtitleDelivery(
    session: StoredSession,
    itemId: string,
    mediaSourceId: string,
    index: number,
    deliveryUrl: string | undefined
  ): string {
    if (deliveryUrl) {
      const url = resolveServerUrl(session.serverUrl, deliveryUrl)
      return /[?&]api_key=/i.test(url)
        ? url
        : `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(session.token)}`
    }
    return subtitleUrl(session.serverUrl, itemId, mediaSourceId, index, session.token)
  }

  private async sendProgress(event: ProgressEvent): Promise<void> {
    const session = this.requireSession()
    const base = {
      ItemId: event.report.itemId,
      MediaSourceId: event.report.mediaSourceId,
      PlaySessionId: event.report.playSessionId
    }
    if (event.kind === 'stop') {
      await this.request(session.serverUrl, '/Sessions/Playing/Stopped', {
        method: 'POST',
        token: session.token,
        body: {
          ...base,
          PositionTicks: ticks(event.report.positionMs),
          Failed: Boolean(event.report.failed)
        }
      })
      return
    }
    const report = event.report
    await this.request(
      session.serverUrl,
      event.kind === 'start' ? '/Sessions/Playing' : '/Sessions/Playing/Progress',
      {
        method: 'POST',
        token: session.token,
        body: {
          ...base,
          PositionTicks: ticks(report.positionMs),
          IsPaused: report.paused,
          CanSeek: true,
          PlayMethod: report.playMethod,
          AudioStreamIndex: report.audioStreamIndex ?? undefined,
          SubtitleStreamIndex: report.subtitleStreamIndex ?? undefined,
          ...(event.kind === 'start' ? { PlaybackStartTimeTicks: ticks(report.positionMs) } : {})
        }
      }
    )
  }
}

function itemTypesFor(collectionType: string | null): string[] {
  switch (collectionType) {
    case 'movies':
      return ['Movie']
    case 'tvshows':
      return ['Series']
    case 'boxsets':
      return ['BoxSet']
    case 'mixed':
      return ['Movie', 'Series', 'BoxSet']
    case 'homevideos':
      return ['Movie', 'BoxSet']
    case 'music':
    case 'musicvideos':
    case 'books':
    case 'photos':
    case 'livetv':
    case 'playlists':
      return []
    default:
      return ['Movie', 'Series', 'BoxSet']
  }
}

function libraryCard(view: LibraryView): Card {
  return {
    kind: 'library',
    id: view.id,
    title: view.name,
    subtitle:
      view.collectionType === 'movies'
        ? 'Movies'
        : view.collectionType === 'tvshows'
          ? 'TV series'
          : view.collectionType === 'boxsets'
            ? 'Collections'
            : 'Library',
    image: null,
    shape: 'wide'
  }
}

function peopleCards(serverUrl: string, item: BaseItem): Card[] {
  const people = (item.People ?? []).filter((person) => person.Type === 'Actor')
  const chosen = (people.length ? people : (item.People ?? [])).slice(0, 12)
  return chosen.map((person) =>
    toPersonCard(
      serverUrl,
      {
        Id: person.Id,
        Name: person.Name,
        Type: 'Person',
        ImageTags: person.PrimaryImageTag ? { Primary: person.PrimaryImageTag } : undefined
      },
      person.Role
    )
  )
}

/**
 * The subtitle streams of the media source that is actually playing. The item
 * carries a flat list for single-version files; newer servers can expose one
 * list per source, and a download attaches to the source it came from.
 */
function subtitleStreamsFor(item: BaseItem | null, mediaSourceId: string): MediaStream[] {
  if (!item) return []
  const sources = item.MediaSources ?? []
  const source =
    sources.find((candidate) => candidate.Id === mediaSourceId) ?? sources[0] ?? null
  return (source?.MediaStreams ?? item.MediaStreams ?? []).filter(
    (stream) => stream.Type === 'Subtitle' && stream.Index != null
  )
}

function subtitleStreamKey(stream: MediaStream): string {
  return `${stream.Index ?? ''}:${stream.Codec ?? ''}:${stream.Language ?? ''}`
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function rowsFor(detail: ItemDetail): ItemDetail['rows'] {
  const rows: ItemDetail['rows'] = []
  if (detail.people.length) rows.push({ id: 'cast', title: 'Cast', shape: 'square', items: detail.people })
  if (detail.similar.length) rows.push({ id: 'similar', title: 'More like this', shape: 'poster', items: detail.similar })
  if (detail.collection) rows.push({ id: 'boxset', title: 'Collection', shape: 'poster', items: [detail.collection] })
  return rows
}

function episodeTitle(item: BaseItem): string {
  const label = episodeLabel(item)
  const series = item.SeriesName ?? ''
  return [series, label].filter(Boolean).join(' · ')
}

function nextFromCard(card: Card): NextEpisode {
  return {
    id: card.id,
    title: card.title,
    subtitle: card.subtitle,
    image: card.image,
    minutes: card.minutes ?? null
  }
}

function cardForNext(next: NextEpisode): Card {
  return {
    kind: 'episode',
    id: next.id,
    title: next.title,
    subtitle: next.subtitle,
    image: next.image,
    shape: 'landscape',
    minutes: next.minutes
  }
}

// Discovery is kept here to avoid a second Electron import in the client.
async function discoverServers(timeoutMs = 1200): Promise<DiscoveredServer[]> {
  const dgram = await import('node:dgram')
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    const found = new Map<string, DiscoveredServer>()
    const finish = (): void => {
      try {
        socket.close()
      } catch {
        // Already closed.
      }
      resolve([...found.values()])
    }
    const timer = setTimeout(finish, timeoutMs)
    timer.unref?.()
    socket.on('error', finish)
    socket.on('message', (message) => {
      try {
        const data = JSON.parse(message.toString('utf8')) as {
          Address?: string
          Id?: string
          Name?: string
        }
        if (!data.Address) return
        const url = data.Address.startsWith('http') ? data.Address : `http://${data.Address}`
        found.set(url, {
          url,
          name: data.Name ?? 'Jellyfin',
          id: data.Id ?? url
        })
      } catch {
        // Ignore non-Jellyfin replies.
      }
    })
    socket.bind(() => {
      try {
        socket.setBroadcast(true)
        const probe = Buffer.from('who is JellyfinServer?', 'utf8')
        socket.send(probe, 0, probe.length, 7359, '255.255.255.255')
      } catch {
        finish()
      }
    })
  })
}

/**
 * Await a promise, but never longer than `ms`. The calendar row is optional;
 * Home must not wait for TMDb to answer.
 */
function withBudget<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      }
    )
  })
}
