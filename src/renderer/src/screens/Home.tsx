import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Card, HomeData } from '@shared/types'
import { useAsync } from '../lib/useAsync'
import { focusFirst } from '../nav/focus'
import { Row } from '../components/Row'
import { DayStripRow } from '../calendar/DayStripRow'
import { ScreenScroll } from '../components/ScreenScroll'
import { SkeletonRows } from '../components/Skeleton'
import { RefreshNote } from '../components/RefreshNote'
import { ErrorNote } from '../components/ui'
import { errorMessage } from '../lib/errors'

interface HomeProps {
  onOpen: (card: Card) => void
  onOpenCalendar?: (day: string) => void
  refreshKey?: number
  initial?: HomeData
}

export function Home({
  onOpen,
  onOpenCalendar,
  refreshKey = 0,
  initial
}: HomeProps): React.JSX.Element | null {
  const [retry, setRetry] = useState(0)
  const { data, error, loading, refreshing } = useAsync(
    () => window.jellyfin.catalog.home(),
    [refreshKey, retry],
    { keepData: true, initial }
  )
  const placed = useRef(false)

  useEffect(() => {
    const again = (): void => {
      setRetry((count) => count + 1)
    }
    const visible = (): void => {
      if (!document.hidden) again()
    }
    window.addEventListener('online', again)
    window.addEventListener('focus', again)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('online', again)
      window.removeEventListener('focus', again)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [])

  useLayoutEffect(() => {
    if (!data || placed.current) return
    placed.current = true
    focusFirst('.row__track [data-focus]')
  }, [data])

  if (loading && !data) {
    return (
      <div className="screen screen--split" aria-busy="true">
        <ScreenScroll>
          <SkeletonRows rows={3} tiles={6} />
        </ScreenScroll>
      </div>
    )
  }
  if (error && !data) return <div className="screen screen--center"><ErrorNote>{errorMessage(error)}</ErrorNote></div>
  if (!data) return null

  return (
    <div className="screen screen--split screen--home">
      <RefreshNote refreshing={refreshing} error={error} hasData />
      <ScreenScroll>
        <div className="rows">
          {data.rows.map((row) =>
            row.template === 'day-strip' ? (
              <DayStripRow
                key={row.id}
                row={row}
                onSelect={(day) => onOpenCalendar?.(day)}
              />
            ) : (
              <Row
                key={row.id}
                id={row.id}
                title={row.title}
                shape={row.shape}
                items={row.items}
                onSelect={onOpen}
              />
            )
          )}
          {!data.rows.length ? <p className="empty">This library has nothing to show yet.</p> : null}
        </div>
      </ScreenScroll>
    </div>
  )
}
