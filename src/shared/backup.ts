import type { CalendarHiddenEntry, CalendarInterest } from './calendar'
import {
  normalizeCalendarHiddenEntries,
  normalizeCalendarInterests
} from './calendar'
import { normalizeSettings } from './settings'
import { normalizeStoppedItems } from './stopped'
import type { Settings, StoppedItem } from './types'

/**
 * The exported backup format is a contract with every file already on a
 * viewer's disk. Never change the meaning of a field in a shipped version.
 * When the shape must change, add a new version and keep the parser for every
 * older one. `src/shared/__fixtures__/backup-v1.json` and its test are frozen:
 * do not edit them to match new code.
 */
export const BACKUP_FORMAT = 'jellyfin-tv-backup'
export const BACKUP_VERSION = 1

export const BACKUP_SECTIONS = [
  'settings',
  'calendarInterests',
  'calendarHidden',
  'stopped'
] as const
export type BackupSection = (typeof BACKUP_SECTIONS)[number]

export const BACKUP_SECTION_LABELS: Record<BackupSection, string> = {
  settings: 'Settings',
  calendarInterests: 'Calendar interests',
  calendarHidden: 'Hidden calendar titles',
  stopped: 'Stopped shows and films'
}

export const BACKUP_SECTION_HINTS: Record<BackupSection, string> = {
  settings: 'Playback, languages, Home layout and calendar preferences on this device.',
  calendarInterests: 'Titles you added to the calendar to keep on Home.',
  calendarHidden: 'Titles hidden from this account’s calendar.',
  stopped: 'Shows and films you stopped watching on this account.'
}

export interface BackupAccount {
  serverId: string
  serverName: string
  userId: string
  userName: string
}

export interface BackupData {
  settings?: Settings
  calendarInterests?: CalendarInterest[]
  calendarHidden?: CalendarHiddenEntry[]
  stopped?: StoppedItem[]
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string | null
  appVersion: string | null
  account: BackupAccount | null
  data: BackupData
}

export interface BackupSectionInfo {
  id: BackupSection
  count: number
}

export interface BackupPreview {
  path: string
  version: number
  exportedAt: string | null
  appVersion: string | null
  account: BackupAccount | null
  /** False only when both sides name an account and they differ. */
  sameAccount: boolean
  sections: BackupSectionInfo[]
}

export interface BackupExportResult {
  canceled: boolean
  path: string | null
  sections: BackupSectionInfo[]
}

export interface BackupOpenResult {
  canceled: boolean
  preview: BackupPreview | null
}

export interface BackupApplyResult {
  applied: BackupSection[]
  skipped: BackupSection[]
}

export class BackupFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupFormatError'
  }
}

export function isBackupSection(value: unknown): value is BackupSection {
  return BACKUP_SECTIONS.includes(value as BackupSection)
}

export function sectionsInBackup(backup: BackupFile): BackupSection[] {
  return BACKUP_SECTIONS.filter((section) => backup.data[section] !== undefined)
}

export function backupSectionInfo(backup: BackupFile): BackupSectionInfo[] {
  return sectionsInBackup(backup).map((id) => ({ id, count: backupSectionCount(backup, id) }))
}

function backupSectionCount(backup: BackupFile, section: BackupSection): number {
  if (section === 'settings') return backup.data.settings ? 1 : 0
  return backup.data[section]?.length ?? 0
}

function readAccount(value: unknown): BackupAccount | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Partial<Record<keyof BackupAccount, unknown>>
  if (
    typeof raw.serverId !== 'string' ||
    typeof raw.serverName !== 'string' ||
    typeof raw.userId !== 'string' ||
    typeof raw.userName !== 'string'
  ) {
    return null
  }
  return {
    serverId: raw.serverId,
    serverName: raw.serverName,
    userId: raw.userId,
    userName: raw.userName
  }
}

function readData(value: unknown): BackupData {
  if (!value || typeof value !== 'object') return {}
  const raw = value as Record<string, unknown>
  const data: BackupData = {}
  if (raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)) {
    data.settings = normalizeSettings(raw.settings)
  }
  if (Array.isArray(raw.calendarInterests)) {
    data.calendarInterests = normalizeCalendarInterests(raw.calendarInterests)
  }
  if (Array.isArray(raw.calendarHidden)) {
    data.calendarHidden = normalizeCalendarHiddenEntries(raw.calendarHidden)
  }
  if (Array.isArray(raw.stopped)) {
    data.stopped = normalizeStoppedItems(raw.stopped)
  }
  return data
}

function parseV1(raw: Record<string, unknown>): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: 1,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : null,
    appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : null,
    account: readAccount(raw.account),
    data: readData(raw.data)
  }
}

/**
 * Parse any backup ever exported. Unknown sections and fields are ignored, so a
 * newer file still restores what this build understands. A newer version is
 * refused rather than guessed at.
 */
export function parseBackup(value: unknown): BackupFile {
  if (!value || typeof value !== 'object') {
    throw new BackupFormatError('This file is not a Jellyfin TV backup.')
  }
  const raw = value as Record<string, unknown>
  if (raw.format !== BACKUP_FORMAT) {
    throw new BackupFormatError('This file is not a Jellyfin TV backup.')
  }
  const version = raw.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new BackupFormatError('This backup has no valid format version.')
  }
  if (version > BACKUP_VERSION) {
    throw new BackupFormatError(
      `This backup was created by a newer version of Jellyfin TV (format ${version}).`
    )
  }
  switch (version) {
    case 1:
      return parseV1(raw)
    default:
      throw new BackupFormatError(`This version of Jellyfin TV cannot read backup format ${version}.`)
  }
}
