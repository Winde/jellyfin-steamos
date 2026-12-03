import { shortDate } from '@shared/day'

export { shortDate }

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

export function runtimeLabel(minutes: number | null | undefined): string | null {
  if (!minutes || minutes < 1) return null
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours > 0) return rest ? `${hours}h ${rest}m` : `${hours}h`
  return `${rest}m`
}

export function progressLabel(progress: number | undefined): string | null {
  if (!progress || progress <= 0.01) return null
  return `${Math.round(progress * 100)}%`
}

export function isFutureDate(value: string | null | undefined): boolean {
  if (!value) return false
  const time = new Date(value).getTime()
  return Number.isFinite(time) && time > Date.now()
}

/**
 * A virtual episode has no file. Its air date separates an already released
 * episode we are missing from one that has not aired yet.
 */
export function episodeAvailabilityLabel(
  premiereDate: string | null | undefined,
  available: boolean | undefined
): string | null {
  if (available !== false) return null
  const date = shortDate(premiereDate)
  if (isFutureDate(premiereDate)) return date ? `Airs ${date}` : 'Upcoming'
  return date ? `Missing - Air Date ${date}` : 'Missing'
}
