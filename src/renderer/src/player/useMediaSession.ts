import { useCallback, useEffect, useRef, useState } from 'react'
import { localStreamUrl } from '@shared/sidecar'
import type { PlaybackData } from '@shared/types'
import { detectCapabilities } from '../lib/capabilities'
import { errorMessage } from '../lib/errors'

export interface SessionOptions {
  audioStreamIndex: number | null
  subtitleStreamIndex: number | null | undefined
  maxBitrate: number | null
  forceTranscode: boolean
}

interface MediaSession {
  videoRef: React.RefObject<HTMLVideoElement | null>
  data: PlaybackData | null
  error: string | null
  loading: boolean
  playing: boolean
  current: number
  duration: number
  ended: boolean
  captionUrl: string | null
  togglePlay: () => void
  seekTo: (seconds: number) => void
  seekBy: (delta: number) => void
  setRate: (rate: number) => void
}

const caps = detectCapabilities()

export function useMediaSession({
  itemId,
  startAtMs,
  options,
  onEnded,
  onDirectPlayError
}: {
  itemId: string
  startAtMs?: number
  options: SessionOptions
  onEnded?: () => void
  onDirectPlayError?: () => void
}): MediaSession {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const hlsRef = useRef<import('hls.js').default | null>(null)
  const dataRef = useRef<PlaybackData | null>(null)
  const currentRef = useRef(0)
  const startedRef = useRef(false)
  const lastReportRef = useRef(0)
  const stopSentRef = useRef(false)
  const lastItemRef = useRef<string | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const localSeekRef = useRef<((seconds: number) => void) | null>(null)
  const onEndedRef = useRef(onEnded)
  onEndedRef.current = onEnded
  const onDirectPlayErrorRef = useRef(onDirectPlayError)
  onDirectPlayErrorRef.current = onDirectPlayError

  const [data, setData] = useState<PlaybackData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [ended, setEnded] = useState(false)

  const report = useCallback((paused: boolean, position = currentRef.current): void => {
    const session = dataRef.current
    if (!session) return
    const report = {
      itemId: session.itemId,
      mediaSourceId: session.mediaSourceId,
      playSessionId: session.playSessionId,
      positionMs: Math.round(position * 1000),
      paused,
      playMethod: session.playMethod,
      audioStreamIndex: optionsRef.current.audioStreamIndex ?? session.audioStreamIndex,
      subtitleStreamIndex:
        optionsRef.current.subtitleStreamIndex === undefined
          ? session.subtitleStreamIndex
          : optionsRef.current.subtitleStreamIndex
    }
    if (!startedRef.current) {
      startedRef.current = true
      void window.jellyfin.playback.start(report).catch(() => {})
    } else {
      void window.jellyfin.playback.progress(report).catch(() => {})
    }
  }, [])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let cancelled = false
    let hls: import('hls.js').default | null = null
    let directRetried = false
    setError(null)
    setLoading(true)
    setEnded(false)
    startedRef.current = false
    stopSentRef.current = false
    const isNewItem = lastItemRef.current !== itemId
    lastItemRef.current = itemId
    // An explicit start is what the viewer asked for (Resume passes the saved
    // position, Start over passes 0). Without one, the main process resolves
    // the account's playback position and returns it as resumeAt; sending an
    // explicit 0 here would erase the resume point and restart from the top.
    const explicitStart = startAtMs != null ? startAtMs / 1000 : null
    let start = isNewItem ? (explicitStart ?? 0) : currentRef.current
    if (isNewItem) currentRef.current = 0
    currentRef.current = start
    lastReportRef.current = start
    // A new item without an explicit start lets the main process resolve the
    // account's saved position. Changing audio, subtitles or quality reopens
    // the stream, and that must stay at the position already playing.
    const requestStartMs = isNewItem
      ? explicitStart != null
        ? Math.round(explicitStart * 1000)
        : undefined
      : Math.round(start * 1000)

    // The FFmpeg sidecar restarts its output timeline at the requested
    // position. Until the first playback response arrives these stay at zero;
    // local mode then maps the video's clock onto the item's absolute clock.
    let localMode = false
    let localOffset = 0
    let localTotal = 0
    let localPlayWhenReady = true
    let localSeekTimer: number | undefined
    let localSeekTarget = 0
    let localLoadTimer: number | undefined

    const armLocalLoadWatchdog = (timeoutMs: number): void => {
      window.clearTimeout(localLoadTimer)
      // A sidecar restart that produces no playable metadata is better served
      // by the server path than by an endless spinner.
      localLoadTimer = window.setTimeout(() => {
        if (!cancelled && localMode && dataRef.current?.mode === 'local') {
          onDirectPlayErrorRef.current?.()
        }
      }, timeoutMs)
    }

    const commitLocalSeek = (): void => {
      localSeekTimer = undefined
      const session = dataRef.current
      if (!session || session.mode !== 'local') return
      localOffset = localSeekTarget
      currentRef.current = localSeekTarget
      lastReportRef.current = localSeekTarget
      setCurrent(localSeekTarget)
      setLoading(true)
      setError(null)
      // The sidecar takes the absolute start as a query parameter and starts a
      // fresh FFmpeg process there; the old request is torn down when the
      // browser closes the previous media request.
      video.src = localStreamUrl(session.url, localSeekTarget)
      video.load()
      armLocalLoadWatchdog(12_000)
      if (localPlayWhenReady) void video.play().catch(() => {})
    }

    const localSeek = (target: number): void => {
      const session = dataRef.current
      if (!session || session.mode !== 'local') return
      const total = localTotal || session.duration / 1000
      const clamped = Math.max(0, Math.min(total, target))
      if (localSeekTimer === undefined) {
        // Hold the old stream still while a d-pad repeat lands, so a held
        // right/left does not spawn one FFmpeg process per repeat.
        localPlayWhenReady = !video.paused
        video.pause()
      }
      localSeekTarget = clamped
      currentRef.current = clamped
      setCurrent(clamped)
      window.clearTimeout(localSeekTimer)
      localSeekTimer = window.setTimeout(commitLocalSeek, 300)
    }
    localSeekRef.current = localSeek

    const onLoaded = (): void => {
      if (cancelled) return
      const total = localMode
        ? localTotal
        : Number.isFinite(video.duration)
          ? video.duration
          : 0
      setDuration(total)
      // Local mode already starts the FFmpeg output at the requested position;
      // seeking the element would skip that much again.
      if (!localMode && start > 5 && start < total) video.currentTime = start
      if (!localMode || localPlayWhenReady) void video.play().catch(() => {})
      setLoading(false)
      window.clearTimeout(localLoadTimer)
      report(localMode && !localPlayWhenReady)
    }
    const onTime = (): void => {
      if (cancelled) return
      const position = localMode ? localOffset + video.currentTime : video.currentTime
      currentRef.current = position
      setCurrent(position)
      if (!startedRef.current) report(false, position)
      if (Math.abs(position - lastReportRef.current) >= 10) {
        lastReportRef.current = position
        report(video.paused, position)
      }
    }
    const onPlay = (): void => {
      if (cancelled) return
      setPlaying(true)
      setEnded(false)
      report(false)
    }
    const onPause = (): void => {
      if (cancelled) return
      setPlaying(false)
      report(true)
    }
    const onEndedEvent = (): void => {
      if (cancelled) return
      setEnded(true)
      setPlaying(false)
      report(true, localMode ? localTotal : video.duration)
      onEndedRef.current?.()
    }
    const onError = (): void => {
      if (cancelled) return
      // Matroska can report "maybe" and still fail on some machines, and a
      // sidecar stream can fail mid-play. Retry the same position through the
      // server's transcoder instead of dead-ending.
      const mode = dataRef.current?.mode
      if ((mode === 'direct' || mode === 'local') && !directRetried) {
        directRetried = true
        onDirectPlayErrorRef.current?.()
        return
      }
      setError('This video could not be played.')
    }
    const onVolume = (): void => {
      if (cancelled) return
      const position = localMode ? localOffset + video.currentTime : video.currentTime
      report(video.paused, position)
    }
    video.addEventListener('loadedmetadata', onLoaded)
    video.addEventListener('timeupdate', onTime)
    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('ended', onEndedEvent)
    video.addEventListener('error', onError)
    video.addEventListener('seeked', onVolume)

    void (async () => {
      try {
        const playback = await window.jellyfin.playback.open(itemId, {
          ...(requestStartMs != null ? { startAtMs: requestStartMs } : {}),
          audioStreamIndex: options.audioStreamIndex,
          subtitleStreamIndex: options.subtitleStreamIndex,
          maxBitrate: options.maxBitrate ?? undefined,
          forceTranscode: options.forceTranscode,
          capabilities: caps
        })
        if (cancelled) return
        if (!playback) {
          setError('This item is no longer available.')
          setLoading(false)
          return
        }
        // The main process owns the fallback to the account's saved position.
        // Local playback reports the absolute position where FFmpeg started.
        if (playback.mode === 'local') {
          localMode = true
          localOffset = (playback.timelineOffsetMs ?? playback.resumeAt) / 1000
          localTotal = playback.duration / 1000
          start = localOffset
          currentRef.current = start
          lastReportRef.current = start
          setCurrent(start)
        } else if (isNewItem) {
          start = explicitStart ?? playback.resumeAt / 1000
          currentRef.current = start
          lastReportRef.current = start
          setCurrent(start)
        }
        dataRef.current = playback
        setData(playback)
        setDuration(playback.duration / 1000)
        if (playback.mode === 'local') {
          video.src = localStreamUrl(playback.url, localOffset)
          armLocalLoadWatchdog(25_000)
        } else if (playback.mode === 'hls') {
          const mod = await import('hls.js')
          if (cancelled) return
          const Hls = mod.default
          if (Hls.isSupported()) {
            hls = new Hls({
              enableWorker: true,
              lowLatencyMode: false,
              backBufferLength: 90
            })
            hlsRef.current = hls
            hls.loadSource(playback.url)
            hls.attachMedia(video)
            hls.on(Hls.Events.ERROR, (_event, details) => {
              if (details.fatal) setError('The stream stopped. Try selecting a different quality.')
            })
          } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = playback.url
          } else {
            setError('This system cannot play HLS video.')
          }
        } else {
          video.src = playback.url
        }
      } catch (reason) {
        if (!cancelled) {
          setError(errorMessage(reason, 'Could not start playback.'))
          setLoading(false)
        }
      }
    })()

    return () => {
      cancelled = true
      localSeekRef.current = null
      window.clearTimeout(localSeekTimer)
      window.clearTimeout(localLoadTimer)
      const session = dataRef.current
      if (session && !stopSentRef.current) {
        stopSentRef.current = true
        const position = localMode
          ? localOffset + (Number.isFinite(video.currentTime) ? video.currentTime : 0)
          : video.currentTime || currentRef.current
        void window.jellyfin.playback
          .stop({
            itemId: session.itemId,
            mediaSourceId: session.mediaSourceId,
            playSessionId: session.playSessionId,
            positionMs: Math.round(position * 1000)
          })
          .catch(() => {})
        void window.jellyfin.playback.flush().catch(() => {})
      }
      hls?.destroy()
      hlsRef.current = null
      video.removeEventListener('loadedmetadata', onLoaded)
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('ended', onEndedEvent)
      video.removeEventListener('error', onError)
      video.removeEventListener('seeked', onVolume)
      video.pause()
      video.removeAttribute('src')
      video.load()
      dataRef.current = null
    }
  }, [
    itemId,
    startAtMs,
    options.audioStreamIndex,
    options.subtitleStreamIndex,
    options.maxBitrate,
    options.forceTranscode,
    report
  ])

  const togglePlay = useCallback((): void => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play().catch(() => {})
    else video.pause()
  }, [])

  const seekTo = useCallback((seconds: number): void => {
    const video = videoRef.current
    if (!video) return
    if (dataRef.current?.mode === 'local') {
      localSeekRef.current?.(seconds)
      return
    }
    const total = Number.isFinite(video.duration) ? video.duration : 0
    video.currentTime = total ? Math.max(0, Math.min(total, seconds)) : Math.max(0, seconds)
    currentRef.current = video.currentTime
    setCurrent(video.currentTime)
  }, [])

  const seekBy = useCallback(
    (delta: number): void => {
      seekTo(currentRef.current + delta)
    },
    [seekTo]
  )

  const setRate = useCallback((rate: number): void => {
    const video = videoRef.current
    if (video) video.playbackRate = rate
  }, [])

  const wantedSubtitle =
    options.subtitleStreamIndex === undefined
      ? data?.subtitleStreamIndex
      : options.subtitleStreamIndex
  const captionSource =
    data?.subtitleTracks.find(
      (track) => track.isText && track.deliveryUrl && track.index === wantedSubtitle
    )?.deliveryUrl ?? null
  const [captionUrl, setCaptionUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!captionSource) {
      setCaptionUrl(null)
      return
    }
    let cancelled = false
    let objectUrl: string | null = null
    void window.jellyfin.playback
      .captions(captionSource)
      .then((text) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }))
        setCaptionUrl(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setCaptionUrl(null)
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [captionSource])

  return {
    videoRef,
    data,
    error,
    loading,
    playing,
    current,
    duration,
    ended,
    captionUrl,
    togglePlay,
    seekTo,
    seekBy,
    setRate
  }
}
