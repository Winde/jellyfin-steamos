import type { StoppedItem } from './types'

export const MAX_STOPPED_ITEMS = 500

/**
 * Normalize the local "stopped" list. Shared by the on-disk store and the
 * backup importer so an old exported list is accepted unchanged.
 */
export function normalizeStoppedItems(value: unknown): StoppedItem[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const stopped: StoppedItem[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { id, kind, title, stoppedAt } = item as Partial<StoppedItem>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    const when = typeof stoppedAt === 'number' && Number.isFinite(stoppedAt) ? stoppedAt : 0
    stopped.push({
      id,
      // Files written before movies were stoppable only held series.
      kind: kind === 'movie' ? 'movie' : 'series',
      title: typeof title === 'string' && title.trim() ? title.trim() : 'TV series',
      stoppedAt: when
    })
  }
  stopped.sort((a, b) => b.stoppedAt - a.stoppedAt)
  return stopped.slice(0, MAX_STOPPED_ITEMS)
}
