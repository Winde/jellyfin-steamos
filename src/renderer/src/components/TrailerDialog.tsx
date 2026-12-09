import { useLayoutEffect, useRef } from 'react'
import type { Trailer } from '@shared/types'
import { focusWithin } from '../nav/focus'

/**
 * Plays one YouTube trailer over the screen that opened it. The player is the
 * privacy-preserving youtube-nocookie embed, allowed by the renderer's
 * Content-Security-Policy; Back or Close removes it, returning focus to the
 * action that opened it.
 */
export function TrailerDialog({
  title,
  trailer,
  onClose
}: {
  title: string
  trailer: Trailer
  onClose: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (ref.current) focusWithin(ref.current)
  }, [])

  return (
    <div className="dialog-backdrop dialog-backdrop--trailer" onClick={onClose}>
      <div
        className="dialog dialog--trailer"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} trailer`}
        ref={ref}
        onClick={(click) => click.stopPropagation()}
      >
        <header className="trailer__head">
          <div className="trailer__heading">
            <p className="trailer__eyebrow">Trailer</p>
            <h2 className="dialog__title trailer__title">{title}</h2>
          </div>
          <button
            type="button"
            className="button button--ghost"
            data-focus
            tabIndex={-1}
            onClick={onClose}
          >
            Close
          </button>
        </header>
        <div className="trailer__frame">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${trailer.youtubeId}?autoplay=1&rel=0&modestbranding=1`}
            title={`${title} trailer`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
        <p className="trailer__source">
          {trailer.title && trailer.title !== title ? `${trailer.title} · ` : ''}
          YouTube · {trailer.source === 'tmdb' ? 'TMDb' : 'Jellyfin library'}
        </p>
      </div>
    </div>
  )
}
