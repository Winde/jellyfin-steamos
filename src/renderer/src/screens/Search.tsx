import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Card, SearchData } from '@shared/types'
import { focusFirst, setFocused } from '../nav/focus'
import { OnScreenKeyboard } from '../components/OnScreenKeyboard'
import { Row } from '../components/Row'
import { Empty } from '../components/ui'

const MAX_QUERY = 40

export function Search({ onOpen }: { onOpen: (card: Card) => void }): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchData | null>(null)
  const [loading, setLoading] = useState(false)
  const queryRef = useRef(query)
  queryRef.current = query
  const root = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    focusFirst('.keyboard .key')
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!root.current || root.current.offsetParent === null) return
      if (document.querySelector('.player')) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'Backspace') {
        if (!queryRef.current) return
        event.preventDefault()
        event.stopPropagation()
        setQuery((current) => current.slice(0, -1))
        return
      }
      if (event.key.length === 1 && /^[a-z0-9 ]$/i.test(event.key)) {
        event.preventDefault()
        event.stopPropagation()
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
      setResults(null)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(() => {
      window.jellyfin.catalog
        .search(trimmed)
        .then((data) => {
          if (!cancelled) setResults(data)
        })
        .catch(() => {
          if (!cancelled) setResults(null)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 220)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query])

  const submit = (): void => {
    const first = root.current?.querySelector<HTMLElement>('.search__results [data-focus]')
    if (first) setFocused(first)
  }

  const type = (char: string): void =>
    setQuery((current) => (current.length >= MAX_QUERY ? current : current + char.toLowerCase()))

  const empty =
    results && !loading && !results.movies.length && !results.series.length && !results.episodes.length && !results.collections.length

  return (
    <div className="screen screen--search" ref={root}>
      <header className="search__head">
        <h1 className="search__title">Search</h1>
        <div className="search__field">
          {query ? <span>{query}</span> : <span className="search__placeholder">Movies, series, episodes…</span>}
          <span className="search__caret" />
          <span className={`search__busy${loading ? ' is-visible' : ''}`} role="status">
            {loading ? <span className="spinner__ring spinner__ring--small" aria-hidden /> : null}
          </span>
        </div>
      </header>

      <div className="search__body">
        <div className="search__panel">
          <OnScreenKeyboard
            onChar={type}
            onBackspace={() => setQuery((current) => current.slice(0, -1))}
            onClear={() => setQuery('')}
            onSubmit={submit}
          />
        </div>
        <div className={`search__results${loading ? ' is-stale' : ''}`}>
          {empty ? <Empty>Nothing matches “{query.trim()}”.</Empty> : null}
          {!query.trim() ? <Empty>Type at least two letters to search your library.</Empty> : null}
          {results?.movies.length ? (
            <Row id="movies" title="Movies" shape="poster" items={results.movies} onSelect={onOpen} />
          ) : null}
          {results?.series.length ? (
            <Row id="series" title="Series" shape="poster" items={results.series} onSelect={onOpen} />
          ) : null}
          {results?.episodes.length ? (
            <Row id="episodes" title="Episodes" shape="landscape" items={results.episodes} onSelect={onOpen} />
          ) : null}
          {results?.collections.length ? (
            <Row id="collections" title="Collections" shape="poster" items={results.collections} onSelect={onOpen} />
          ) : null}
        </div>
      </div>
    </div>
  )
}
