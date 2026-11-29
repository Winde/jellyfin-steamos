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
import type { NextEpisode } from '@shared/types'
import { BITRATE_OPTIONS, UNLIMITED_BITRATE } from '@shared/settings'
import type { Action } from '../input/useInput'
import { ErrorNote, Spinner } from '../components/ui'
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

interface PlayerProps {
  itemId: string
  startAtMs?: number
  autoplayNext: boolean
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
    window.clearInterval(holdTimer.current)
    holdTimer.current = undefined
    holdRef.current = null
    resumeAfterHold.current = false
    setSeekHint(null)
  }, [itemId])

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
      return [off, ...tracks]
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
