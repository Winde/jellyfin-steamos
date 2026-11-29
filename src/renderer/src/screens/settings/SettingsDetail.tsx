import { ErrorNote } from '../../components/ui'
import type { SettingsSaveStatus } from './useSettingsEditor'
import type { SettingsSectionMeta } from './types'

const STATUS_LABEL: Record<SettingsSaveStatus, string> = {
  idle: '',
  saving: 'Saving…',
  saved: 'Saved',
  error: "Couldn't save"
}

export function SettingsDetail({
  section,
  status,
  saveError,
  scrollRef,
  children
}: {
  section: SettingsSectionMeta
  status: SettingsSaveStatus
  saveError: string | null
  scrollRef: React.RefObject<HTMLDivElement | null>
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section
      className="settings-detail"
      data-settings-detail
      data-focus-group="settings-detail"
      data-focus-return=".settings-master__item[data-active='true']"
      aria-labelledby="settings-detail-title"
    >
      <header className="settings-detail__head">
        <div className="settings-detail__heading">
          <h2 className="settings-detail__title" id="settings-detail-title">
            {section.label}
          </h2>
          <p className="settings-detail__description">{section.description}</p>
        </div>
        <div className="settings-detail__meta">
          <span className="settings-scope">{section.scope}</span>
          <span className="settings-status" role="status" aria-live="polite">
            {STATUS_LABEL[status]}
          </span>
        </div>
      </header>
      {saveError ? (
        <div className="settings-detail__error">
          <ErrorNote>{saveError}</ErrorNote>
        </div>
      ) : null}
      <div className="settings-detail__scroll" ref={scrollRef}>
        {children}
      </div>
    </section>
  )
}
