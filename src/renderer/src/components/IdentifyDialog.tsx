import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { IdentifyTarget, RemoteMatch } from '@shared/types'
import { focusWithin, setFocused } from '../nav/focus'
import { OnScreenKeyboard } from './OnScreenKeyboard'
import { DelayedSpinner, Empty, ErrorNote } from './ui'
import { errorMessage } from '../lib/errors'

const MAX_QUERY = 60
const SEARCH_DEBOUNCE_MS = 300

function isCurrentMatch(match: RemoteMatch, providerIds: Record<string, string>): boolean {
  const entries = Object.entries(match.providerIds)
  return entries.length > 0 && entries.every(([key, value]) => providerIds[key] === value)
}

/**
 * The server's Identify flow, for a title the scan matched to nothing or to the
 * wrong thing. It searches the library's metadata providers by name, never by
 * year: a number read out of the file name as a year is a common reason the
 * first match failed, so repeating it would hide the right result.
 *
 * The query starts as the item's title, and the field is an on-screen keyboard
 * like Search's, so the whole dialog works with a remote. Choosing a result
 * applies it at once; the server then fetches the metadata before answering.
 */
export function IdentifyDialog({
  target,
  onClose,
  onMatched
}: {
  target: IdentifyTarget
  onClose: () => void
  onMatched: () => void
}): React.JSX.Element {
  const [query, setQuery] = useState(target.title)
  const [matches, setMatches] = useState<RemoteMatch[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [applying, setApplying] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const queryRef = useRef(query)
  queryRef.current = query
  /** A viewer who starts typing keeps focus where they put it. */
  const typed = useRef(false)
  const placedOnResult = useRef(false)

  useLayoutEffect(() => {
    if (dialog.current) focusWithin(dialog.current)
  }, [])

  // Physical keyboard, as on Search: printable keys append, Backspace deletes.
  // Escape and the arrows are left to the app's input handler.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!dialog.current || dialog.current.offsetParent === null) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'Backspace') {
        if (!queryRef.current) return
        event.preventDefault()
        event.stopPropagation()
        typed.current = true
        setQuery((current) => current.slice(0, -1))
        return
      }
      if (event.key.length === 1 && /^[a-zA-Z0-9 .,:!'&+()\-]$/.test(event.key)) {
        event.preventDefault()
        event.stopPropagation()
        typed.current = true
        setQuery((current) =>
          current.length >= MAX_QUERY ? current : current + event.key.toLowerCase()
        )
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setMatches(null)
      setSearching(false)
      return
    }
    let cancelled = false
    setSearching(true)
    setError(null)
    const timer = window.setTimeout(() => {
      window.jellyfin.identify
        .search(target.kind, trimmed)
        .then((found) => {
          if (!cancelled) setMatches(found)
        })
        .catch((reason: unknown) => {
          if (cancelled) return
          setMatches(null)
          setError(errorMessage(reason, 'Could not search for a match.'))
        })
        .finally(() => {
          if (!cancelled) setSearching(false)
        })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query, target.id, target.kind])

  // The prefilled query usually finds the right title, so hand focus to the
  // best result once, unless the viewer has started refining the search.
  useEffect(() => {
    if (!matches?.length || placedOnResult.current || typed.current) return
    placedOnResult.current = true
    const first = results.current?.querySelector<HTMLElement>('[data-focus]')
    if (first) setFocused(first)
  }, [matches])

  const type = (char: string): void => {
    typed.current = true
    setQuery((current) => (current.length >= MAX_QUERY ? current : current + char.toLowerCase()))
  }

  const choose = async (match: RemoteMatch): Promise<void> => {
    if (applying) return
    setApplying(match.key)
    setError(null)
    try {
      await window.jellyfin.identify.apply(target.id, match)
      onMatched()
      onClose()
    } catch (reason) {
      setError(errorMessage(reason, 'Could not apply this match.'))
      setApplying(null)
    }
  }

  const goToResults = (): void => {
    const first = results.current?.querySelector<HTMLElement>('[data-focus]')
    if (first) setFocused(first)
  }

  const showEmpty = matches !== null && matches.length === 0 && !searching && !error

  return (
    <div className="dialog-backdrop">
      <div
        className="dialog dialog--identify"
        role="dialog"
        aria-modal="true"
        aria-labelledby="identify-title"
        ref={dialog}
      >
        <header className="identify__head">
          <h2 className="dialog__title" id="identify-title">
            Fix match
          </h2>
          <p className="dialog__message">
            Choose the right title for “{target.title}”. Titles are searched by name, not by the
            year in the file name. Choosing a result replaces this item&apos;s metadata and images.
          </p>
        </header>

        <div className="identify__body">
          <div className="identify__panel">
            <div className="identify__field">
              {query ? <span>{query}</span> : <span className="identify__placeholder">Type a title</span>}
              <span className="search__caret" aria-hidden />
              {searching ? (
                <span className="identify__busy">
                  <span className="spinner__ring spinner__ring--small" aria-hidden />
                </span>
              ) : null}
            </div>
            <OnScreenKeyboard
              onChar={type}
              onBackspace={() => {
                typed.current = true
                setQuery((current) => current.slice(0, -1))
              }}
              onClear={() => {
                typed.current = true
                setQuery('')
              }}
              onSubmit={goToResults}
            />
          </div>

          <div className="identify__results" ref={results}>
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            {query.trim().length < 2 ? (
              <Empty>Type at least two letters to search the metadata providers.</Empty>
            ) : null}
            {searching && !matches ? <DelayedSpinner label="Searching metadata providers…" /> : null}
            {showEmpty ? (
              <Empty>
                Nothing matches “{query.trim()}”. Try the title without its year, or check that the
                library has a metadata provider enabled.
              </Empty>
            ) : null}
            {matches?.map((match) => {
              const busy = applying === match.key
              const current = isCurrentMatch(match, target.providerIds)
              return (
                <button
                  key={match.key}
                  type="button"
                  className="identify__match"
                  data-focus
                  tabIndex={-1}
                  disabled={Boolean(applying)}
                  onClick={() => void choose(match)}
                >
                  {match.image ? (
                    <img className="identify__art" src={match.image} alt="" loading="lazy" />
                  ) : (
                    <span className="identify__art identify__art--empty" aria-hidden />
                  )}
                  <span className="identify__copy">
                    <span className="identify__name">
                      {match.name}
                      {match.year ? ` (${match.year})` : ''}
                    </span>
                    <span className="identify__meta">
                      {[match.provider ?? 'Metadata provider', busy ? 'Applying…' : null, current ? 'Current match' : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {match.overview ? (
                      <span className="identify__overview">{match.overview}</span>
                    ) : null}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="dialog__actions" data-focus-row>
          <button
            type="button"
            className="button button--ghost"
            data-focus
            tabIndex={-1}
            onClick={onClose}
            disabled={Boolean(applying)}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
