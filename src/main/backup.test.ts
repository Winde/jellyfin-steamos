import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { CalendarHiddenEntry, CalendarInterest } from '@shared/calendar'
import type { BackupAccount, BackupFile, BackupSection } from '@shared/backup'
import { BACKUP_FORMAT } from '@shared/backup'
import { defaultSettings } from '@shared/settings'
import type { Settings, StoppedItem } from '@shared/types'
import {
  applyBackup,
  createBackup,
  previewBackup,
  readBackup,
  writeBackup,
  type BackupTarget
} from './backup'

const account: BackupAccount = {
  serverId: 's1',
  serverName: 'Jellyfin',
  userId: 'u1',
  userName: 'carlo'
}

function fakeTarget(): {
  target: BackupTarget
  lists: {
    settings: Settings
    calendarHidden: CalendarHiddenEntry[]
    calendarInterest: CalendarInterest[]
    watching: StoppedItem[]
  }
} {
  const lists = {
    settings: defaultSettings(),
    calendarHidden: [] as CalendarHiddenEntry[],
    calendarInterest: [] as CalendarInterest[],
    watching: [] as StoppedItem[]
  }
  return {
    lists,
    target: {
      settings: {
        get: () => lists.settings,
        set: (next) => {
          lists.settings = { ...lists.settings, ...next }
          return lists.settings
        }
      },
      calendarHidden: {
        list: () => lists.calendarHidden,
        replace: (_scope, entries) => {
          lists.calendarHidden = entries
          return entries
        }
      },
      calendarInterest: {
        list: () => lists.calendarInterest,
        replace: (_scope, entries) => {
          lists.calendarInterest = entries
          return entries
        }
      },
      watching: {
        list: () => lists.watching,
        replace: (_scope, entries) => {
          lists.watching = entries
          return entries
        }
      },
      scope: () => 's1:u1',
      account: () => account,
      appVersion: () => '1.2.0'
    }
  }
}

describe('backup files', () => {
  it('exports only the selected sections and records the account', () => {
    const { target } = fakeTarget()
    const backup = createBackup(
      target,
      ['calendarInterests', 'settings'],
      new Date('2026-12-02T18:30:00.000Z')
    )
    expect(backup).toMatchObject({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: '2026-12-02T18:30:00.000Z',
      appVersion: '1.2.0',
      account
    })
    expect(backup.data.settings).toBeDefined()
    expect(backup.data.calendarInterests).toEqual([])
    expect(backup.data.calendarHidden).toBeUndefined()
    expect(backup.data.stopped).toBeUndefined()
  })

  it('replaces only the selected sections on import', () => {
    const { target, lists } = fakeTarget()
    lists.calendarHidden = [{ id: 'old', title: 'Old' }]
    lists.calendarInterest = [{ id: 'old', title: 'Old' }]
    lists.watching = [{ id: 'old', kind: 'series', title: 'Old', stoppedAt: 1 }]

    const backup: BackupFile = {
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: null,
      appVersion: null,
      account: null,
      data: {
        settings: { ...defaultSettings(), autoplayNext: false },
        calendarInterests: [{ id: 'tmdb:1', title: 'New', ids: { tmdb: '1' } }],
        calendarHidden: [{ id: 'series-2', title: 'Hidden' }],
        stopped: [{ id: 'series-3', kind: 'series' as const, title: 'Stopped', stoppedAt: 10 }]
      }
    }

    const result = applyBackup(target, backup, ['calendarInterests', 'stopped'])
    expect(result).toEqual({
      applied: ['calendarInterests', 'stopped'],
      skipped: []
    })
    expect(lists.settings.autoplayNext).toBe(true)
    expect(lists.calendarInterest).toEqual([
      { id: 'tmdb:1', title: 'New', ids: { tmdb: '1' } }
    ])
    expect(lists.calendarHidden).toEqual([{ id: 'old', title: 'Old' }])
    expect(lists.watching).toEqual([
      { id: 'series-3', kind: 'series', title: 'Stopped', stoppedAt: 10 }
    ])
  })

  it('reports a selected section the file does not contain', () => {
    const { target } = fakeTarget()
    const backup: BackupFile = {
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: null,
      appVersion: null,
      account: null,
      data: { settings: defaultSettings() }
    }
    const sections: BackupSection[] = ['settings', 'calendarHidden']
    expect(applyBackup(target, backup, sections)).toEqual({
      applied: ['settings'],
      skipped: ['calendarHidden']
    })
  })

  it('skips account lists when nobody is signed in', () => {
    const { target } = fakeTarget()
    target.scope = () => null
    const backup: BackupFile = {
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: null,
      appVersion: null,
      account: null,
      data: { calendarHidden: [{ id: 'series-1', title: 'Hidden' }] }
    }
    expect(applyBackup(target, backup, ['calendarHidden'])).toEqual({
      applied: [],
      skipped: ['calendarHidden']
    })
  })

  it('describes the file for the import prompt', () => {
    const { target } = fakeTarget()
    const backup = createBackup(target, ['settings', 'calendarHidden'])
    const preview = previewBackup('C:\\backup.json', backup, {
      ...account,
      userId: 'someone-else'
    })
    expect(preview.sameAccount).toBe(false)
    expect(preview.sections).toEqual([
      { id: 'settings', count: 1 },
      { id: 'calendarHidden', count: 0 }
    ])
    expect(preview.path).toBe('C:\\backup.json')
  })
})

describe('backup file reading', () => {
  let directory = ''

  afterEach(() => {
    if (directory) rmSync(directory, { recursive: true, force: true })
  })

  it('reports invalid JSON with a readable message', () => {
    directory = mkdtempSync(join(tmpdir(), 'jellyfin-backup-'))
    const path = join(directory, 'broken.json')
    writeFileSync(path, '{not json')
    expect(() => readBackup(path)).toThrow('This file is not valid JSON.')
  })

  it('reads a written backup back', () => {
    directory = mkdtempSync(join(tmpdir(), 'jellyfin-backup-'))
    const path = join(directory, 'backup.json')
    const { target } = fakeTarget()
    const backup = createBackup(target, ['settings'], new Date('2026-12-02T00:00:00.000Z'))
    writeBackup(path, backup)
    expect(readBackup(path)).toEqual(backup)
  })
})
