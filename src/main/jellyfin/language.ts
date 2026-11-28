import type { SubtitleLanguagePreference } from '@shared/types'
import { normalizeLanguageCode } from '@shared/settings'

/** The fields a Jellyfin audio or subtitle stream needs for language matching. */
export interface TrackLanguage {
  Index?: number
  Language?: string
  Type?: string
}

/**
 * Jellyfin servers usually report ISO 639-2/B codes (`spa`, `eng`), while the
 * Settings screen offers the short forms (`es`, `en`). The shared normalizer
 * maps both, plus English names and regional variants, to one short code.
 */
export function canonicalLanguage(value: string | null | undefined): string | null {
  return normalizeLanguageCode(value)
}

export function languageMatches(
  trackLanguage: string | null | undefined,
  preferredLanguage: string
): boolean {
  const track = canonicalLanguage(trackLanguage)
  const preferred = canonicalLanguage(preferredLanguage)
  return Boolean(track && preferred && track === preferred)
}

/** The first track matching the highest-precedence language, or null. */
export function pickAudioTrack<T extends TrackLanguage>(
  tracks: readonly T[],
  preferred: readonly string[]
): T | null {
  for (const language of preferred) {
    const track = tracks.find(
      (candidate) =>
        candidate.Type === 'Audio' && languageMatches(candidate.Language, language)
    )
    if (track) return track
  }
  return null
}

/**
 * The first subtitle track for an enabled preferred language.
 *
 * An empty preference list means "let the server choose its default". A
 * non-empty list with no enabled match means "subtitles off": that is the
 * point of having preferences.
 */
export function pickSubtitleTrack<T extends TrackLanguage>(
  tracks: readonly T[],
  preferred: readonly SubtitleLanguagePreference[]
): T | null | undefined {
  if (!preferred.length) return undefined
  for (const preference of preferred) {
    if (!preference.show) continue
    const track = tracks.find(
      (candidate) =>
        candidate.Type === 'Subtitle' && languageMatches(candidate.Language, preference.language)
    )
    if (track) return track
  }
  return null
}
