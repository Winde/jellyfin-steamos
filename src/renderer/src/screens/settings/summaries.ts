import type { LibraryView, SessionInfo, Settings } from '@shared/types'
import {
  BITRATE_OPTIONS,
  languageLabel,
  normalizeHiddenRows,
  normalizeHomeOrder
} from '@shared/settings'

function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

export function bitrateLabel(value: number): string {
  return (
    BITRATE_OPTIONS.find((option) => option.value === value)?.label ??
    `${Math.round(value / 1_000_000)} Mbps`
  )
}

export function playbackSummary(settings: Settings): string {
  const engine = settings.playerEngine === 'mpv' ? 'Native' : 'Web'
  const hdr = settings.hdrMode === 'force' ? 'forced' : settings.hdrMode
  return `${bitrateLabel(settings.maxBitrate)} · ${engine} · HDR ${hdr}`
}

function shortLanguage(code: string): string {
  return languageLabel(code).replace(/\s*\([^)]*\)$/, '')
}

export function languagesSummary(settings: Settings): string {
  const audio = settings.preferredAudioLanguages[0]
  const audioLabel = audio ? `${shortLanguage(audio)} first` : 'Server audio'
  const subtitles = settings.preferredSubtitleLanguages.filter(
    (preference) => preference.show
  ).length
  const subtitleLabel = subtitles
    ? `${countLabel(subtitles, 'subtitle', 'subtitles')} on`
    : 'subtitles off'
  return `${audioLabel} · ${subtitleLabel}`
}

export function homeSummary(settings: Settings, libraries: LibraryView[] | null): string {
  const visible = normalizeHomeOrder(settings.homeOrder).filter(
    (id) => !normalizeHiddenRows(settings.hiddenHomeRows).includes(id)
  ).length
  const shelves = countLabel(visible, 'shelf', 'shelves')
  if (!libraries) return shelves
  const rail =
    settings.railLibraries === null
      ? libraries.length
      : libraries.filter((library) => settings.railLibraries?.includes(library.id)).length
  return `${shelves} · ${countLabel(rail, 'library', 'libraries')} in rail`
}

const CALENDAR_VIEW_LABELS: Record<Settings['calendar']['view'], string> = {
  all: 'All releases',
  premieres: 'New series',
  seasons: 'New seasons',
  movies: 'Movies'
}

export function calendarSummary(settings: Settings): string {
  const calendar = settings.calendar
  if (!calendar.enabled) return 'Off'
  const view = CALENDAR_VIEW_LABELS[calendar.view]
  const week = calendar.weekStart === 'sunday' ? 'Sunday' : 'Monday'
  return `${view} · ${week} start`
}

export function accountSummary(session: SessionInfo): string {
  const user = session.user?.name ?? 'Not signed in'
  const server = session.server?.name ?? 'No server'
  return `${user} · ${server}`
}

export function backupSummary(): string {
  return 'Versioned JSON export and import'
}

export function serverSummary(isAdministrator: boolean): string {
  return isAdministrator ? 'Refresh content · Administrator' : 'Refresh content'
}

function versionLabel(version: string | null): string {
  if (!version) return 'Version unknown'
  return version.startsWith('v') ? version : `v${version}`
}

export function aboutSummary(version: string | null, updateAvailable: boolean): string {
  const base = versionLabel(version)
  return updateAvailable ? `${base} · update available` : base
}
