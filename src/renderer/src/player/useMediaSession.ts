import { useCallback, useEffect, useRef, useState } from 'react'
import type { PlaybackData, SubtitleTrack } from '@shared/types'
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
  /** Add a downloaded subtitle to the running stream without reloading it. */
  addSubtitleTrack: (track: SubtitleTrack, captions?: string) => void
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
  const lastSeekReportRef = useRef(0)
  const stopSentRef = useRef(false)
  const lastItemRef = useRef<string | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options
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

  // Text tracks are drawn over the running stream, so switching them needs no
  // new negotiation. Image tracks must be burned in by the server, and Off may
  // have to undo a burn-in, so those still reopen playback.
  const selectedTrack =
    options.subtitleStreamIndex == null
      ? null
      : data?.subtitleTracks.find((track) => track.index === options.subtitleStreamIndex) ?? null
  const negotiationSubtitle =
    options.subtitleStreamIndex === undefined
      ? undefined
      : selectedTrack?.isText && data
        ? undefined
        : options.subtitleStreamIndex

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

    const onLoaded = (): void => {
      if (cancelled) return
      const total = Number.isFinite(video.duration) ? video.duration : 0
      setDuration(total)
      // Seek only to a position inside the stream. A value beyond the loaded
      // duration belongs to the item, not this transcode's timeline, and the
      // server has already started the stream at that offset.
      if (start > 5 && start < total) video.currentTime = start
      void video.play().catch(() => {})
      setLoading(false)
      report(false)
    }
    const onTime = (): void => {
      if (cancelled) return
      currentRef.current = video.currentTime
      setCurrent(video.currentTime)
      if (!startedRef.current) report(false, video.currentTime)
      if (Math.abs(video.currentTime - lastReportRef.current) >= 10) {
        lastReportRef.current = video.currentTime
        report(video.paused, video.currentTime)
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
      report(true, video.duration)
      onEndedRef.current?.()
    }
    const onError = (): void => {
      if (cancelled) return
      // Matroska can report "maybe" and still fail on some machines. Retry the
      // same position through the server's transcoder instead of dead-ending.
      if (dataRef.current?.mode === 'direct' && !directRetried) {
        directRetried = true
        onDirectPlayErrorRef.current?.()
        return
      }
      setError('This video could not be played.')
    }
    const onVolume = (): void => {
      if (cancelled) return
      // A held scrub seeks many times a second. The queue only needs a
      // position now and then, and the stop report carries the final one.
      const now = performance.now()
      if (now - lastSeekReportRef.current < 1000) return
      lastSeekReportRef.current = now
      report(video.paused, video.currentTime)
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
          subtitleStreamIndex: negotiationSubtitle,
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
        if (isNewItem) {
          start = explicitStart ?? playback.resumeAt / 1000
          currentRef.current = start
          lastReportRef.current = start
          setCurrent(start)
        }
        dataRef.current = playback
        setData(playback)
        setDuration(playback.duration / 1000)
        if (playback.mode === 'hls') {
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
      const session = dataRef.current
      if (session && !stopSentRef.current) {
        stopSentRef.current = true
        void window.jellyfin.playback
          .stop({
            itemId: session.itemId,
            mediaSourceId: session.mediaSourceId,
            playSessionId: session.playSessionId,
            positionMs: Math.round((video.currentTime || currentRef.current) * 1000)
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
    negotiationSubtitle,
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
    const total = Number.isFinite(video.duration) ? video.duration : 0
    video.currentTime = total ? Math.max(0, Math.min(total, seconds)) : Math.max(0, seconds)
    currentRef.current = video.currentTime
    setCurrent(video.currentTime)
  }, [])

  const seekBy = useCallback(
    (delta: number): void => {
      const video = videoRef.current
      if (!video) return
      seekTo(video.currentTime + delta)
    },
    [seekTo]
  )

  const setRate = useCallback((rate: number): void => {
    const video = videoRef.current
    if (video) video.playbackRate = rate
  }, [])

  const addSubtitleTrack = useCallback((track: SubtitleTrack, captions?: string): void => {
    const current = dataRef.current
    if (!current) return
    const nextTrack: SubtitleTrack = {
      ...track,
      captions: captions ?? track.captions
    }
    const subtitleTracks = current.subtitleTracks
      .filter((existing) => existing.index !== nextTrack.index)
      .concat(nextTrack)
      .sort((a, b) => a.index - b.index)
    const next = { ...current, subtitleTracks }
    dataRef.current = next
    setData(next)
  }, [])

  const wantedSubtitle =
    options.subtitleStreamIndex === undefined
      ? data?.subtitleStreamIndex
      : options.subtitleStreamIndex
  const wantedTrack =
    data?.subtitleTracks.find(
      (track) => track.isText && track.deliveryUrl && track.index === wantedSubtitle
    ) ?? null
  const captionSource = wantedTrack?.deliveryUrl ?? null
  const captionText = wantedTrack?.captions?.trim() ? wantedTrack.captions : null
  const [captionUrl, setCaptionUrl] = useState<string | null>(null)
  useEffect(() => {
    if (captionText) {
      // A downloaded track already carries its VTT, so show it with no fetch.
      const objectUrl = URL.createObjectURL(new Blob([captionText], { type: 'text/vtt' }))
      setCaptionUrl(objectUrl)
      return () => URL.revokeObjectURL(objectUrl)
    }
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
  }, [captionSource, captionText])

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
    setRate,
    addSubtitleTrack
  }
}
