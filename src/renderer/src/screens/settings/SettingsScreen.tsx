import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LibraryView, SessionInfo, Settings, UpdateInfo } from '@shared/types'
import { DelayedSpinner, ErrorNote } from '../../components/ui'
import { errorMessage } from '../../lib/errors'
import { useAsync } from '../../lib/useAsync'
import { focusFirst, setFocused } from '../../nav/focus'
import { SettingsDetail } from './SettingsDetail'
import { SettingsMaster, type SettingsMasterItem } from './SettingsMaster'
import { useSettingsEditor } from './useSettingsEditor'
import { AccountSection } from './sections/AccountSection'
import { AboutSection } from './sections/AboutSection'
import { CalendarSection } from './sections/CalendarSection'
import { DataSection } from './sections/DataSection'
import { HomeSection } from './sections/HomeSection'
import { LanguagesSection } from './sections/LanguagesSection'
import { PlaybackSection } from './sections/PlaybackSection'
import { ServerSection } from './sections/ServerSection'
import {
  accountSummary,
  aboutSummary,
  backupSummary,
  calendarSummary,
  homeSummary,
  languagesSummary,
  playbackSummary,
  serverSummary
} from './summaries'
import {
  isSettingsSection,
  visibleSections,
  type SettingsSection,
  type SettingsSectionMeta
} from './types'

export interface SettingsScreenProps {
  session: SessionInfo
  version: string | null
  initialSection?: SettingsSection
  knownUpdate: UpdateInfo | null
  refreshingContent?: boolean
  onRefreshContent?: () => void
  onSettingsChanged?: (settings: Settings) => void
  onDataChanged?: () => void
  onSectionChange?: (section: SettingsSection) => void
  onLicences: () => void
  onSignOut: () => void
  onSwitchUser?: () => void
  onAccountChanged?: (session: SessionInfo) => void
}

function summaryFor(
  section: SettingsSection,
  settings: Settings,
  session: SessionInfo,
  libraries: LibraryView[] | null,
  isAdministrator: boolean,
  version: string | null,
  updateAvailable: boolean
): string {
  switch (section) {
    case 'playback':
      return playbackSummary(settings)
    case 'languages':
      return languagesSummary(settings)
    case 'home':
      return homeSummary(settings, libraries)
    case 'calendar':
      return calendarSummary(settings)
    case 'account':
      return accountSummary(session)
    case 'data':
      return backupSummary()
    case 'server':
      return serverSummary(isAdministrator)
    case 'about':
      return aboutSummary(version, updateAvailable)
  }
}

export function SettingsScreen({
  session,
  version,
  initialSection,
  knownUpdate,
  refreshingContent = false,
  onRefreshContent,
  onSettingsChanged,
  onDataChanged,
  onSectionChange,
  onLicences,
  onSignOut,
  onSwitchUser,
  onAccountChanged
}: SettingsScreenProps): React.JSX.Element {
  const editor = useSettingsEditor(onSettingsChanged)
  const libraries = useAsync(() => window.jellyfin.catalog.browse(), [])
  const root = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pendingEnter = useRef(false)
  const isAdmin = session.user?.isAdministrator === true
  const sections = useMemo(() => visibleSections(), [])
  const fallbackSection = sections[0]?.id ?? 'playback'
  const requested = isSettingsSection(initialSection) ? initialSection : fallbackSection
  const [active, setActive] = useState<SettingsSection>(
    sections.some((section) => section.id === requested) ? requested : fallbackSection
  )
  const current = editor.settings
  const update = (next: Partial<Settings>): void => {
    void editor.update(next)
  }

  // A route-driven change (the account chip, for example) selects its section.
  // A later admin-status refresh must not pull the viewer back to the route's
  // original section while they are browsing elsewhere.
  useEffect(() => {
    if (!isSettingsSection(initialSection)) return
    setActive(initialSection)
  }, [initialSection])

  useEffect(() => {
    if (!sections.some((section) => section.id === active)) setActive(fallbackSection)
  }, [sections, active, fallbackSection])

  useEffect(() => {
    onSectionChange?.(active)
  }, [active, onSectionChange])

  useLayoutEffect(() => {
    if (!root.current) return
    const target = root.current.querySelector<HTMLElement>(
      '.settings-master__item[data-active="true"]'
    )
    if (target) setFocused(target)
  }, [])

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [active])

  useLayoutEffect(() => {
    if (!pendingEnter.current) return
    pendingEnter.current = false
    const detail = root.current?.querySelector<HTMLElement>('[data-settings-detail]')
    if (detail) focusFirst(undefined, detail)
  }, [active])

  const selectSection = (section: SettingsSection): void => {
    setActive(section)
  }

  const enterSection = (section: SettingsSection): void => {
    if (section !== active) {
      pendingEnter.current = true
      setActive(section)
      return
    }
    const detail = root.current?.querySelector<HTMLElement>('[data-settings-detail]')
    if (detail) focusFirst(undefined, detail)
  }

  const meta: SettingsSectionMeta =
    sections.find((section) => section.id === active) ?? sections[0]
  const items: SettingsMasterItem[] = sections.map((section) => ({
    id: section.id,
    label: section.label,
    summary: current
      ? summaryFor(
          section.id,
          current,
          session,
          libraries.data?.libraries ?? null,
          isAdmin,
          version,
          knownUpdate?.available === true
        )
      : 'Loading…'
  }))

  const section = ((): React.JSX.Element | null => {
    if (!current) return null
    switch (active) {
      case 'playback':
        return <PlaybackSection settings={current} update={update} />
      case 'languages':
        return <LanguagesSection settings={current} update={update} />
      case 'home':
        return (
          <HomeSection
            settings={current}
            update={update}
            libraries={libraries.data?.libraries ?? []}
            librariesLoading={libraries.loading}
            librariesError={libraries.error ? errorMessage(libraries.error) : null}
            onDataChanged={onDataChanged}
          />
        )
      case 'account':
        return (
          <AccountSection
            session={session}
            onSignOut={onSignOut}
            onSwitchUser={onSwitchUser}
            onSessionChanged={onAccountChanged}
          />
        )
      case 'calendar':
        return <CalendarSection settings={current} update={update} />
      case 'data':
        return <DataSection onImported={() => void editor.reload()} />
      case 'server':
        return (
          <ServerSection
            session={session}
            refreshingContent={refreshingContent}
            onRefreshContent={onRefreshContent}
          />
        )
      case 'about':
        return <AboutSection version={version} onLicences={onLicences} />
      default:
        return null
    }
  })()

  return (
    <div className="screen screen--split" ref={root}>
      <header className="browse__head">
        <h1 className="browse__title">Settings</h1>
        <p className="browse__sub">
          {session.user
            ? `${session.user.name} · ${session.server?.name ?? 'No server'}`
            : 'Jellyfin TV'}
        </p>
      </header>
      <div className="settings-layout">
        <SettingsMaster
          items={items}
          active={active}
          onSelect={selectSection}
          onEnter={enterSection}
        />
        <SettingsDetail
          section={meta}
          status={editor.status}
          saveError={editor.saveError}
          scrollRef={scrollRef}
        >
          {section}
          {!current && !editor.loadError ? (
            <DelayedSpinner label="Loading settings" />
          ) : null}
          {!current && editor.loadError ? (
            <ErrorNote>{errorMessage(editor.loadError)}</ErrorNote>
          ) : null}
        </SettingsDetail>
      </div>
    </div>
  )
}
