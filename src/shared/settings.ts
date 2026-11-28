import type { HomeRowShape, HdrMode, PlayerEngine, SubtitleLanguagePreference } from './types'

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

export const DEFAULT_HOME_ROW_SHAPES: Record<string, HomeRowShape> = {
  continue: 'landscape',
  nextup: 'landscape',
  'latest-movies': 'poster',
  'latest-episodes': 'landscape',
  favourites: 'poster'
}

export function normalizeHomeRowShapes(value: unknown): Record<string, HomeRowShape> {
  if (!value || typeof value !== 'object') return {}
  const shapes: Record<string, HomeRowShape> = {}
  for (const [id, shape] of Object.entries(value as Record<string, unknown>)) {
    if (id === 'media' || !Object.hasOwn(HOME_ROW_LABELS, id)) continue
    if (shape === 'poster' || shape === 'landscape') shapes[id] = shape
  }
  return shapes
}

/**
 * Jellyfin takes a bitrate cap, not a literal infinity. A gigabit is above any
 * home stream, so the UI can offer "No limit" without making the value nullable.
 */
export const UNLIMITED_BITRATE = 1_000_000_000

export const BITRATE_OPTIONS = [
  { value: 4_000_000, label: '4 Mbps' },
  { value: 8_000_000, label: '8 Mbps' },
  { value: 12_000_000, label: '12 Mbps' },
  { value: 20_000_000, label: '20 Mbps' },
  { value: 40_000_000, label: '40 Mbps' },
  { value: 80_000_000, label: '80 Mbps' },
  { value: 120_000_000, label: '120 Mbps' },
  { value: UNLIMITED_BITRATE, label: 'No limit' }
] as const

/** Languages shown in Settings. Stored codes are the short ISO forms. */
export const COMMON_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ru', label: 'Russian' },
  { code: 'nl', label: 'Dutch' },
  { code: 'pl', label: 'Polish' },
  { code: 'tr', label: 'Turkish' },
  { code: 'sv', label: 'Swedish' },
  { code: 'no', label: 'Norwegian' },
  { code: 'da', label: 'Danish' },
  { code: 'fi', label: 'Finnish' },
  { code: 'cs', label: 'Czech' },
  { code: 'el', label: 'Greek' },
  { code: 'he', label: 'Hebrew' },
  { code: 'ar', label: 'Arabic' },
  { code: 'hi', label: 'Hindi' },
  { code: 'th', label: 'Thai' },
  { code: 'uk', label: 'Ukrainian' },
  { code: 'ro', label: 'Romanian' },
  { code: 'hu', label: 'Hungarian' },
  { code: 'bg', label: 'Bulgarian' },
  { code: 'ca', label: 'Catalan' },
  { code: 'gl', label: 'Galician' },
  { code: 'eu', label: 'Basque' },
  { code: 'is', label: 'Icelandic' },
  { code: 'ga', label: 'Irish' },
  { code: 'mt', label: 'Maltese' },
  { code: 'hr', label: 'Croatian' },
  { code: 'sr', label: 'Serbian' },
  { code: 'sk', label: 'Slovak' },
  { code: 'sl', label: 'Slovenian' },
  { code: 'lt', label: 'Lithuanian' },
  { code: 'lv', label: 'Latvian' },
  { code: 'et', label: 'Estonian' },
  { code: 'fa', label: 'Persian' },
  { code: 'id', label: 'Indonesian' },
  { code: 'vi', label: 'Vietnamese' },
  { code: 'ms', label: 'Malay' },
  { code: 'tl', label: 'Filipino' },
  { code: 'bn', label: 'Bengali' },
  { code: 'ur', label: 'Urdu' }
]

export function languageLabel(code: string): string {
  const known = COMMON_LANGUAGES.find((language) => language.code === code)
  return known ? `${known.label} (${known.code})` : code.toUpperCase()
}

/** ISO 639-2 and common alternate codes mapped to the short Settings form. */
const LANGUAGE_ALIASES: Record<string, string> = {
  eng: 'en',
  spa: 'es',
  fra: 'fr',
  fre: 'fr',
  deu: 'de',
  ger: 'de',
  ita: 'it',
  por: 'pt',
  jpn: 'ja',
  kor: 'ko',
  zho: 'zh',
  chi: 'zh',
  rus: 'ru',
  nld: 'nl',
  dut: 'nl',
  pol: 'pl',
  tur: 'tr',
  swe: 'sv',
  nor: 'no',
  dan: 'da',
  fin: 'fi',
  ces: 'cs',
  cze: 'cs',
  ell: 'el',
  gre: 'el',
  heb: 'he',
  iw: 'he',
  ara: 'ar',
  hin: 'hi',
  tha: 'th',
  ukr: 'uk',
  ron: 'ro',
  rum: 'ro',
  hun: 'hu',
  bul: 'bg',
  cat: 'ca',
  glg: 'gl',
  eus: 'eu',
  baq: 'eu',
  isl: 'is',
  ice: 'is',
  gle: 'ga',
  mlt: 'mt',
  hrv: 'hr',
  srp: 'sr',
  slk: 'sk',
  slo: 'sk',
  slv: 'sl',
  lit: 'lt',
  lav: 'lv',
  est: 'et',
  fas: 'fa',
  per: 'fa',
  ind: 'id',
  vie: 'vi',
  msa: 'ms',
  may: 'ms',
  tgl: 'tl',
  fil: 'tl',
  ben: 'bn',
  urd: 'ur'
}

/** Accepts a short code, a regional code, a 639-2 code or an English name. */
export function normalizeLanguageCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim().toLowerCase().replace(/_/g, '-')
  if (!text) return null
  const byName = COMMON_LANGUAGES.find((language) => language.label.toLowerCase() === text)
  if (byName) return byName.code
  const primary = text.split('-')[0]
  const alias = LANGUAGE_ALIASES[primary]
  if (alias) return alias
  if (!/^[a-z]{2,3}$/.test(primary)) return null
  return primary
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

/** Shelves that hide cards already marked watched. */
export function normalizeHideWatchedRows(value: unknown): string[] {
  return normalizeHiddenRows(value)
}

/**
 * HDR mode. Existing settings stored a boolean; keep the choice (including
 * `false` -> off) while new files use the explicit three-state value.
 */
export function normalizeHdrMode(value: unknown, legacyEnabled?: unknown): HdrMode {
  if (value === 'auto' || value === 'force' || value === 'off') return value
  if (legacyEnabled === false) return 'off'
  return 'auto'
}

export function normalizePlayerEngine(value: unknown): PlayerEngine {
  return value === 'mpv' ? 'mpv' : 'web'
}

/**
 * Ordered audio languages. The first matching track wins. The old single-value
 * field is migrated so an existing settings file keeps its choice.
 */
export function normalizeLanguagePreferences(value: unknown, legacy?: unknown): string[] {
  const source = Array.isArray(value) ? value : legacy != null ? [legacy] : []
  const languages: string[] = []
  for (const item of source) {
    const raw =
      typeof item === 'string'
        ? item
        : item && typeof item === 'object' && 'language' in item
          ? (item as { language?: unknown }).language
          : null
    const code = normalizeLanguageCode(raw)
    if (code && !languages.includes(code)) languages.push(code)
  }
  return languages
}

/**
 * Ordered subtitle languages, each with its own "on by default" flag. A string
 * (the old single-value field) means that language was enabled.
 */
export function normalizeSubtitlePreferences(
  value: unknown,
  legacy?: unknown
): SubtitleLanguagePreference[] {
  const source = Array.isArray(value) ? value : legacy != null ? [legacy] : []
  const preferences: SubtitleLanguagePreference[] = []
  for (const item of source) {
    const object =
      typeof item === 'string'
        ? { language: item, show: true }
        : item && typeof item === 'object'
          ? (item as { language?: unknown; show?: unknown })
          : null
    const code = normalizeLanguageCode(object?.language)
    if (!code) continue
    const show = object?.show !== false
    const existing = preferences.find((preference) => preference.language === code)
    if (existing) {
      // A duplicate later in the list can only turn the language on.
      if (show) existing.show = true
      continue
    }
    preferences.push({ language: code, show })
  }
  return preferences
}
