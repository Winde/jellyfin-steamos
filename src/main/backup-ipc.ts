import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import type { BackupSection } from '@shared/backup'
import {
  BACKUP_SECTIONS,
  backupSectionInfo,
  isBackupSection
} from '@shared/backup'
import type { BackupTarget } from './backup'
import {
  applyBackup,
  createBackup,
  previewBackup,
  readBackup,
  writeBackup
} from './backup'

interface PendingBackup {
  backup: ReturnType<typeof readBackup>
}

const pending = new Map<number, PendingBackup>()

function sectionsFrom(value: unknown): BackupSection[] {
  if (!Array.isArray(value)) return []
  const wanted = new Set(value.filter(isBackupSection))
  return BACKUP_SECTIONS.filter((section) => wanted.has(section))
}

function windowFor(event: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender)
}

export function registerBackupIpc(target: BackupTarget, onApplied: () => void): void {
  ipcMain.handle('backup:export', async (event, requested: unknown) => {
    const sections = sectionsFrom(requested)
    if (!sections.length) throw new Error('Choose at least one item to export.')
    const window = windowFor(event)
    const options = {
      title: 'Export Jellyfin TV data',
      defaultPath: join(
        app.getPath('downloads'),
        `jellyfin-tv-backup-${new Date().toISOString().slice(0, 10)}.json`
      ),
      filters: [{ name: 'Jellyfin TV backup', extensions: ['json'] }]
    }
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) {
      return { canceled: true, path: null, sections: [] }
    }
    const backup = createBackup(target, sections)
    writeBackup(result.filePath, backup)
    return {
      canceled: false,
      path: result.filePath,
      sections: backupSectionInfo(backup)
    }
  })

  ipcMain.handle('backup:open', async (event) => {
    const window = windowFor(event)
    const options: Electron.OpenDialogOptions = {
      title: 'Open a Jellyfin TV backup',
      properties: ['openFile'],
      filters: [{ name: 'Jellyfin TV backup', extensions: ['json'] }]
    }
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    const path = result.filePaths[0]
    if (result.canceled || !path) return { canceled: true, preview: null }
    pending.delete(event.sender.id)
    const backup = readBackup(path)
    pending.set(event.sender.id, { backup })
    return {
      canceled: false,
      preview: previewBackup(path, backup, target.account())
    }
  })

  ipcMain.handle('backup:apply', (event, requested: unknown) => {
    const open = pending.get(event.sender.id)
    if (!open) throw new Error('Choose a backup file first.')
    const sections = sectionsFrom(requested)
    if (!sections.length) throw new Error('Choose at least one item to import.')
    const result = applyBackup(target, open.backup, sections)
    pending.delete(event.sender.id)
    if (result.applied.length) onApplied()
    return result
  })
}
