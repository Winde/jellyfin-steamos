import { defaultCalendarSettings, normalizeCalendarSettings } from './calendar'
import type {
  HomeRowShape,
  HdrMode,
  PlayerEngine,
  Settings,
  SubtitleLanguagePreference,
  WatchingSortRule,
  WatchingSortRuleSetting
} from './types'

export const DEFAULT_HOME_ORDER = [
  'continue',
  'watching',
  'nextup',
  'upcoming',
  'media',
  'latest-movies',
  'latest-episodes',
  'favourites'
] as const

export const HOME_ROW_LABELS: Record<string, string> = {
  continue: 'Continue watching',
  watching: 'Your shows',
  nextup: 'Next up',
  upcoming: 'Upcoming',
  media: 'My media',
  'latest-movies': 'Recently added movies',
  'latest-episodes': 'Recently added episodes',
  favourites: 'Favourites'
}

export const DEFAULT_HOME_ROW_SHAPES: Record<string, HomeRowShape> = {
  continue: 'landscape',
  watching: 'poster',
  nextup: 'landscape',
  upcoming: 'poster',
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

/** Your shows ordering rules, displayed in this order until the viewer moves them. */
export const WATCHING_SORT_RULES: WatchingSortRule[] = [
  'pending',
  'lastPlayed',
  'inProgress',
  'airDate',
  'title'
]

export const WATCHING_SORT_LABELS: Record<WatchingSortRule, string> = {
  pending: 'Has an episode ready now',
  lastPlayed: 'Last watched episode',
  inProgress: 'Episode in progress',
  airDate: 'Next episode air date',
  title: 'Title'
}

export const WATCHING_SORT_HINTS: Record<WatchingSortRule, string> = {
  pending: 'Shows with a playable next episode come first.',
  lastPlayed: 'Most recently watched show first.',
  inProgress: 'Shows part-way through an episode come first.',
  airDate: 'Soonest next episode first; ready-now shows count as now.',
  title: 'Alphabetical order.'
}

/** Default precedence: something to watch now, then the most recently watched. */
export const DEFAULT_WATCHING_SORT: WatchingSortRuleSetting[] = [
  { rule: 'pending', enabled: true },
  { rule: 'lastPlayed', enabled: true },
  { rule: 'inProgress', enabled: false },
  { rule: 'airDate', enabled: false },
  { rule: 'title', enabled: false }
]

export function defaultWatchingSort(): WatchingSortRuleSetting[] {
  return DEFAULT_WATCHING_SORT.map((item) => ({ ...item }))
}

function isWatchingSortRule(value: unknown): value is WatchingSortRule {
  return WATCHING_SORT_RULES.includes(value as WatchingSortRule)
}

/**
 * Keep every known rule exactly once, preserving the stored order and enabled
 * flags. A build that adds a rule appends it disabled rather than changing the
 * viewer's precedence. An empty or malformed value falls back to the default.
 */
export function normalizeWatchingSort(value: unknown): WatchingSortRuleSetting[] {
  if (!Array.isArray(value) || value.length === 0) return defaultWatchingSort()
  const seen = new Set<WatchingSortRule>()
  const result: WatchingSortRuleSetting[] = []
  for (const item of value) {
    const rule =
      typeof item === 'string'
        ? item
        : item && typeof item === 'object'
          ? (item as { rule?: unknown }).rule
          : null
    if (!isWatchingSortRule(rule) || seen.has(rule)) continue
    const enabled =
      typeof item === 'string'
        ? true
        : (item as { enabled?: unknown }).enabled !== false
    seen.add(rule)
    result.push({ rule, enabled })
  }
  if (!result.length) return defaultWatchingSort()
  for (const rule of WATCHING_SORT_RULES) {
    if (!seen.has(rule)) result.push({ rule, enabled: false })
  }
  return result
}

/** The rule ids the sorter actually applies, in precedence order. */
export function activeWatchingSort(value: unknown): WatchingSortRule[] {
  return normalizeWatchingSort(value)
    .filter((item) => item.enabled)
    .map((item) => item.rule)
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

/** ISO 639-2/B codes Jellyfin's subtitle search expects, keyed by Settings code. */
const JELLYFIN_LANGUAGE_CODES: Record<string, string> = {
  en: 'eng',
  es: 'spa',
  fr: 'fra',
  de: 'deu',
  it: 'ita',
  pt: 'por',
  ja: 'jpn',
  ko: 'kor',
  zh: 'zho',
  ru: 'rus',
  nl: 'nld',
  pl: 'pol',
  tr: 'tur',
  sv: 'swe',
  no: 'nor',
  da: 'dan',
  fi: 'fin',
  cs: 'ces',
  el: 'ell',
  he: 'heb',
  ar: 'ara',
  hi: 'hin',
  th: 'tha',
  uk: 'ukr',
  ro: 'ron',
  hu: 'hun',
  bg: 'bul',
  ca: 'cat',
  gl: 'glg',
  eu: 'eus',
  is: 'isl',
  ga: 'gle',
  mt: 'mlt',
  hr: 'hrv',
  sr: 'srp',
  sk: 'slk',
  sl: 'slv',
  lt: 'lit',
  lv: 'lav',
  et: 'est',
  fa: 'fas',
  id: 'ind',
  vi: 'vie',
  ms: 'msa',
  tl: 'tgl',
  bn: 'ben',
  ur: 'urd'
}

/** The three-letter language Jellyfin's remote subtitle search takes. */
export function jellyfinLanguageCode(value: unknown): string {
  const normalized = normalizeLanguageCode(value)
  if (!normalized) return 'eng'
  return JELLYFIN_LANGUAGE_CODES[normalized] ?? normalized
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

export function defaultSettings(): Settings {
  return {
    maxBitrate: 120_000_000,
    autoplayNext: true,
    preferredAudioLanguages: [],
    preferredSubtitleLanguages: [],
    homeOrder: [...DEFAULT_HOME_ORDER],
    hiddenHomeRows: [],
    hideWatchedRows: [],
    homeRowShapes: {},
    watchingSort: defaultWatchingSort(),
    railLibraries: null,
    hdrMode: 'auto',
    playerEngine: 'web',
    calendar: defaultCalendarSettings()
  }
}

type StoredSettings = Partial<Settings> & {
  preferredAudioLanguage?: unknown
  preferredSubtitleLanguage?: unknown
  hdrEnabled?: unknown
}

/**
 * One normalizer for stored and imported settings. Every field is optional on
 * disk: a newer build adds defaults, and an older export keeps importing.
 */
export function normalizeSettings(value: unknown): Settings {
  const defaults = defaultSettings()
  if (!value || typeof value !== 'object') return defaults
  const raw = value as StoredSettings
  const maxBitrate =
    typeof raw.maxBitrate === 'number' && raw.maxBitrate >= 1_000_000
      ? raw.maxBitrate
      : defaults.maxBitrate
  return {
    maxBitrate,
    autoplayNext:
      typeof raw.autoplayNext === 'boolean' ? raw.autoplayNext : defaults.autoplayNext,
    preferredAudioLanguages: normalizeLanguagePreferences(
      raw.preferredAudioLanguages,
      raw.preferredAudioLanguage
    ),
    preferredSubtitleLanguages: normalizeSubtitlePreferences(
      raw.preferredSubtitleLanguages,
      raw.preferredSubtitleLanguage
    ),
    homeOrder: normalizeHomeOrder(raw.homeOrder),
    hiddenHomeRows: normalizeHiddenRows(raw.hiddenHomeRows),
    hideWatchedRows: normalizeHideWatchedRows(raw.hideWatchedRows),
    homeRowShapes: normalizeHomeRowShapes(raw.homeRowShapes),
    watchingSort: normalizeWatchingSort(raw.watchingSort),
    railLibraries: Array.isArray(raw.railLibraries)
      ? raw.railLibraries.filter((id): id is string => typeof id === 'string')
      : null,
    hdrMode: normalizeHdrMode(raw.hdrMode, raw.hdrEnabled),
    playerEngine: normalizePlayerEngine(raw.playerEngine),
    calendar: normalizeCalendarSettings(raw.calendar)
  }
}
