/** The settings destinations. Server is hidden for non-administrators. */
export type SettingsSection =
  | 'playback'
  | 'languages'
  | 'home'
  | 'calendar'
  | 'account'
  | 'server'
  | 'data'
  | 'about'

export interface SettingsSectionMeta {
  id: SettingsSection
  label: string
  description: string
  scope: string
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    id: 'playback',
    label: 'Playback',
    description: 'How video starts and continues on this TV.',
    scope: 'This device'
  },
  {
    id: 'languages',
    label: 'Languages',
    description: 'Which audio and subtitle tracks are chosen.',
    scope: 'This device'
  },
  {
    id: 'home',
    label: 'Home & menus',
    description: 'What Home shows, and which libraries get a rail entry.',
    scope: 'This device'
  },
  {
    id: 'calendar',
    label: 'Calendar',
    description: 'Release calendar, sources and defaults.',
    scope: 'This device'
  },
  {
    id: 'account',
    label: 'Account',
    description: 'The signed-in user, server and session.',
    scope: 'This account'
  },
  {
    id: 'data',
    label: 'Backup',
    description: 'Export or restore preferences and calendar lists kept on this device.',
    scope: 'This device and account'
  },
  {
    id: 'server',
    label: 'Server',
    description: 'Maintenance for every user of this Jellyfin server.',
    scope: 'Server-wide'
  },
  {
    id: 'about',
    label: 'About',
    description: 'Version, updates and licences.',
    scope: 'This app'
  }
]

export function visibleSections(isAdministrator: boolean): SettingsSectionMeta[] {
  return SETTINGS_SECTIONS.filter((section) => section.id !== 'server' || isAdministrator)
}

export function isSettingsSection(value: string | undefined): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section.id === value)
}
