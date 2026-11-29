import type { SettingsSection } from './types'

export interface SettingsMasterItem {
  id: SettingsSection
  label: string
  summary: string
}

export function SettingsMaster({
  items,
  active,
  onSelect,
  onEnter
}: {
  items: SettingsMasterItem[]
  active: SettingsSection
  onSelect: (section: SettingsSection) => void
  onEnter: (section: SettingsSection) => void
}): React.JSX.Element {
  return (
    <nav
      className="settings-master"
      data-focus-group="settings-master"
      aria-label="Settings sections"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="settings-master__item"
          data-focus
          data-active={item.id === active ? 'true' : undefined}
          data-focus-enter="[data-settings-detail]"
          data-section={item.id}
          tabIndex={-1}
          aria-current={item.id === active ? 'true' : undefined}
          onFocus={() => onSelect(item.id)}
          onClick={() => onEnter(item.id)}
        >
          <span className="settings-master__label">{item.label}</span>
          <span className="settings-master__summary">{item.summary}</span>
        </button>
      ))}
    </nav>
  )
}
