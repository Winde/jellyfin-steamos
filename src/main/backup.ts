import { readFileSync, writeFileSync } from 'node:fs'
import type { CalendarHiddenEntry, CalendarInterest } from '@shared/calendar'
import type {
  BackupAccount,
  BackupApplyResult,
  BackupData,
  BackupFile,
  BackupPreview,
  BackupSection
} from '@shared/backup'
import {
  BACKUP_FORMAT,
  BACKUP_SECTIONS,
  BACKUP_VERSION,
  BackupFormatError,
  backupSectionInfo,
  parseBackup,
  sectionsInBackup
} from '@shared/backup'
import type { Settings, StoppedItem } from '@shared/types'

/** Everything the backup reads and writes, without Electron or a dialog. */
export interface BackupTarget {
  settings: {
    get(): Settings
    set(next: Partial<Settings>): Settings
  }
  calendarHidden: {
    list(scope: string): CalendarHiddenEntry[]
    replace(scope: string, entries: CalendarHiddenEntry[]): CalendarHiddenEntry[]
  }
  calendarInterest: {
    list(scope: string): CalendarInterest[]
    replace(scope: string, entries: CalendarInterest[]): CalendarInterest[]
  }
  watching: {
    list(scope: string): StoppedItem[]
    replace(scope: string, entries: StoppedItem[]): StoppedItem[]
  }
  scope: () => string | null
  account: () => BackupAccount | null
  appVersion: () => string
}

function selectedSections(sections: readonly BackupSection[]): BackupSection[] {
  const wanted = new Set(sections)
  return BACKUP_SECTIONS.filter((section) => wanted.has(section))
}

export function createBackup(
  target: BackupTarget,
  sections: readonly BackupSection[],
  now: Date = new Date()
): BackupFile {
  const scope = target.scope()
  const data: BackupData = {}
  for (const section of selectedSections(sections)) {
    switch (section) {
      case 'settings':
        data.settings = target.settings.get()
        break
      case 'calendarInterests':
        data.calendarInterests = scope ? target.calendarInterest.list(scope) : []
        break
      case 'calendarHidden':
        data.calendarHidden = scope ? target.calendarHidden.list(scope) : []
        break
      case 'stopped':
        data.stopped = scope ? target.watching.list(scope) : []
        break
    }
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    appVersion: target.appVersion(),
    account: target.account(),
    data
  }
}

export function writeBackup(path: string, backup: BackupFile): void {
  writeFileSync(path, `${JSON.stringify(backup, null, 2)}\n`, { mode: 0o600 })
}

export function readBackup(path: string): BackupFile {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    throw new BackupFormatError('Could not read that file.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new BackupFormatError('This file is not valid JSON.')
  }
  return parseBackup(parsed)
}

function accountsMatch(a: BackupAccount | null, b: BackupAccount | null): boolean {
  if (!a || !b) return true
  return a.serverId === b.serverId && a.userId === b.userId
}

export function previewBackup(
  path: string,
  backup: BackupFile,
  currentAccount: BackupAccount | null
): BackupPreview {
  return {
    path,
    version: backup.version,
    exportedAt: backup.exportedAt,
    appVersion: backup.appVersion,
    account: backup.account,
    sameAccount: accountsMatch(backup.account, currentAccount),
    sections: backupSectionInfo(backup)
  }
}

/**
 * Apply the selected sections. The selected lists replace the current
 * account's lists; a section absent from the file is reported as skipped.
 */
export function applyBackup(
  target: BackupTarget,
  backup: BackupFile,
  sections: readonly BackupSection[]
): BackupApplyResult {
  const applied: BackupSection[] = []
  const skipped: BackupSection[] = []
  const scope = target.scope()
  const present = sectionsInBackup(backup)
  for (const section of selectedSections(sections)) {
    if (!present.includes(section)) {
      skipped.push(section)
      continue
    }
    if (section === 'settings') {
      target.settings.set(backup.data.settings ?? {})
      applied.push(section)
      continue
    }
    if (!scope) {
      skipped.push(section)
      continue
    }
    switch (section) {
      case 'calendarInterests':
        target.calendarInterest.replace(scope, backup.data.calendarInterests ?? [])
        break
      case 'calendarHidden':
        target.calendarHidden.replace(scope, backup.data.calendarHidden ?? [])
        break
      case 'stopped':
        target.watching.replace(scope, backup.data.stopped ?? [])
        break
    }
    applied.push(section)
  }
  return { applied, skipped }
}
