import {
  Calendar as CalendarIcon,
  Heart,
  Home,
  LogOut,
  Movie,
  Refresh,
  Search,
  Settings,
  Tv,
  ViewGrid
} from 'iconoir-react'
import type { LibraryView } from '@shared/types'

export type RailSection = 'home' | 'browse' | 'favourites' | 'calendar' | 'search' | 'settings'

interface NavRailProps {
  active: RailSection | null
  activeLibraryId?: string | null
  libraries?: LibraryView[]
  onHome: () => void
  onBrowse: () => void
  onFavourites: () => void
  onCalendar?: () => void
  calendarEnabled?: boolean
  onSearch: () => void
  onSettings: () => void
  onAccount?: () => void
  onLibrary?: (libraryId: string) => void
  onSignOut: () => void
  userName: string | null
  serverName: string | null
  version: string | null
  refreshingContent?: boolean
  onRefreshContent?: () => void
  updateAvailable?: boolean
}

export function NavRail({
  active,
  activeLibraryId = null,
  libraries = [],
  onHome,
  onBrowse,
  onFavourites,
  onCalendar,
  calendarEnabled = true,
  onSearch,
  onSettings,
  onAccount,
  onLibrary,
  onSignOut,
  userName,
  serverName,
  version,
  refreshingContent = false,
  onRefreshContent,
  updateAvailable = false
}: NavRailProps): React.JSX.Element {
  const item = (section: RailSection): string =>
    `rail__item${active === section ? ' is-active' : ''}`
  const libraryItem = (libraryId: string): string =>
    `rail__item${activeLibraryId === libraryId ? ' is-active' : ''}`
  return (
    <nav className="rail" aria-label="Main">
      <button
        type="button"
        className={item('home')}
        data-focus
        tabIndex={-1}
        title="Home"
        aria-current={active === 'home' ? 'page' : undefined}
        onClick={onHome}
      >
        <Home className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
        <span className="rail__label">Home</span>
      </button>
      <button
        type="button"
        className={item('browse')}
        data-focus
        tabIndex={-1}
        title="Browse"
        aria-current={active === 'browse' ? 'page' : undefined}
        onClick={onBrowse}
      >
        <ViewGrid className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
        <span className="rail__label">Browse</span>
      </button>
      <button
        type="button"
        className={item('favourites')}
        data-focus
        tabIndex={-1}
        title="Favourites"
        aria-current={active === 'favourites' ? 'page' : undefined}
        onClick={onFavourites}
      >
        <Heart className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
        <span className="rail__label">Favourites</span>
      </button>
      {calendarEnabled ? (
        <button
          type="button"
          className={item('calendar')}
          data-focus
          data-rail="calendar"
          tabIndex={-1}
          title="Calendar"
          aria-current={active === 'calendar' ? 'page' : undefined}
          onClick={onCalendar}
        >
          <CalendarIcon className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
          <span className="rail__label">Calendar</span>
        </button>
      ) : null}
      <button
        type="button"
        className={item('search')}
        data-focus
        tabIndex={-1}
        title="Search"
        aria-current={active === 'search' ? 'page' : undefined}
        onClick={onSearch}
      >
        <Search className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
        <span className="rail__label">Search</span>
      </button>

      {libraries.length ? (
        <div className="rail__libraries">
          <p className="rail__section-label">Libraries</p>
          {libraries.map((library) => (
            <button
              key={library.id}
              type="button"
              className={libraryItem(library.id)}
              data-focus
              tabIndex={-1}
              title={library.name}
              aria-current={activeLibraryId === library.id ? 'page' : undefined}
              onClick={() => onLibrary?.(library.id)}
            >
              {library.collectionType === 'movies' ? (
                <Movie className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
              ) : library.collectionType === 'tvshows' ? (
                <Tv className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
              ) : (
                <ViewGrid className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
              )}
              <span className="rail__label">{library.name}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="rail__footer">
        <div className="rail__divider" aria-hidden />
        <button
          type="button"
          className="rail__item"
          data-focus
          tabIndex={-1}
          title="Refresh content"
          disabled={refreshingContent}
          aria-busy={refreshingContent}
          onClick={onRefreshContent}
        >
          {refreshingContent ? (
            <span className="rail__spinner" aria-hidden />
          ) : (
            <Refresh
              className="rail__icon"
              width={20}
              height={20}
              strokeWidth={1.7}
              aria-hidden
            />
          )}
          <span className="rail__label">
            {refreshingContent ? 'Refreshing…' : 'Refresh content'}
          </span>
        </button>
        <button
          type="button"
          className={item('settings')}
          data-focus
          tabIndex={-1}
          title={updateAvailable ? 'Settings — update available' : 'Settings'}
          onClick={onSettings}
        >
          <Settings className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
          <span className="rail__label">Settings</span>
          {updateAvailable ? (
            <>
              <span className="rail__badge" aria-hidden />
              <span className="sr-only">Update available</span>
            </>
          ) : null}
        </button>
        <button
          type="button"
          className="rail__item"
          data-focus
          tabIndex={-1}
          title="Sign out"
          onClick={onSignOut}
        >
          <LogOut className="rail__icon" width={20} height={20} strokeWidth={1.7} aria-hidden />
          <span className="rail__label">Sign out</span>
        </button>
        <button
          type="button"
          className="rail__account"
          data-focus
          tabIndex={-1}
          title="Account settings"
          onClick={onAccount ?? onSettings}
        >
          <span className="rail__user">{userName ?? 'Not signed in'}</span>
          <span className="rail__server">{serverName ?? ''}</span>
        </button>
        <p className="rail__version">{version ? `v${version}` : ''}</p>
      </div>
    </nav>
  )
}
