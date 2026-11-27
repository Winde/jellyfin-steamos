export const DEFAULT_HOME_ORDER = [
  'continue',
  'nextup',
  'media',
  'latest-movies',
  'latest-episodes',
  'favourites'
] as const

export const HOME_ROW_LABELS: Record<string, string> = {
  continue: 'Continue watching',
  nextup: 'Next up',
  media: 'My media',
  'latest-movies': 'Recently added movies',
  'latest-episodes': 'Recently added episodes',
  favourites: 'Favourites'
}

/** Keep known ids unique, then append any shelves a newer build added. */
export function normalizeHomeOrder(order: unknown): string[] {
  const known = Array.isArray(order)
    ? order.filter(
        (id): id is string => typeof id === 'string' && Object.hasOwn(HOME_ROW_LABELS, id)
      )
    : []
  const unique = [...new Set(known)]
  // A newer build can add a shelf. Put it next to its default neighbour instead
  // of dropping it at the bottom of a custom layout.
  for (let index = 0; index < DEFAULT_HOME_ORDER.length; index += 1) {
    const id = DEFAULT_HOME_ORDER[index]
    if (unique.includes(id)) continue
    let position = 0
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      const at = unique.indexOf(DEFAULT_HOME_ORDER[previous])
      if (at >= 0) {
        position = at + 1
        break
      }
    }
    unique.splice(position, 0, id)
  }
  return unique
}

export function normalizeHiddenRows(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && Object.hasOwn(HOME_ROW_LABELS, id)))]
}
