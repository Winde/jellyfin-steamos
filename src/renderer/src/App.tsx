import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  Card,
  DeleteTarget,
  HomeData,
  IdentifyTarget,
  LibraryView,
  NativeClosedEvent,
  SessionInfo,
  Settings,
  SubtitleCapability,
  Trailer,
  UpdateInfo
} from '@shared/types'
import { useInput, type Action } from './input/useInput'
import { focusFirst, getFocused, move, setFocused } from './nav/focus'
import { NavRail, type RailSection } from './components/NavRail'
import { ConfirmDialog } from './components/ConfirmDialog'
import { IdentifyDialog } from './components/IdentifyDialog'
import { UserSwitcherDialog } from './components/UserSwitcherDialog'
import { LicencesDialog } from './components/LicencesDialog'
import { TrailerDialog } from './components/TrailerDialog'
import { UpdateDialog, type UpdatePrompt } from './components/UpdateDialog'
import { DelayedSpinner } from './components/ui'
import { cleanError, errorMessage } from './lib/errors'
import { Onboarding } from './screens/Onboarding'
import { Home } from './screens/Home'
import { Calendar } from './screens/Calendar'
import { eventCard } from './calendar/card'
import { DaySheet } from './calendar/DaySheet'
import { EventSheet } from './calendar/EventSheet'
import type { CalendarEvent } from '@shared/calendar'
import { Browse } from './screens/Browse'
import { Favourites } from './screens/Favourites'
import { Search } from './screens/Search'
import { Detail, clearDetailCache } from './screens/Detail'
import { SettingsScreen } from './screens/Settings'
import type { SettingsSection } from './screens/settings/types'
import { Player, type PlayerHandle } from './player/Player'
import { NativeHandoff, NativeNotice } from './player/NativeHandoff'

/** A held Back/B press from mpv must not land on the screen that returns. */
const NATIVE_INPUT_GRACE_MS = 350
const NATIVE_NOTICE_MS = 6000

function fallbackNotice(reason?: string | null): string {
  const text = reason?.trim().replace(/\.$/, '')
  return text ? `${text}. Using the Web player.` : 'Native player unavailable. Using the Web player.'
}

/** What the confirmation says the destructive action will remove. */
function deleteMessage(kind: DeleteTarget['kind']): string {
  if (kind === 'series') {
    return 'This removes the series and all of its episode files from the server for every user. It cannot be undone.'
  }
  if (kind === 'season') {
    return 'This removes the season and all of its episode files from the server for every user. It cannot be undone.'
  }
  return 'This removes the file from the server for every user. It cannot be undone.'
}

type Route =
  | { name: 'onboarding' }
  | { name: 'home'; feed?: HomeData }
  | { name: 'browse'; libraryId?: string }
  | { name: 'favourites' }
  | { name: 'search' }
  | { name: 'calendar'; day?: string }
  | { name: 'settings'; section: SettingsSection }
  | { name: 'item'; id: string; card?: Card; libraryId?: string }

interface Entry {
  id: number
  route: Route
}

type UpdateState = UpdatePrompt | { name: 'checking' }

const emptySession: SessionInfo = {
  signedIn: false,
  server: null,
  user: null,
  storage: 'unavailable'
}

function routeElement(id: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-route-id="${id}"]`)
}

export default function App(): React.JSX.Element {
  const [stack, setStack] = useState<Entry[]>([])
  const [session, setSession] = useState<SessionInfo>(emptySession)
  const [version, setVersion] = useState<string | null>(null)
  const [autoplayNext, setAutoplayNext] = useState(true)
  const [appSettings, setAppSettings] = useState<Settings | null>(null)
  const [subtitleCapability, setSubtitleCapability] = useState<SubtitleCapability | null>(null)
  const [libraries, setLibraries] = useState<LibraryView[]>([])
  const [refreshKey, setRefreshKey] = useState(0)
  const [refreshingContent, setRefreshingContent] = useState(false)
  const [player, setPlayer] = useState<{ itemId: string; startAtMs?: number } | null>(null)
  const [native, setNative] = useState<{ itemId: string; startAtMs?: number } | null>(null)
  const [nativeNotice, setNativeNotice] = useState<string | null>(null)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [userSwitch, setUserSwitch] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [licences, setLicences] = useState(false)
  const [identify, setIdentify] = useState<IdentifyTarget | null>(null)
  const [calendarDay, setCalendarDay] = useState<string | null>(null)
  const [calendarEvent, setCalendarEvent] = useState<CalendarEvent | null>(null)
  const [trailerShow, setTrailerShow] = useState<{ trailer: Trailer; title: string } | null>(null)
  const [calendarPage, setCalendarPage] = useState<{ delta: number; id: number } | null>(null)
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [knownUpdate, setKnownUpdate] = useState<UpdateInfo | null>(null)
  const [booted, setBooted] = useState(false)
  const playerRef = useRef<PlayerHandle>(null)
  const nextId = useRef(0)
  const stackRef = useRef<Entry[]>([])
  stackRef.current = stack
  const lastFocus = useRef<HTMLElement | null>(null)
  const nativeActive = useRef(false)
  const nativePrewarmed = useRef(false)
  const inputGraceUntil = useRef(0)
  const dialogReturn = useRef<HTMLElement | null>(null)
  const userSwitchReturn = useRef<HTMLElement | null>(null)
  const deleteReturn = useRef<HTMLElement | null>(null)
  const deletingRef = useRef(false)
  const identifyReturn = useRef<HTMLElement | null>(null)
  const calendarDayReturn = useRef<HTMLElement | null>(null)
  const calendarEventReturn = useRef<HTMLElement | null>(null)
  const trailerReturn = useRef<HTMLElement | null>(null)
  const calendarPageId = useRef(0)
  const licencesReturn = useRef<HTMLElement | null>(null)
  const updateReturn = useRef<HTMLElement | null>(null)
  const focusByRoute = useRef(new Map<number, HTMLElement>())
  const seenRoutes = useRef<number[]>([])
  const settingsSection = useRef<SettingsSection>('playback')
  const activeRouteId = useRef<number | null>(null)
  const refreshFeedback = useRef<number | undefined>(undefined)

  const rememberFocus = useCallback(() => {
    const active = stackRef.current[stackRef.current.length - 1]
    const focused = getFocused()
    if (!active || !focused?.isConnected) return
    const route = routeElement(active.id)
    if (route?.contains(focused)) focusByRoute.current.set(active.id, focused)
  }, [])

  const push = useCallback(
    (route: Route) => {
      rememberFocus()
      setStack((current) => [...current, { id: nextId.current++, route }])
    },
    [rememberFocus]
  )

  const reset = useCallback(
    (route: Route) => {
      if (!stackRef.current.length) {
        setStack([{ id: nextId.current++, route }])
        return
      }
      rememberFocus()
      setStack([{ id: nextId.current++, route }])
    },
    [rememberFocus]
  )

  const back = useCallback(() => {
    if (stackRef.current.length <= 1) return
    rememberFocus()
    setStack((current) => (current.length > 1 ? current.slice(0, -1) : current))
  }, [rememberFocus])

  const openCard = useCallback(
    (card: Card) => {
      if (card.kind === 'person') return
      if (card.kind === 'library') {
        push({ name: 'browse', libraryId: card.id })
        return
      }
      const top = stackRef.current[stackRef.current.length - 1]
      const libraryId =
        top?.route.name === 'browse'
          ? top.route.libraryId
          : top?.route.name === 'item'
            ? top.route.libraryId
            : undefined
      push({ name: 'item', id: card.id, card, libraryId })
    },
    [push]
  )

  const openSeries = useCallback(
    (id: string) => {
      const current = stackRef.current
      const top = current[current.length - 1]
      const previous = current[current.length - 2]
      rememberFocus()
      if (previous?.route.name === 'item' && previous.route.id === id) {
        setStack(current.slice(0, -1))
        return
      }
      const libraryId = top?.route.name === 'item' ? top.route.libraryId : undefined
      const without = current.filter((entry) => !(entry.route.name === 'item' && entry.route.id === id))
      setStack([...without, { id: nextId.current++, route: { name: 'item', id, libraryId } }])
    },
    [rememberFocus]
  )

  const play = useCallback(
    (itemId: string, startAtMs?: number) => {
      lastFocus.current = getFocused()
      if (appSettings?.playerEngine !== 'mpv') {
        setPlayer({ itemId, startAtMs })
        return
      }
      setNativeNotice(null)
      nativeActive.current = true
      setNative({ itemId, startAtMs })
      void window.jellyfin.native
        .start(itemId, { startAtMs })
        .then((result) => {
          if (result.ok) return
          nativeActive.current = false
          setNative(null)
          setNativeNotice(fallbackNotice(result.reason))
          setPlayer({ itemId, startAtMs })
        })
        .catch((reason: unknown) => {
          nativeActive.current = false
          setNative(null)
          setNativeNotice(fallbackNotice(cleanError(reason)))
          setPlayer({ itemId, startAtMs })
        })
    },
    [appSettings?.playerEngine]
  )

  const nativeClosed = useCallback((event: NativeClosedEvent) => {
    if (!nativeActive.current) return
    nativeActive.current = false
    setNative(null)
    inputGraceUntil.current = performance.now() + NATIVE_INPUT_GRACE_MS
    const previous = lastFocus.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
    if (event.failed) {
      setNativeNotice(event.message?.trim() || 'Native playback ended unexpectedly.')
    }
    // mpv has the foreground until this commit; tell main to show the window
    // only now, after the screen and focus are back.
    window.setTimeout(() => window.jellyfin.native.uiReady(), 0)
  }, [])

  useEffect(() => window.jellyfin.native.onClosed(nativeClosed), [nativeClosed])

  useEffect(() => {
    if (nativePrewarmed.current || appSettings?.playerEngine !== 'mpv') return
    nativePrewarmed.current = true
    void window.jellyfin.native.prewarm()
  }, [appSettings?.playerEngine])

  useEffect(() => {
    if (!nativeNotice) return
    const timer = window.setTimeout(() => setNativeNotice(null), NATIVE_NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [nativeNotice])

  // Ask once per account, in the background. Main caches the answer too, so a
  // late screen or a re-render never turns this into a per-search round-trip.
  const capabilityScope =
    session.signedIn && session.user
      ? `${session.server?.id ?? ''}:${session.user.id}:${
          session.user.canManageSubtitles ? 1 : 0
        }:${session.user.isAdministrator ? 1 : 0}`
      : null
  useEffect(() => {
    if (!capabilityScope) {
      setSubtitleCapability(null)
      return
    }
    setSubtitleCapability(null)
    let cancelled = false
    void window.jellyfin.subtitles
      .capability()
      .then((value) => {
        if (!cancelled) setSubtitleCapability(value)
      })
      .catch(() => {
        if (!cancelled) setSubtitleCapability(null)
      })
    return () => {
      cancelled = true
    }
  }, [capabilityScope])

  const closePlayer = useCallback(() => {
    setPlayer(null)
    setRefreshKey((key) => key + 1)
    const previous = lastFocus.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  const playNext = useCallback((itemId: string) => {
    setPlayer({ itemId })
  }, [])

  const goHome = useCallback(() => {
    if (stackRef.current[stackRef.current.length - 1]?.route.name === 'home') return
    reset({ name: 'home' })
  }, [reset])

  const openSearch = useCallback(() => {
    if (stackRef.current[stackRef.current.length - 1]?.route.name === 'search') return
    push({ name: 'search' })
  }, [push])

  const replaceTop = useCallback((route: Route) => {
    setStack((current) =>
      current.length
        ? [...current.slice(0, -1), { id: current[current.length - 1].id, route }]
        : current
    )
  }, [])

  const openBrowse = useCallback(() => {
    const top = stackRef.current[stackRef.current.length - 1]
    if (top?.route.name === 'browse') {
      if (!top.route.libraryId) return
      replaceTop({ name: 'browse' })
      return
    }
    push({ name: 'browse' })
  }, [push, replaceTop])

  const openFavourites = useCallback(() => {
    if (stackRef.current[stackRef.current.length - 1]?.route.name === 'favourites') return
    push({ name: 'favourites' })
  }, [push])

  const openCalendar = useCallback(
    (day?: string) => {
      setCalendarPage(null)
      const top = stackRef.current[stackRef.current.length - 1]
      if (top?.route.name === 'calendar') {
        if (day && top.route.day !== day) replaceTop({ name: 'calendar', day })
        return
      }
      push({ name: 'calendar', day })
    },
    [push, replaceTop]
  )

  const openCalendarDay = useCallback((day: string) => {
    calendarDayReturn.current = getFocused()
    setCalendarDay(day)
  }, [])

  const closeCalendarDay = useCallback(() => {
    setCalendarDay(null)
    const previous = calendarDayReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  const openCalendarEvent = useCallback((event: CalendarEvent) => {
    calendarEventReturn.current = getFocused()
    setCalendarEvent(event)
  }, [])

  const closeCalendarEvent = useCallback(() => {
    setCalendarEvent(null)
    const previous = calendarEventReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  const openTrailer = useCallback((trailer: Trailer, title: string) => {
    trailerReturn.current = getFocused()
    setTrailerShow({ trailer, title })
  }, [])

  const closeTrailer = useCallback(() => {
    setTrailerShow(null)
    const previous = trailerReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  const openDayInCalendar = useCallback(
    (day: string) => {
      setCalendarDay(null)
      openCalendar(day)
    },
    [openCalendar]
  )

  const openEventCalendar = useCallback(
    (event: CalendarEvent) => {
      // Restore the release card first: when the calendar is already showing
      // that day, there is no route change to move focus for us.
      closeCalendarEvent()
      setCalendarDay(null)
      openCalendar(event.day)
    },
    [closeCalendarEvent, openCalendar]
  )

  const hideCalendarShow = useCallback(
    async (event: CalendarEvent) => {
      const id = event.showId ?? event.seriesId ?? event.id
      try {
        await window.jellyfin.calendar.hide({ id, title: event.title })
        setRefreshKey((key) => key + 1)
      } catch {
        // The calendar is a view; a failed hide leaves the list unchanged.
      }
      closeCalendarEvent()
    },
    [closeCalendarEvent]
  )

  const toggleCalendarInterest = useCallback(async (event: CalendarEvent, on: boolean) => {
    try {
      await window.jellyfin.calendar.setInterest(
        {
          id: event.showId ?? event.id,
          title: event.title,
          ...(event.ids ? { ids: event.ids } : {})
        },
        on
      )
      setCalendarEvent((current) =>
        current && current.id === event.id ? { ...current, interested: on } : current
      )
      setRefreshKey((key) => key + 1)
    } catch {
      // A local preference; the sheet keeps its optimistic state.
    }
  }, [])

  const openSettings = useCallback(
    (section?: SettingsSection) => {
      const target = section ?? settingsSection.current
      const top = stackRef.current[stackRef.current.length - 1]
      if (top?.route.name === 'settings') {
        if (top.route.section !== target) {
          replaceTop({ name: 'settings', section: target })
        }
        return
      }
      push({ name: 'settings', section: target })
    },
    [push, replaceTop]
  )

  const rememberSettingsSection = useCallback((section: SettingsSection) => {
    settingsSection.current = section
  }, [])

  const openLibrary = useCallback(
    (libraryId: string) => {
      const top = stackRef.current[stackRef.current.length - 1]
      if (top?.route.name === 'browse') {
        if (top.route.libraryId === libraryId) return
        replaceTop({ name: 'browse', libraryId })
        return
      }
      push({ name: 'browse', libraryId })
    },
    [push, replaceTop]
  )

  const loadPreferences = useCallback(async () => {
    const [settingsResult, browseResult] = await Promise.allSettled([
      window.jellyfin.settings.get(),
      window.jellyfin.catalog.browse()
    ])
    if (settingsResult.status === 'fulfilled') {
      setAppSettings(settingsResult.value)
      setAutoplayNext(settingsResult.value.autoplayNext)
    }
    if (browseResult.status === 'fulfilled') {
      setLibraries(browseResult.value.libraries)
    }
  }, [])

  const refreshSession = useCallback(async () => {
    try {
      const status = await window.jellyfin.auth.status()
      setSession(status)
      if (!status.signedIn) {
        setAppSettings(null)
        setLibraries([])
        setStack([{ id: nextId.current++, route: { name: 'onboarding' } }])
      }
    } catch {
      // Keep the optimistic session; the next screen read decides.
    }
  }, [])

  const refreshContent = useCallback(() => {
    setRefreshKey((key) => key + 1)
    setRefreshingContent(true)
    window.clearTimeout(refreshFeedback.current)
    refreshFeedback.current = window.setTimeout(() => setRefreshingContent(false), 900)
    void loadPreferences()
  }, [loadPreferences])

  useEffect(() => {
    return window.jellyfin.content.onChanged(() => {
      setRefreshKey((key) => key + 1)
      void loadPreferences()
    })
  }, [loadPreferences])

  useEffect(() => {
    return () => window.clearTimeout(refreshFeedback.current)
  }, [])

  useEffect(() => {
    if (appSettings?.calendar.enabled !== false) return
    const top = stackRef.current[stackRef.current.length - 1]
    if (top?.route.name === 'calendar') reset({ name: 'home' })
  }, [appSettings?.calendar.enabled, reset])

  useEffect(() => {
    let cancelled = false
    const boot = async (): Promise<void> => {
      try {
        const [stored, feed, initialItem, appVersion] = await Promise.all([
          window.jellyfin.auth.session(),
          window.jellyfin.catalog.cachedHome().catch(() => null),
          window.jellyfin.app.initialItem().catch(() => null),
          window.jellyfin.app.version().catch(() => null)
        ])
        if (cancelled) return
        setSession(stored)
        setVersion(appVersion)
        if (stored.signedIn) void loadPreferences()
        if (stored.signedIn) {
          const home: Entry = { id: nextId.current++, route: { name: 'home', feed: feed ?? undefined } }
          setStack(initialItem ? [home, { id: nextId.current++, route: { name: 'item', id: initialItem } }] : [home])
        } else {
          setStack([{ id: nextId.current++, route: { name: 'onboarding' } }])
        }
        setBooted(true)
        if (stored.signedIn) void refreshSession()
      } catch {
        if (!cancelled) {
          setStack([{ id: nextId.current++, route: { name: 'onboarding' } }])
          setBooted(true)
        }
      }
    }
    void boot()
    return () => {
      cancelled = true
    }
  }, [loadPreferences, refreshSession])

  useLayoutEffect(() => {
    const activeId = stack[stack.length - 1]?.id ?? null
    const previousId = activeRouteId.current
    const known = seenRoutes.current
    if (activeId !== previousId) {
      const focused = getFocused()
      const previousRoute = previousId === null ? null : routeElement(previousId)
      if (previousId !== null && previousRoute && focused?.isConnected && previousRoute.contains(focused)) {
        focusByRoute.current.set(previousId, focused)
      }
      if (activeId !== null) {
        const activeRoute = routeElement(activeId)
        const saved = focusByRoute.current.get(activeId)
        if (activeRoute && saved?.isConnected && activeRoute.contains(saved)) setFocused(saved)
        else if (activeRoute && known.includes(activeId)) focusFirst(undefined, activeRoute)
      }
      activeRouteId.current = activeId
    }
    seenRoutes.current = stack.map((entry) => entry.id)
    const present = new Set(seenRoutes.current)
    for (const id of focusByRoute.current.keys()) if (!present.has(id)) focusByRoute.current.delete(id)
  }, [stack])

  const signOut = useCallback(async () => {
    setConfirmSignOut(false)
    await window.jellyfin.auth.signOut().catch(() => {})
    clearDetailCache()
    setSession(emptySession)
    reset({ name: 'onboarding' })
  }, [reset])

  const requestSignOut = useCallback(() => {
    dialogReturn.current = getFocused()
    setConfirmSignOut(true)
  }, [])

  const cancelSignOut = useCallback(() => {
    setConfirmSignOut(false)
    const previous = dialogReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  const openUserSwitch = useCallback(() => {
    userSwitchReturn.current = getFocused()
    setUserSwitch(true)
  }, [])

  const closeUserSwitch = useCallback(() => {
    setUserSwitch(false)
    const previous = userSwitchReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  /** Back returns from either sign-in form to the account list first. */
  const userSwitchBack = useCallback(() => {
    const dialog = document.querySelector<HTMLElement>('.dialog--users')
    if (dialog && dialog.dataset['step'] !== 'list') {
      document.querySelector<HTMLButtonElement>('.user-switch__back')?.click()
      return
    }
    closeUserSwitch()
  }, [closeUserSwitch])

  /**
   * The shell belongs to the new account now: drop the old account's pages,
   * reload the device preferences and start again at Home. The main process has
   * already cleared its caches and restarted library events.
   */
  const userSwitched = useCallback(
    (next: SessionInfo) => {
      setUserSwitch(false)
      clearDetailCache()
      setSession(next)
      void loadPreferences()
      reset({ name: 'home' })
    },
    [loadPreferences, reset]
  )

  const openIdentify = useCallback((target: IdentifyTarget) => {
    identifyReturn.current = getFocused()
    setIdentify(target)
  }, [])

  const closeIdentify = useCallback(() => {
    setIdentify(null)
    const previous = identifyReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  const matchChanged = useCallback(() => {
    clearDetailCache()
    setRefreshKey((key) => key + 1)
  }, [])

  const openDelete = useCallback((target: DeleteTarget) => {
    deleteReturn.current = getFocused()
    setDeleteError(null)
    setDeleteTarget(target)
  }, [])

  const closeDelete = useCallback(() => {
    setDeleteTarget(null)
    setDeleteError(null)
    const previous = deleteReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  /**
   * Deleting removes the files for every user, so the dialog stays open on a
   * refusal and the request runs once even if the press repeats. Success leaves
   * the page that showed the item, because the item no longer exists.
   */
  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    setDeleteError(null)
    try {
      const result = await window.jellyfin.library.deleteItem(deleteTarget.id)
      if (result.deleted) {
        clearDetailCache()
        setDeleteTarget(null)
        back()
        setRefreshKey((key) => key + 1)
      } else {
        setDeleteError(result.message)
      }
    } catch (reason) {
      setDeleteError(errorMessage(reason, 'Could not delete this item.'))
    } finally {
      deletingRef.current = false
      setDeleting(false)
    }
  }, [back, deleteTarget])

  const openLicences = useCallback(() => {
    licencesReturn.current = getFocused()
    setLicences(true)
  }, [])

  const closeLicences = useCallback(() => {
    setLicences(false)
    const previous = licencesReturn.current
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  const checkForUpdates = useCallback(async () => {
    // The rail already names a release; show it again rather than spend
    // another round trip on the same answer.
    if (knownUpdate) {
      setUpdate({
        name: 'available',
        current: knownUpdate.current,
        latest: knownUpdate.latest,
        canInstall: knownUpdate.canInstall
      })
      return
    }
    setUpdate({ name: 'checking' })
    try {
      const info = await window.jellyfin.updates.check()
      if (!info.available) {
        setKnownUpdate(null)
        setUpdate({ name: 'current', version: info.current })
        return
      }
      setKnownUpdate(info)
      setUpdate({
        name: 'available',
        current: info.current,
        latest: info.latest,
        canInstall: info.canInstall
      })
    } catch (error) {
      setUpdate({ name: 'failed', stage: 'check', reason: cleanError(error) })
    }
  }, [knownUpdate])

  const requestUpdateCheck = useCallback(() => {
    if (
      update?.name === 'checking' ||
      update?.name === 'installing' ||
      update?.name === 'closing'
    ) {
      return
    }
    updateReturn.current = getFocused()
    void checkForUpdates()
  }, [checkForUpdates, update?.name])

  const installUpdate = useCallback(async () => {
    if (!knownUpdate) return
    setUpdate({ name: 'installing', latest: knownUpdate.latest })
    try {
      // The main process downloads, verifies and swaps the AppImage in, then
      // schedules a relaunch. This window goes away on its own from here; the
      // closing state tells the viewer to open the app again from Steam.
      await window.jellyfin.updates.install()
      setUpdate({ name: 'closing', latest: knownUpdate.latest })
    } catch (error) {
      setUpdate({ name: 'failed', stage: 'install', reason: cleanError(error) })
    }
  }, [knownUpdate])

  const retryUpdate = useCallback(() => {
    if (update?.name === 'failed' && update.stage === 'install') void installUpdate()
    else void checkForUpdates()
  }, [update, installUpdate, checkForUpdates])

  const closeUpdate = useCallback(() => {
    setUpdate(null)
    const previous = updateReturn.current
    // The rail may have been dismissed while the check ran; its buttons are
    // inert then, so hand focus back to the screen instead.
    if (previous?.isConnected) setFocused(previous)
    else focusFirst()
  }, [])

  useInput((action: Action) => {
    if (native) return
    if (performance.now() < inputGraceUntil.current) return
    if (licences) {
      if (action === 'up' || action === 'down') {
        const pane = document.querySelector<HTMLElement>('.dialog__licences')
        if (pane) pane.scrollBy({ top: (action === 'up' ? -1 : 1) * pane.clientHeight * 0.72 })
        return
      }
      if (action === 'accept' || action === 'back' || action === 'escape') closeLicences()
      return
    }
    if (trailerShow) {
      if (action === 'accept') {
        ;(document.activeElement as HTMLElement | null)?.click()
        return
      }
      if (action === 'back' || action === 'escape') closeTrailer()
      return
    }
    if (calendarEvent) {
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        // The event sheet can sit on top of the day sheet; its own dialog is
        // the last one, so scope movement there rather than to the first.
        move(
          action,
          document.querySelector<HTMLElement>('.dialog--event') ??
            document.querySelector<HTMLElement>('.dialog') ??
            undefined
        )
        return
      }
      if (action === 'accept') {
        ;(document.activeElement as HTMLElement | null)?.click()
        return
      }
      if (action === 'back' || action === 'escape') closeCalendarEvent()
      return
    }
    if (calendarDay) {
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        move(action, document.querySelector<HTMLElement>('.dialog--day') ?? undefined)
        return
      }
      if (action === 'accept') {
        ;(document.activeElement as HTMLElement | null)?.click()
        return
      }
      if (action === 'back' || action === 'escape') closeCalendarDay()
      return
    }
    if (action === 'escape') {
      if (player) {
        closePlayer()
        return
      }
      if (update && update.name !== 'checking') {
        if (update.name === 'installing' || update.name === 'closing') return
        closeUpdate()
        return
      }
      if (userSwitch) {
        userSwitchBack()
        return
      }
      if (confirmSignOut) {
        cancelSignOut()
        return
      }
      if (deleteTarget) {
        if (!deleting) closeDelete()
        return
      }
      if (identify) {
        closeIdentify()
        return
      }
      const active = document.activeElement as HTMLElement | null
      if (active instanceof HTMLInputElement) {
        active.blur()
        const next = document.querySelector<HTMLElement>('[data-focus]:not(input)')
        if (next) setFocused(next)
        return
      }
      if (stackRef.current.length > 1) {
        back()
        return
      }
      const top = stackRef.current[stackRef.current.length - 1]
      if (top?.route.name === 'onboarding') {
        window.dispatchEvent(new Event('jellyfin:onboarding-back'))
        return
      }
      void window.jellyfin.app.quit()
      return
    }
    if (player) {
      playerRef.current?.handle(action)
      return
    }
    // The update dialog is modal as well. Installing and closing have no
    // cancel: the file is on its way in and the app is about to quit, so a
    // press must not land behind the backdrop.
    if (update && update.name !== 'checking') {
      if (update.name === 'installing' || update.name === 'closing') return
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        move(action, document.querySelector<HTMLElement>('.dialog') ?? undefined)
        return
      }
      if (action === 'accept') {
        ;(document.activeElement as HTMLElement | null)?.click()
        return
      }
      if (action === 'back') closeUpdate()
      return
    }
    // Switching accounts is modal: the account list and its password step stay
    // on top, and Back returns to the list before it closes the dialog.
    if (userSwitch) {
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        move(action, document.querySelector<HTMLElement>('.dialog--users') ?? undefined)
        return
      }
      if (action === 'accept') {
        const active = document.activeElement as HTMLElement | null
        if (active instanceof HTMLInputElement) active.form?.requestSubmit()
        else active?.click()
        return
      }
      if (action === 'back') userSwitchBack()
      return
    }
    if (confirmSignOut) {
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        move(action, document.querySelector<HTMLElement>('.dialog') ?? undefined)
        return
      }
      if (action === 'accept') {
        ;(document.activeElement as HTMLElement | null)?.click()
        return
      }
      if (action === 'back') cancelSignOut()
      return
    }
    // Deleting is modal once opened: the request cannot be cancelled, so keys
    // do nothing while it runs, and Back is the cancel action afterwards.
    if (deleteTarget) {
      if (deleting) return
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        move(action, document.querySelector<HTMLElement>('.dialog') ?? undefined)
        return
      }
      if (action === 'accept') {
        ;(document.activeElement as HTMLElement | null)?.click()
        return
      }
      if (action === 'back') closeDelete()
      return
    }
    // Identify is modal too: arrows stay inside the dialog and A activates the
    // focused control, whether that is a key or a match.
    if (identify) {
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        move(action, document.querySelector<HTMLElement>('.dialog') ?? undefined)
        return
      }
      if (action === 'accept') {
        ;(document.activeElement as HTMLElement | null)?.click()
        return
      }
      if (action === 'back') closeIdentify()
      return
    }
    switch (action) {
      case 'up':
      case 'down':
      case 'left':
      case 'right':
        move(action)
        return
      case 'accept': {
        const active = document.activeElement as HTMLElement | null
        if (active instanceof HTMLInputElement) {
          active.form?.requestSubmit()
          return
        }
        active?.click()
        return
      }
      case 'back': {
        const active = document.activeElement as HTMLElement | null
        if (active instanceof HTMLInputElement) {
          active.blur()
          const next = document.querySelector<HTMLElement>('[data-focus]:not(input)')
          if (next) setFocused(next)
          return
        }
        if (stack.length <= 1) {
          const top = stackRef.current[stackRef.current.length - 1]
          if (top?.route.name === 'onboarding') {
            window.dispatchEvent(new Event('jellyfin:onboarding-back'))
            return
          }
          void window.jellyfin.app.quit()
          return
        }
        back()
        return
      }
      case 'menu': {
        const rail = document.querySelector<HTMLElement>('.rail')
        if (!rail) return
        const active =
          rail.querySelector<HTMLElement>('.rail__item.is-active, .rail__item[aria-current="page"]') ??
          rail.querySelector<HTMLElement>('[data-focus]')
        if (active) setFocused(active)
        return
      }
      case 'search':
        openSearch()
        return
      case 'prevSection':
      case 'nextSection': {
        const top = stackRef.current[stackRef.current.length - 1]
        if (top?.route.name === 'calendar') {
          calendarPageId.current += 1
          setCalendarPage({
            delta: action === 'prevSection' ? -1 : 1,
            id: calendarPageId.current
          })
        }
        return
      }
      default:
        return
    }
  })

  const current = stack[stack.length - 1]
  if (!booted || !current) {
    return (
      <div className="screen screen--center">
        <DelayedSpinner label="Loading Jellyfin" />
      </div>
    )
  }

  const showRail = current.route.name !== 'onboarding'
  const activeSection: RailSection | null =
    current.route.name === 'home'
      ? 'home'
      : current.route.name === 'browse'
        ? current.route.libraryId
          ? null
          : 'browse'
        : current.route.name === 'favourites'
          ? 'favourites'
          : current.route.name === 'calendar'
            ? 'calendar'
            : current.route.name === 'search'
            ? 'search'
            : current.route.name === 'settings'
              ? 'settings'
              : current.route.name === 'item'
                ? current.route.libraryId
                  ? null
                  : 'home'
                : null

  const activeLibraryId =
    current.route.name === 'browse'
      ? (current.route.libraryId ?? null)
      : current.route.name === 'item'
        ? (current.route.libraryId ?? null)
        : null
  const railLibraries =
    appSettings?.railLibraries == null
      ? libraries
      : libraries.filter((library) => appSettings.railLibraries?.includes(library.id))

  const renderRoute = (route: Route): React.JSX.Element | null => {
    switch (route.name) {
      case 'onboarding':
        return (
          <Onboarding
            onSignedIn={() => {
              void window.jellyfin.auth.status().then((status) => {
                clearDetailCache()
                setSession(status)
                void loadPreferences()
                reset({ name: 'home' })
              })
            }}
          />
        )
      case 'home':
        return (
          <Home
            onOpen={openCard}
            onOpenDay={openCalendarDay}
            refreshKey={refreshKey}
            initial={route.feed}
          />
        )
      case 'browse':
        return (
          <Browse
            onOpen={openCard}
            initialLibraryId={route.libraryId}
            onLibraryChange={openLibrary}
            refreshKey={refreshKey}
          />
        )
      case 'favourites':
        return <Favourites onOpen={openCard} refreshKey={refreshKey} />
      case 'search':
        return <Search onOpen={openCard} />
      case 'calendar':
        return (
          <Calendar
            onOpen={openCard}
            onShowEvent={openCalendarEvent}
            initialDay={route.day}
            refreshKey={refreshKey}
            pageRequest={calendarPage}
          />
        )
      case 'settings':
        return (
          <SettingsScreen
            session={session}
            version={version}
            initialSection={route.section}
            knownUpdate={knownUpdate}
            refreshingContent={refreshingContent}
            onRefreshContent={refreshContent}
            onSectionChange={rememberSettingsSection}
            onLicences={openLicences}
            onSignOut={requestSignOut}
            onSwitchUser={openUserSwitch}
            onAccountChanged={setSession}
            onDataChanged={() => setRefreshKey((key) => key + 1)}
            onSettingsChanged={(next) => {
              setAppSettings(next)
              setAutoplayNext(next.autoplayNext)
              setRefreshKey((key) => key + 1)
              void loadPreferences()
            }}
          />
        )
      case 'item':
        return (
          <Detail
            itemId={route.id}
            card={route.card}
            onOpen={openCard}
            onOpenSeries={(id) => openSeries(id)}
            onPlay={play}
            onFixMatch={openIdentify}
            onDelete={openDelete}
            onTrailer={openTrailer}
            refreshKey={refreshKey}
            onDataChanged={() => setRefreshKey((key) => key + 1)}
          />
        )
      default:
        return null
    }
  }

  return (
    <div className={`app${showRail ? ' app--rail' : ''}`}>
      <div className="app__body">
        {showRail ? (
          <NavRail
            active={activeSection}
            activeLibraryId={activeLibraryId}
            libraries={railLibraries}
            onHome={goHome}
            onBrowse={openBrowse}
            onFavourites={openFavourites}
            onCalendar={() => openCalendar()}
            calendarEnabled={appSettings?.calendar.enabled !== false}
            onSearch={openSearch}
            onSettings={() => openSettings()}
            onAccount={openUserSwitch}
            onLibrary={openLibrary}
            onSignOut={requestSignOut}
            userName={session.user?.name ?? null}
            serverName={session.server?.name ?? null}
            version={version}
            checkingUpdate={update?.name === 'checking'}
            onCheckForUpdates={requestUpdateCheck}
            updateAvailable={Boolean(knownUpdate?.available)}
          />
        ) : null}
        {stack.map((entry, index) => (
          <div
            key={entry.id}
            className="route"
            data-route-id={entry.id}
            style={{ display: index === stack.length - 1 ? 'block' : 'none' }}
          >
            {renderRoute(entry.route)}
          </div>
        ))}
      </div>

      {confirmSignOut ? (
        <ConfirmDialog
          title="Sign out?"
          message="You will need to sign in again to use this server."
          onCancel={cancelSignOut}
          actions={[
            { label: 'Cancel', onSelect: cancelSignOut, variant: 'primary' },
            { label: 'Sign out', onSelect: () => void signOut(), variant: 'danger' }
          ]}
        />
      ) : null}

      {userSwitch ? (
        <UserSwitcherDialog
          session={session}
          onClose={closeUserSwitch}
          onSwitched={userSwitched}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete “${deleteTarget.title}”?`}
          message={deleteMessage(deleteTarget.kind)}
          error={deleteError}
          onCancel={() => {
            if (!deleting) closeDelete()
          }}
          actions={[
            {
              label: 'Cancel',
              onSelect: () => {
                if (!deleting) closeDelete()
              },
              variant: 'primary'
            },
            {
              label: deleting ? 'Deleting…' : 'Delete',
              onSelect: () => {
                if (!deleting) void confirmDelete()
              },
              variant: 'danger'
            }
          ]}
        />
      ) : null}

      {licences ? <LicencesDialog onClose={closeLicences} /> : null}

      {calendarDay ? (
        <DaySheet
          day={calendarDay}
          onClose={closeCalendarDay}
          onOpen={openCalendarEvent}
          onOpenCalendar={openDayInCalendar}
          refreshKey={refreshKey}
        />
      ) : null}

      {calendarEvent ? (
        <EventSheet
          event={calendarEvent}
          onClose={closeCalendarEvent}
          onOpen={(event) => {
            const card = eventCard(event)
            setCalendarEvent(null)
            if (card) {
              // The detail page replaces the day sheet; focus follows the route.
              setCalendarDay(null)
              openCard(card)
            } else {
              closeCalendarEvent()
            }
          }}
          onOpenCalendar={openEventCalendar}
          onHide={(event) => void hideCalendarShow(event)}
          onInterest={(event, on) => void toggleCalendarInterest(event, on)}
          onTrailer={openTrailer}
        />
      ) : null}

      {trailerShow ? (
        <TrailerDialog
          title={trailerShow.title}
          trailer={trailerShow.trailer}
          onClose={closeTrailer}
        />
      ) : null}

      {identify ? (
        <IdentifyDialog target={identify} onClose={closeIdentify} onMatched={matchChanged} />
      ) : null}

      {update && update.name !== 'checking' ? (
        <UpdateDialog
          key={update.name}
          prompt={update}
          onClose={closeUpdate}
          onInstall={() => void installUpdate()}
          onRetry={retryUpdate}
        />
      ) : null}

      {player ? (
        <Player
          key={player.itemId}
          ref={playerRef}
          itemId={player.itemId}
          startAtMs={player.startAtMs}
          autoplayNext={autoplayNext}
          canDownloadSubtitles={
            subtitleCapability?.canManage ??
            session.user?.canManageSubtitles ??
            session.user?.isAdministrator ??
            false
          }
          subtitleProviders={subtitleCapability?.providers ?? null}
          preferredSubtitleLanguage={
            appSettings?.preferredSubtitleLanguages.find((language) => language.show)?.language ??
            appSettings?.preferredSubtitleLanguages[0]?.language ??
            null
          }
          onClose={closePlayer}
          onPlayNext={playNext}
        />
      ) : null}

      {nativeNotice ? <NativeNotice message={nativeNotice} /> : null}
      {native ? <NativeHandoff /> : null}
    </div>
  )
}
