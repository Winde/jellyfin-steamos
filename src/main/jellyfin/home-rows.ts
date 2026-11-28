import type { Row } from '@shared/types'

/**
 * Apply the Manage Home choices: remove hidden shelves, then remove watched
 * cards from shelves configured to hide them. A shelf left empty disappears.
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
      hideWatched.has(row.id)
        ? { ...row, items: row.items.filter((item) => !item.watched) }
        : row
    )
    .filter((row) => row.items.length > 0)
}
