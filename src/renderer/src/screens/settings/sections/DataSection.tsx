import { useState } from 'react'
import type { BackupPreview, BackupSection } from '@shared/backup'
import {
  BACKUP_SECTIONS,
  BACKUP_SECTION_HINTS,
  BACKUP_SECTION_LABELS
} from '@shared/backup'
import { ErrorNote } from '../../../components/ui'
import { errorMessage } from '../../../lib/errors'
import { SettingGroup, SettingRow } from '../primitives'

function whenLabel(value: string | null): string {
  if (!value) return 'Unknown'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function listLabels(sections: BackupSection[]): string {
  if (!sections.length) return 'nothing'
  return sections.map((section) => BACKUP_SECTION_LABELS[section].toLowerCase()).join(', ')
}

function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

export function DataSection({ onImported }: { onImported: () => void }): React.JSX.Element {
  const [exportSections, setExportSections] = useState<Set<BackupSection>>(
    () => new Set(BACKUP_SECTIONS)
  )
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [importSections, setImportSections] = useState<Set<BackupSection>>(() => new Set())
  const [busy, setBusy] = useState<'export' | 'open' | 'import' | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const toggle = (section: BackupSection, scope: 'export' | 'import'): void => {
    const update = scope === 'export' ? setExportSections : setImportSections
    update((current) => {
      const next = new Set(current)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      return next
    })
  }

  const runExport = async (): Promise<void> => {
    if (busy || !exportSections.size) return
    setBusy('export')
    setError(null)
    setNote(null)
    try {
      const result = await window.jellyfin.backup.export([...exportSections])
      if (result.canceled) return
      const included = result.sections
        .map((entry) => BACKUP_SECTION_LABELS[entry.id].toLowerCase())
        .join(', ')
      setNote(`Exported ${included} to ${result.path}.`)
    } catch (reason) {
      setError(errorMessage(reason, 'Could not export the backup.'))
    } finally {
      setBusy(null)
    }
  }

  const openBackup = async (): Promise<void> => {
    if (busy) return
    setBusy('open')
    setError(null)
    setNote(null)
    setPreview(null)
    setImportSections(new Set())
    try {
      const result = await window.jellyfin.backup.open()
      if (result.canceled || !result.preview) return
      setPreview(result.preview)
      setImportSections(new Set(result.preview.sections.map((entry) => entry.id)))
    } catch (reason) {
      setError(errorMessage(reason, 'Could not read that backup.'))
    } finally {
      setBusy(null)
    }
  }

  const runImport = async (): Promise<void> => {
    if (busy || !preview || !importSections.size) return
    setBusy('import')
    setError(null)
    setNote(null)
    try {
      const result = await window.jellyfin.backup.apply([...importSections])
      const applied = listLabels(result.applied)
      const skipped = result.skipped.length
        ? ` Skipped ${listLabels(result.skipped)} because it is not available for this account or not in the file.`
        : ''
      setNote(`Imported ${applied}.${skipped}`)
      setPreview(null)
      setImportSections(new Set())
      if (result.applied.length) onImported()
    } catch (reason) {
      setError(errorMessage(reason, 'Could not import the backup.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <SettingGroup title="Export">
        <p className="settings__hint">
          Writes one versioned JSON file with the data kept on this device. Passwords, tokens and
          caches are never included.
        </p>
        <div className="settings__order">
          {BACKUP_SECTIONS.map((section) => {
            const on = exportSections.has(section)
            return (
              <SettingRow key={section} label={BACKUP_SECTION_LABELS[section]}>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  data-active={on ? 'true' : undefined}
                  aria-pressed={on}
                  aria-label={`${on ? 'Exclude' : 'Include'} ${BACKUP_SECTION_LABELS[section]}`}
                  onClick={() => toggle(section, 'export')}
                >
                  {on ? 'On' : 'Off'}
                </button>
              </SettingRow>
            )
          })}
        </div>
        <p className="settings__hint">
          {BACKUP_SECTIONS.filter((section) => exportSections.has(section))
            .map((section) => BACKUP_SECTION_HINTS[section])
            .join(' ')}
        </p>
        <div className="button-row" data-focus-row>
          <button
            type="button"
            className="tab"
            data-focus
            tabIndex={-1}
            disabled={busy !== null || !exportSections.size}
            aria-busy={busy === 'export'}
            onClick={() => void runExport()}
          >
            {busy === 'export' ? 'Exporting…' : 'Export…'}
          </button>
        </div>
      </SettingGroup>

      <SettingGroup title="Import">
        <p className="settings__hint">
          Choose a previously exported file, then pick what to restore. Importing a section replaces
          that section for the signed-in account. The backup format never changes meaning, so files
          from older versions keep working.
        </p>
        <div className="button-row" data-focus-row>
          <button
            type="button"
            className="tab"
            data-focus
            tabIndex={-1}
            disabled={busy !== null}
            aria-busy={busy === 'open'}
            onClick={() => void openBackup()}
          >
            {busy === 'open' ? 'Choosing…' : 'Choose backup…'}
          </button>
        </div>

        {preview ? (
          <div className="settings__order">
            <div className="settings-row">
              <span className="settings-row__label">File</span>
              <span className="settings-row__value settings-row__value--path">{preview.path}</span>
            </div>
            <div className="settings-row">
              <span className="settings-row__label">Format</span>
              <span className="settings-row__value">
                Version {preview.version}
                {preview.appVersion ? ` · Jellyfin TV ${preview.appVersion}` : ''}
              </span>
            </div>
            <div className="settings-row">
              <span className="settings-row__label">Exported</span>
              <span className="settings-row__value">{whenLabel(preview.exportedAt)}</span>
            </div>
            {preview.account ? (
              <div className="settings-row">
                <span className="settings-row__label">Account</span>
                <span className="settings-row__value">
                  {preview.account.userName} · {preview.account.serverName}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {preview && preview.account && !preview.sameAccount ? (
          <p className="settings__hint">
            This file was exported from another account. Lists are restored to the signed-in
            account.
          </p>
        ) : null}

        {preview ? (
          preview.sections.length ? (
            <>
              <div className="settings__order">
                {preview.sections.map((entry) => {
                  const on = importSections.has(entry.id)
                  return (
                    <SettingRow
                      key={entry.id}
                      label={BACKUP_SECTION_LABELS[entry.id]}
                      state={
                        entry.id === 'settings'
                          ? 'Settings'
                          : countLabel(entry.count, 'entry', 'entries')
                      }
                    >
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        tabIndex={-1}
                        data-active={on ? 'true' : undefined}
                        aria-pressed={on}
                        aria-label={`${on ? 'Skip' : 'Restore'} ${BACKUP_SECTION_LABELS[entry.id]}`}
                        onClick={() => toggle(entry.id, 'import')}
                      >
                        {on ? 'On' : 'Off'}
                      </button>
                    </SettingRow>
                  )
                })}
              </div>
              <div className="button-row" data-focus-row>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  disabled={busy !== null || !importSections.size}
                  aria-busy={busy === 'import'}
                  onClick={() => void runImport()}
                >
                  {busy === 'import' ? 'Importing…' : 'Import selected'}
                </button>
              </div>
            </>
          ) : (
            <p className="settings__hint">This file has no recognised data.</p>
          )
        ) : (
          <p className="settings__hint">No file chosen.</p>
        )}
      </SettingGroup>

      {note ? (
        <p className="settings__hint" role="status">
          {note}
        </p>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  )
}
