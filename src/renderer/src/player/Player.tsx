import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import {
  ClosedCaptionsTagSolid,
  DashboardSpeed,
  HdDisplay,
  Headset,
  NavArrowLeft,
  Pause,
  Play
} from 'iconoir-react'
import type { NextEpisode, RemoteSubtitle } from '@shared/types'
import {
  BITRATE_OPTIONS,
  COMMON_LANGUAGES,
  languageLabel,
  normalizeLanguageCode,
  UNLIMITED_BITRATE
} from '@shared/settings'
import type { Action } from '../input/useInput'
import { ErrorNote, Spinner } from '../components/ui'
import { errorMessage } from '../lib/errors'
import { formatTime } from '../lib/format'
import { useMediaSession, type SessionOptions } from './useMediaSession'
import {
  HOLD_TICK,
  SEEK_JUMP,
  pressSeek,
  tickSeek,
  type SeekBurst
} from './seek'

export interface PlayerHandle {
  handle(action: Action): boolean
}

type BarId = 'exit' | 'play' | 'subtitles' | 'audio' | 'quality' | 'speed'
type Panel = 'subtitles' | 'audio' | 'quality' | 'speed'

interface SubtitleSearchState {
  language: string
  area: 'language' | 'results'
  phase: 'searching' | 'results' | 'error' | 'downloading'
  results: RemoteSubtitle[]
  langFocus: number
  resultFocus: number
  error: string | null
}

interface PlayerProps {
  itemId: string
  startAtMs?: number
  autoplayNext: boolean
  /** The account policy allows attaching subtitles from server providers. */
  canDownloadSubtitles?: boolean
  /** Known subtitle download providers; null when the app has not checked. */
  subtitleProviders?: string[] | null
  /** The first enabled language preference, or the first configured one. */
  preferredSubtitleLanguage?: string | null
  onClose: () => void
  onPlayNext: (itemId: string) => void
  ref?: React.Ref<PlayerHandle>
}

const CONTROLS_TIMEOUT = 4000
const UPNEXT_WINDOW = 15
const HINT_TIMEOUT = 800
const QUALITIES = [
  { bitrate: null, label: 'Auto' },
  ...BITRATE_OPTIONS.map((option) => ({ bitrate: option.value, label: option.label }))
]
const SPEEDS = [0.75, 1, 1.25, 1.5, 2]

export function Player({
  itemId,
  startAtMs,
  autoplayNext,
  canDownloadSubtitles = false,
  subtitleProviders = null,
  preferredSubtitleLanguage = null,
  onClose,
  onPlayNext,
  ref
}: PlayerProps): React.JSX.Element {
  const [options, setOptions] = useState<SessionOptions>({
    audioStreamIndex: null,
    subtitleStreamIndex: undefined,
    maxBitrate: null,
    forceTranscode: false
  })
  const [showControls, setShowControls] = useState(true)
  const [focusBar, setFocusBar] = useState(false)
  const [barFocus, setBarFocus] = useState<BarId>('play')
  const [scrubFocus, setScrubFocus] = useState(false)
  const [scrubAt, setScrubAt] = useState(0)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [optionFocus, setOptionFocus] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [subtitleSearch, setSubtitleSearch] = useState<SubtitleSearchState | null>(null)
  const [subtitleNotice, setSubtitleNotice] = useState<string | null>(null)
  const subtitleRequest = useRef(0)
  const noticeTimer = useRef<number | undefined>(undefined)
  const hideTimer = useRef<number | undefined>(undefined)
  const panelRef = useRef<Panel | null>(null)
  panelRef.current = panel
  const dismissedRef = useRef(false)
  dismissedRef.current = dismissed
  const nextRef = useRef<NextEpisode | null>(null)

  const session = useMediaSession({
    itemId,
    startAtMs,
    options,
    onEnded: () => {
      const next = nextRef.current
      if (autoplayNext && next && !dismissedRef.current) onPlayNext(next.id)
    },
    onDirectPlayError: () => {
      setOptions((current) =>
        current.forceTranscode ? current : { ...current, forceTranscode: true }
      )
    }
  })
  nextRef.current = session.data?.next ?? null

  /** Languages offered by the download panel, most likely ones first. */
  const languageChoices = (): { code: string; label: string }[] => {
    const codes: string[] = []
    const add = (value: string | null | undefined): void => {
      const code = normalizeLanguageCode(value)
      if (code && !codes.includes(code)) codes.push(code)
    }
    add(preferredSubtitleLanguage)
    add(session.data?.audioTracks.find((track) => track.selected)?.language)
    for (const code of ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'ru', 'nl', 'pl']) {
      add(code)
    }
    return codes.map((code) => ({
      code,
      label: COMMON_LANGUAGES.find((language) => language.code === code)?.label ?? code.toUpperCase()
    }))
  }

  const preferredLanguage = (): string =>
    normalizeLanguageCode(preferredSubtitleLanguage) ??
    normalizeLanguageCode(session.data?.audioTracks.find((track) => track.selected)?.language) ??
    'en'

  const showSubtitleNotice = (message: string): void => {
    setSubtitleNotice(message)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setSubtitleNotice(null), 6000)
  }

  const searchSubtitles = async (language: string): Promise<void> => {
    const request = ++subtitleRequest.current
    setSubtitleSearch((current) =>
      current
        ? {
            ...current,
            language,
            phase: 'searching',
            results: [],
            resultFocus: 0,
            error: null
          }
        : current
    )
    try {
      const results = await window.jellyfin.subtitles.search(itemId, language)
      if (subtitleRequest.current !== request) return
      setSubtitleSearch((current) =>
        current
          ? {
              ...current,
              phase: 'results',
              results,
              area: results.length ? 'results' : 'language',
              resultFocus: 0,
              error: null
            }
          : current
      )
    } catch (reason) {
      if (subtitleRequest.current !== request) return
      setSubtitleSearch((current) =>
        current
          ? {
              ...current,
              phase: 'error',
              results: [],
              area: 'language',
              error: errorMessage(reason, 'Could not search for subtitles.')
            }
          : current
      )
    }
  }

  const openSubtitleSearch = (): void => {
    const language = preferredLanguage()
    const choices = languageChoices()
    setPanel(null)
    setSubtitleSearch({
      language,
      area: 'results',
      phase: 'searching',
      results: [],
      langFocus: Math.max(0, choices.findIndex((choice) => choice.code === language)),
      resultFocus: 0,
      error: null
    })
    void searchSubtitles(language)
  }

  const closeSubtitleSearch = (): void => {
    subtitleRequest.current += 1
    setSubtitleSearch(null)
    poke()
  }

  const downloadSubtitle = async (result: RemoteSubtitle): Promise<void> => {
    const current = subtitleSearch
    if (!current || current.phase === 'downloading') return
    const request = subtitleRequest.current
    setSubtitleSearch({ ...current, phase: 'downloading', error: null })
    try {
      const downloaded = await window.jellyfin.subtitles.download(
        itemId,
        result.id,
        current.language,
        session.data?.mediaSourceId ?? itemId
      )
      if (subtitleRequest.current !== request) return
      session.addSubtitleTrack(downloaded.track, downloaded.captions)
      setOptions((options) => ({
        ...options,
        subtitleStreamIndex: downloaded.track.index
      }))
      setSubtitleSearch(null)
      showSubtitleNotice(
        downloaded.track.isText
          ? `Subtitles added: ${downloaded.track.label}`
          : `Subtitles added: ${downloaded.track.label}. Reloading to burn them in.`
      )
    } catch (reason) {
      if (subtitleRequest.current !== request) return
      setSubtitleSearch((state) =>
        state
          ? {
              ...state,
              phase: 'results',
              error: errorMessage(reason, 'Could not download this subtitle.')
            }
          : state
      )
    }
  }

  const moveSubtitleLanguage = (delta: number): void => {
    setSubtitleSearch((current) => {
      if (!current || current.area !== 'language') return current
      const choices = languageChoices()
      if (!choices.length) return current
      return {
        ...current,
        langFocus: (current.langFocus + delta + choices.length) % choices.length
      }
    })
  }

  const moveSubtitleResult = (delta: number): void => {
    setSubtitleSearch((current) => {
      if (!current || current.area !== 'results' || !current.results.length) return current
      return {
        ...current,
        resultFocus:
          (current.resultFocus + delta + current.results.length) % current.results.length
      }
    })
  }

  const handleSubtitleSearch = (action: Action): boolean => {
    const current = subtitleSearch
    if (!current) return false
    switch (action) {
      case 'back':
        closeSubtitleSearch()
        return true
      case 'left':
      case 'right':
        if (current.area === 'language') moveSubtitleLanguage(action === 'left' ? -1 : 1)
        return true
      case 'up':
        if (current.area === 'results') {
          if (current.resultFocus === 0) setSubtitleSearch({ ...current, area: 'language' })
          else moveSubtitleResult(-1)
        } else {
          moveSubtitleLanguage(-1)
        }
        return true
      case 'down':
        if (current.area === 'language') {
          if (current.results.length) {
            setSubtitleSearch({ ...current, area: 'results', resultFocus: 0 })
          } else {
            moveSubtitleLanguage(1)
          }
        } else {
          moveSubtitleResult(1)
        }
        return true
      case 'accept': {
        if (current.phase === 'downloading') return true
        if (current.area === 'language') {
          const choice = languageChoices()[current.langFocus]
          if (choice) void searchSubtitles(choice.code)
          return true
        }
        const result = current.results[current.resultFocus]
        if (result) void downloadSubtitle(result)
        return true
      }
      case 'menu':
        closeSubtitleSearch()
        return true
      default:
        return true
    }
  }

  const poke = useCallback((): void => {
    setShowControls(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => {
      if (panelRef.current) return
      setShowControls(false)
      setFocusBar(false)
      setScrubFocus(false)
    }, CONTROLS_TIMEOUT)
  }, [])

  useEffect(() => {
    poke()
    return () => window.clearTimeout(hideTimer.current)
  }, [poke])

  useEffect(() => {
    if (session.playing) setScrubFocus(false)
  }, [session.playing])

  useEffect(() => {
    if (session.data) session.setRate(speed)
  }, [session.data, session.setRate, speed])

  useEffect(() => {
    setSpeed(1)
    setDismissed(false)
    setOptions({
      audioStreamIndex: null,
      subtitleStreamIndex: undefined,
      maxBitrate: null,
      forceTranscode: false
    })
    subtitleRequest.current += 1
    setSubtitleSearch(null)
    setSubtitleNotice(null)
    window.clearInterval(holdTimer.current)
    holdTimer.current = undefined
    holdRef.current = null
    resumeAfterHold.current = false
    setSeekHint(null)
  }, [itemId])

  useEffect(() => {
    return () => window.clearTimeout(noticeTimer.current)
  }, [])

  const barOrder: BarId[] = ['exit', 'play', 'subtitles', 'audio', 'quality', 'speed']
  const duration = session.duration
  const current = session.current
  const remaining = Math.max(0, duration - current)
  const offer =
    session.data?.next && !dismissed && panel === null && duration > 0 && remaining <= UPNEXT_WINDOW
      ? session.data.next
      : null

  // A press seeks one fine step; holding it scrubs faster and faster. The loop
  // runs here rather than in the input layer because a seek is not a focus
  // move: it keeps moving while the key is down and stops when it goes quiet.
  const [seekHint, setSeekHint] = useState<{ dir: -1 | 1; delta: number; target: number } | null>(
    null
  )
  const holdRef = useRef<SeekBurst | null>(null)
  const holdTimer = useRef<number | undefined>(undefined)
  const hintTimer = useRef<number | undefined>(undefined)
  const resumeAfterHold = useRef(false)
  const sessionRef = useRef(session)
  sessionRef.current = session
  const liveRef = useRef({ current, duration, playing: session.playing, scrub: scrubFocus, scrubAt })
  liveRef.current = { current, duration, playing: session.playing, scrub: scrubFocus, scrubAt }

  const seekPosition = (): number => {
    const live = liveRef.current
    if (live.scrub) return live.scrubAt
    const video = sessionRef.current.videoRef.current
    return video ? video.currentTime : live.current
  }

  const moveSeek = (target: number): void => {
    const live = liveRef.current
    if (live.scrub) {
      live.scrubAt = target
      setScrubAt(target)
    } else {
      sessionRef.current.seekTo(target)
    }
  }

  const showSeek = (burst: SeekBurst): void => {
    window.clearTimeout(hintTimer.current)
    setSeekHint({ dir: burst.dir, delta: burst.target - burst.base, target: burst.target })
    poke()
  }

  /**
   * Ends the burst. `resume` puts playback back only when this hold is what
   * paused it, so a deliberate pause during the hold is never undone.
   */
  const endSeek = (resume = true): void => {
    const burst = holdRef.current
    if (!burst) return
    holdRef.current = null
    window.clearInterval(holdTimer.current)
    holdTimer.current = undefined
    // Land exactly where the marker was, even if the last seek was dropped.
    if (burst.holding) moveSeek(burst.target)
    if (resume && resumeAfterHold.current) sessionRef.current.togglePlay()
    resumeAfterHold.current = false
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setSeekHint(null), HINT_TIMEOUT)
  }

  const seekTick = (): void => {
    const burst = holdRef.current
    if (!burst) return
    const next = tickSeek(burst, performance.now(), liveRef.current.duration)
    if (!next) {
      endSeek()
      return
    }
    // Before the hold starts the tick only proves the loop is alive.
    if (!next.burst.holding) return
    holdRef.current = next.burst
    moveSeek(next.burst.target)
    showSeek(next.burst)
  }

  const seekPress = (dir: -1 | 1): void => {
    const previous = holdRef.current
    const next = pressSeek({
      dir,
      now: performance.now(),
      position: previous ? previous.target : seekPosition(),
      duration: liveRef.current.duration,
      previous
    })
    holdRef.current = next.burst
    moveSeek(next.burst.target)
    showSeek(next.burst)
    // A held scrub pauses the picture so the frames track the target instead
    // of racing ahead of it; release resumes. In scrub mode it is paused anyway.
    if (
      next.holding &&
      !liveRef.current.scrub &&
      liveRef.current.playing &&
      !resumeAfterHold.current
    ) {
      resumeAfterHold.current = true
      sessionRef.current.togglePlay()
    }
    if (holdTimer.current === undefined) {
      holdTimer.current = window.setInterval(seekTick, HOLD_TICK)
    }
  }

  useEffect(() => {
    return () => {
      window.clearInterval(holdTimer.current)
      window.clearTimeout(hintTimer.current)
    }
  }, [])

  const startScrub = (): void => {
    if (!session.playing) {
      endSeek(false)
      const at = seekPosition()
      liveRef.current.scrub = true
      liveRef.current.scrubAt = at
      setScrubAt(at)
      setScrubFocus(true)
      setFocusBar(false)
      poke()
    }
  }

  const commitScrub = (): void => {
    endSeek(false)
    liveRef.current.scrub = false
    session.seekTo(liveRef.current.scrubAt)
    setScrubFocus(false)
    setFocusBar(true)
    poke()
  }

  const openPanel = (target: Panel): void => {
    endSeek()
    liveRef.current.scrub = false
    subtitleRequest.current += 1
    setSubtitleSearch(null)
    setPanel(target)
    setOptionFocus(0)
    setFocusBar(true)
    setScrubFocus(false)
    setShowControls(true)
    window.clearTimeout(hideTimer.current)
  }

  const closePanel = (): void => {
    setPanel(null)
    poke()
  }

  const chooseSubtitle = (index: number | null): void => {
    setOptions((current) => ({ ...current, subtitleStreamIndex: index }))
    closePanel()
  }

  const chooseAudio = (index: number): void => {
    setOptions((current) => ({ ...current, audioStreamIndex: index }))
    closePanel()
  }

  const chooseQuality = (bitrate: number | null): void => {
    setOptions((current) => ({ ...current, maxBitrate: bitrate }))
    closePanel()
  }

  const chooseSpeed = (value: number): void => {
    setSpeed(value)
    session.setRate(value)
    closePanel()
  }

  const moveBar = (delta: number): void => {
    const index = Math.max(0, barOrder.indexOf(barFocus))
    setBarFocus(barOrder[(index + delta + barOrder.length) % barOrder.length])
    setFocusBar(true)
    poke()
  }

  // `undefined` means "no explicit choice": the main process applies the
  // configured language preference or the server's default. `null` is Off.
  const activeSubtitle =
    options.subtitleStreamIndex === undefined
      ? session.data?.subtitleStreamIndex ?? null
      : options.subtitleStreamIndex

  const optionsFor = (target: Panel): { key: string; label: string; selected: boolean; run: () => void }[] => {
    if (target === 'subtitles') {
      const off = {
        key: 'off',
        label: 'Off',
        selected: activeSubtitle == null,
        run: () => chooseSubtitle(null)
      }
      const tracks = (session.data?.subtitleTracks ?? []).map((track) => ({
        key: `s-${track.index}`,
        label: `${track.label}${track.isText ? '' : ' (burned in)'}`,
        selected: activeSubtitle === track.index,
        run: () => chooseSubtitle(track.index)
      }))
      const search = canDownloadSubtitles
        ? [{ key: 'search', label: 'Search online…', selected: false, run: openSubtitleSearch }]
        : []
      return [off, ...tracks, ...search]
    }
    if (target === 'audio') {
      return (session.data?.audioTracks ?? []).map((track) => ({
        key: `a-${track.index}`,
        label: `${track.label}${track.channels ? ` · ${track.channels}ch` : ''}`,
        selected: (options.audioStreamIndex ?? track.selected) === track.index,
        run: () => chooseAudio(track.index)
      }))
    }
    if (target === 'quality') {
      return QUALITIES.map((quality) => ({
        key: `q-${quality.bitrate ?? 'auto'}`,
        label: quality.label,
        selected: options.maxBitrate === quality.bitrate,
        run: () => chooseQuality(quality.bitrate)
      }))
    }
    return SPEEDS.map((value) => ({
      key: `sp-${value}`,
      label: value === 1 ? 'Normal' : `${value}×`,
      selected: speed === value,
      run: () => chooseSpeed(value)
    }))
  }

  const optionsList = panel ? optionsFor(panel) : []

  const moveOption = (delta: number): void => {
    if (!optionsList.length) return
    setOptionFocus((index) => (index + delta + optionsList.length) % optionsList.length)
    poke()
  }

  const activateBar = (): void => {
    switch (barFocus) {
      case 'exit':
        onClose()
        return
      case 'play':
        session.togglePlay()
        return
      case 'subtitles':
        openPanel('subtitles')
        return
      case 'audio':
        openPanel('audio')
        return
      case 'quality':
        openPanel('quality')
        return
      case 'speed':
        openPanel('speed')
        return
    }
  }

  const handle = (action: Action): boolean => {
    if (subtitleSearch) return handleSubtitleSearch(action)
    if (action === 'back') {
      endSeek()
      if (panel) closePanel()
      else if (scrubFocus) {
        liveRef.current.scrub = false
        setScrubFocus(false)
        setFocusBar(true)
        poke()
      } else if (offer) setDismissed(true)
      else if (showControls) {
        setShowControls(false)
        setFocusBar(false)
        window.clearTimeout(hideTimer.current)
      } else onClose()
      return true
    }

    if (panel) {
      switch (action) {
        case 'accept':
          optionsList[optionFocus]?.run()
          return true
        case 'up':
        case 'left':
          moveOption(-1)
          return true
        case 'down':
        case 'right':
          moveOption(1)
          return true
        case 'seekBack':
        case 'seekForward':
          session.seekBy(action === 'seekBack' ? -SEEK_JUMP : SEEK_JUMP)
          return true
        case 'menu':
          closePanel()
          return true
        case 'playPause':
          session.togglePlay()
          return true
        default:
          return true
      }
    }

    switch (action) {
      case 'accept':
        endSeek(false)
        if (scrubFocus) {
          if (Math.abs(liveRef.current.scrubAt - current) < 1) {
            liveRef.current.scrub = false
            void session.videoRef.current?.play().catch(() => {})
            setScrubFocus(false)
          } else commitScrub()
        } else if (focusBar) {
          activateBar()
        } else if (offer) {
          onPlayNext(offer.id)
        } else {
          session.togglePlay()
        }
        poke()
        return true
      case 'left':
      case 'right':
        if (focusBar && !scrubFocus) moveBar(action === 'left' ? -1 : 1)
        else seekPress(action === 'left' ? -1 : 1)
        return true
      case 'up':
      case 'down':
        endSeek()
        if (scrubFocus) {
          if (action === 'down') {
            liveRef.current.scrub = false
            setScrubFocus(false)
            setFocusBar(true)
          }
        } else if (action === 'up' && !session.playing) {
          startScrub()
        } else {
          setFocusBar((focused) => !focused)
        }
        poke()
        return true
      case 'seekBack':
      case 'prevSection':
        endSeek()
        session.seekBy(-SEEK_JUMP)
        poke()
        return true
      case 'seekForward':
      case 'nextSection':
        endSeek()
        session.seekBy(SEEK_JUMP)
        poke()
        return true
      case 'playPause':
        endSeek(false)
        session.togglePlay()
        poke()
        return true
      case 'menu':
        endSeek()
        liveRef.current.scrub = false
        setScrubFocus(false)
        setFocusBar(true)
        poke()
        return true
      case 'search':
        openPanel('subtitles')
        return true
      case 'seekRelease':
        endSeek()
        return true
      default:
        return false
    }
  }

  useImperativeHandle(ref, () => ({ handle }))

  const percent = duration ? Math.min(100, (current / duration) * 100) : 0
  const previewAt = seekHint ? seekHint.target : scrubFocus ? scrubAt : null
  const scrubPercent =
    previewAt != null && duration
      ? Math.min(100, Math.max(0, (previewAt / duration) * 100))
      : 0
  const focused = (id: BarId): string => (focusBar && barFocus === id ? ' is-focused' : '')
  const captionsOn = activeSubtitle != null
  const qualityLabel =
    options.maxBitrate == null
      ? 'Auto'
      : options.maxBitrate >= UNLIMITED_BITRATE
        ? 'No limit'
        : `${options.maxBitrate / 1_000_000} Mbps`
  const streamLabel =
    session.data?.playMethod === 'Transcode'
      ? 'Transcoding'
      : session.data?.playMethod === 'DirectStream'
        ? 'Direct stream'
        : 'Direct play'
  const searchLanguage = subtitleSearch
    ? (COMMON_LANGUAGES.find((language) => language.code === subtitleSearch.language)?.label ??
      subtitleSearch.language.toUpperCase())
    : ''
  const noProvider =
    subtitleSearch?.phase === 'results' &&
    subtitleSearch.results.length === 0 &&
    subtitleProviders?.length === 0

  return (
    <div className="player" onPointerMove={poke}>
      <video
        ref={session.videoRef}
        className="player__video"
        playsInline
        onClick={() => {
          session.togglePlay()
          poke()
        }}
      >
        {session.captionUrl ? (
          <track key={session.captionUrl} kind="subtitles" src={session.captionUrl} default />
        ) : null}
      </video>

      {session.loading && !session.error ? (
        <div className="player__center">
          <Spinner label="Starting stream" />
        </div>
      ) : null}
      {session.error ? (
        <div className="player__center">
          <ErrorNote>{session.error}</ErrorNote>
        </div>
      ) : null}

      <div className={`player__chrome${showControls ? ' is-visible' : ''}`}>
        <div className="player__top">
          <h1 className="player__title">{session.data?.title ?? ''}</h1>
          {session.data?.subtitle ? <p className="player__subtitle">{session.data.subtitle}</p> : null}
        </div>

        <div className="player__bottom">
          {panel ? (
            <div className="player__panel" role="menu">
              {panel === 'quality' ? (
                <p className="player__panel-note">
                  Current stream: {streamLabel}. Auto uses the maximum bitrate from Settings.
                </p>
              ) : null}
              {panel === 'subtitles' && !session.data?.subtitleTracks.length ? (
                <p className="player__panel-note">
                  {canDownloadSubtitles
                    ? 'No subtitle tracks on this item. Search online to download one.'
                    : 'This account cannot download subtitles.'}
                </p>
              ) : null}
              {optionsList.map((option, index) => (
                <button
                  key={option.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={option.selected}
                  className={`player__option${index === optionFocus ? ' is-focused' : ''}`}
                  tabIndex={-1}
                  onClick={option.run}
                  onMouseEnter={() => setOptionFocus(index)}
                >
                  {option.label}
                </button>
              ))}
              {!optionsList.length ? <p className="player__panel-note">Nothing to choose here.</p> : null}
            </div>
          ) : null}

          <div className={`player__progress${scrubFocus ? ' is-scrubbing' : ''}`}>
            <div className="player__track">
              {seekHint ? (
                <div className="player__seek-chip" aria-hidden>
                  <NavArrowLeft
                    width={18}
                    height={18}
                    strokeWidth={2.4}
                    aria-hidden
                    className={seekHint.dir > 0 ? 'is-forward' : ''}
                  />
                  {formatTime(Math.abs(seekHint.delta))}
                </div>
              ) : null}
              <div className="player__bar" aria-hidden>
                <div className="player__bar-fill" style={{ width: `${percent}%` }} />
                {previewAt != null ? (
                  <div
                    className="player__bar-scrub"
                    style={{
                      left: `${Math.min(percent, scrubPercent)}%`,
                      width: `${Math.abs(scrubPercent - percent)}%`
                    }}
                  />
                ) : null}
              </div>
              {previewAt != null ? (
                <span className="player__bar-thumb" style={{ left: `${scrubPercent}%` }} aria-hidden />
              ) : null}
            </div>
            <span className={`player__time${previewAt != null ? ' is-target' : ''}`}>
              {formatTime(previewAt ?? current)}
            </span>
            <span className="player__time player__time--total">{formatTime(duration)}</span>
          </div>

          <div className="player__controls">
            <div className="player__group">
              <button
                type="button"
                className={`player__control${focused('exit')}`}
                tabIndex={-1}
                aria-label="Back"
                title="Back"
                onClick={onClose}
              >
                <NavArrowLeft width={24} height={24} strokeWidth={1.8} aria-hidden />
              </button>
            </div>
            <div className="player__group player__group--center">
              <button
                type="button"
                className={`player__control player__control--primary${focused('play')}`}
                tabIndex={-1}
                aria-label={session.playing ? 'Pause' : 'Play'}
                title={session.playing ? 'Pause' : 'Play'}
                onClick={() => {
                  setBarFocus('play')
                  setFocusBar(true)
                  session.togglePlay()
                }}
              >
                {session.playing ? (
                  <Pause width={24} height={24} strokeWidth={1.8} aria-hidden />
                ) : (
                  <Play width={24} height={24} strokeWidth={1.8} aria-hidden />
                )}
              </button>
            </div>
            <div className="player__group player__group--right">
              <button
                type="button"
                className={`player__control${focused('subtitles')}${captionsOn ? ' is-active' : ''}`}
                tabIndex={-1}
                aria-label={captionsOn ? 'Subtitles on' : 'Subtitles off'}
                title="Subtitles"
                onClick={() => {
                  setBarFocus('subtitles')
                  openPanel('subtitles')
                }}
              >
                <ClosedCaptionsTagSolid width={24} height={24} strokeWidth={1.8} aria-hidden />
                <span className="player__control-value">
                  {captionsOn ? 'On' : 'Off'}
                </span>
              </button>
              {session.data?.audioTracks.length ? (
                <button
                  type="button"
                  className={`player__control${focused('audio')}`}
                  tabIndex={-1}
                  aria-label="Audio track"
                  title="Audio track"
                  onClick={() => {
                    setBarFocus('audio')
                    openPanel('audio')
                  }}
                >
                  <Headset width={24} height={24} strokeWidth={1.8} aria-hidden />
                </button>
              ) : null}
              <button
                type="button"
                className={`player__control${focused('quality')}`}
                tabIndex={-1}
                aria-label={`Quality: ${qualityLabel}`}
                title="Quality"
                onClick={() => {
                  setBarFocus('quality')
                  openPanel('quality')
                }}
              >
                <HdDisplay width={24} height={24} strokeWidth={1.8} aria-hidden />
                <span className="player__control-value">{qualityLabel}</span>
              </button>
              <button
                type="button"
                className={`player__control${focused('speed')}`}
                tabIndex={-1}
                aria-label={`Playback speed ${speed}×`}
                title="Playback speed"
                onClick={() => {
                  setBarFocus('speed')
                  openPanel('speed')
                }}
              >
                <DashboardSpeed width={24} height={24} strokeWidth={1.8} aria-hidden />
                <span className="player__control-value">{speed}×</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {subtitleNotice ? (
        <p className="player__notice" role="status">
          {subtitleNotice}
        </p>
      ) : null}

      {subtitleSearch ? (
        <div
          className="player__search"
          role="dialog"
          aria-modal="true"
          aria-labelledby="subtitle-search-title"
        >
          <div className="player__search-panel">
            <header className="player__search-head">
              <h2 className="player__search-title" id="subtitle-search-title">
                Download subtitles
              </h2>
              <p className="player__search-sub">{session.data?.title ?? ''}</p>
            </header>
            <div className="player__search-langs" role="group" aria-label="Subtitle language">
              {languageChoices().map((choice, index) => {
                const focused =
                  subtitleSearch.area === 'language' && subtitleSearch.langFocus === index
                return (
                  <button
                    key={choice.code}
                    type="button"
                    className={`player__search-chip${focused ? ' is-focused' : ''}${
                      subtitleSearch.language === choice.code ? ' is-active' : ''
                    }`}
                    tabIndex={-1}
                    aria-pressed={subtitleSearch.language === choice.code}
                    onClick={() => {
                      setSubtitleSearch((current) =>
                        current ? { ...current, area: 'language', langFocus: index } : current
                      )
                      void searchSubtitles(choice.code)
                    }}
                    onMouseEnter={() =>
                      setSubtitleSearch((current) =>
                        current ? { ...current, area: 'language', langFocus: index } : current
                      )
                    }
                  >
                    {choice.label}
                  </button>
                )
              })}
            </div>
            <div className="player__search-results" role="listbox" aria-label="Subtitle results">
              {subtitleSearch.phase === 'searching' ? (
                <p className="player__search-state">
                  <Spinner label={`Searching ${searchLanguage} subtitles…`} />
                </p>
              ) : null}
              {subtitleSearch.error ? (
                <p className="player__search-error">{subtitleSearch.error}</p>
              ) : null}
              {subtitleSearch.phase === 'results' &&
              !subtitleSearch.results.length &&
              !subtitleSearch.error ? (
                <p className="player__search-state">
                  {noProvider
                    ? 'This server has no subtitle download provider installed. A Jellyfin administrator can install Open Subtitles.'
                    : `No ${searchLanguage} subtitles found. Try another language, or check that a subtitle provider is installed on the server.`}
                </p>
              ) : null}
              {subtitleSearch.results.map((result, index) => {
                const focused =
                  subtitleSearch.area === 'results' && subtitleSearch.resultFocus === index
                return (
                  <button
                    key={result.id}
                    type="button"
                    role="option"
                    aria-selected={focused}
                    className={`player__search-result${focused ? ' is-focused' : ''}`}
                    tabIndex={-1}
                    disabled={subtitleSearch.phase === 'downloading'}
                    onClick={() => {
                      setSubtitleSearch((current) =>
                        current ? { ...current, area: 'results', resultFocus: index } : current
                      )
                      void downloadSubtitle(result)
                    }}
                    onMouseEnter={() =>
                      setSubtitleSearch((current) =>
                        current ? { ...current, area: 'results', resultFocus: index } : current
                      )
                    }
                  >
                    <span className="player__search-name">{result.name}</span>
                    <span className="player__search-meta">
                      {[
                        result.provider,
                        result.language ? languageLabel(result.language) : null,
                        result.format ? result.format.toUpperCase() : null,
                        result.downloadCount != null
                          ? `${result.downloadCount.toLocaleString()} downloads`
                          : null,
                        result.isHashMatch ? 'Exact match' : null
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                )
              })}
            </div>
            <footer className="player__search-foot">
              {subtitleSearch.phase === 'downloading'
                ? 'Downloading and adding the subtitle…'
                : 'Choose a language, then a result. Back closes.'}
            </footer>
          </div>
        </div>
      ) : null}

      {offer ? (
        <div className="player__upnext">
          <div className="player__upnext-copy">
            <span className="player__upnext-kicker">Up next in {Math.ceil(remaining)}s</span>
            <strong>{offer.title}</strong>
            {offer.subtitle ? <span>{offer.subtitle}</span> : null}
          </div>
          <div className="button-row" data-focus-row>
            <button type="button" className="button button--primary" tabIndex={-1} onClick={() => onPlayNext(offer.id)}>
              Play next
            </button>
            <button type="button" className="button button--ghost" tabIndex={-1} onClick={() => setDismissed(true)}>
              Keep watching
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
