import type { Row } from '@shared/types'

/**
 * Apply the Manage Home choices: remove hidden shelves, then remove watched
 * cards from shelves configured to hide them. A shelf left empty disappears.
 * The calendar's day strip has no media cards, so it is kept by its days.
 */
export function filterHomeRows(
  rows: readonly Row[],
  hiddenIds: readonly string[],
  hideWatchedIds: readonly string[]
): Row[] {
  const hidden = new Set(hiddenIds)
  const hideWatched = new Set(hideWatchedIds)
  return rows
    .filter((row) => !hidden.has(row.id))
    .map((row) =>
      row.template === 'day-strip' || !hideWatched.has(row.id)
        ? row
        : { ...row, items: row.items.filter((item) => !item.watched) }
    )
    .filter((row) => row.items.length > 0 || (row.days?.length ?? 0) > 0)
}
