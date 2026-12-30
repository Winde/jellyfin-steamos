# Changelog

## 2.7.0

- Browse has an **Unwatched only** filter for movie and series libraries,
  hiding movies already marked watched and shows with no unplayed episodes.

## 2.6.1

- Single-season series no longer show a separate **Mark season watched** button
  that duplicated **Mark series watched**. The season toggle appears only when
  the series has season tabs.

## 2.6.0

- Typing in the sign-in fields on SteamOS Game Mode no longer enters every
  character twice. Steam's GTK input module committed each key once on press and
  again on release; the app now drops that module before creating its window,
  leaving other input methods alone.
- Series pages offer **Mark series watched** / **Mark series unwatched** for the
  whole show and **Mark season watched** / **Mark season unwatched** for the
  selected season. Season pages have their own watched toggle too.

## 2.5.0

- **Search online…** in the native player now opens a centered modal matching
  the Web dialog: language chips, scrollable two-line results, and
  loading/empty/error/downloading states with footer hints.
- Changing the language re-runs the search; the mouse wheel scrolls the
  results; downloaded tracks are added and selected without restarting
  playback.
- Native subtitle menus use Jellyfin's labels and language metadata, so both
  engines show the same tracks with the same names.

## 2.4.1

- Embedded YouTube trailers now play in the packaged app. The renderer runs
  from a loopback HTTP origin so the player receives the Referer it requires;
  the old `file://` page sent none and showed error 153.
- The trailer dialog offers **Open on YouTube** as a fallback.

## 2.4.0

- **Watch trailer** on a calendar release or an Upcoming release opens the
  embedded YouTube player when a trailer exists.
- The lookup asks the Jellyfin library first, then TMDb when the optional key is
  set. A title with no trailer shows no action instead of an empty player.
- In-library pages offer the same action, so a calendar card that opens a
  series or episode keeps its trailer.

## 2.3.3

- **Search online…** now appears in the native mpv subtitle menu. The player
  sent permission and search data as JSON strings, which mpv handed back to the
  OSD wrapped in quotes, so the OSD discarded it. Capability, requests and
  results now cross the channel as native objects, with a fallback for the
  quoted form.
- Search, result selection and download work without restarting playback; the
  new track is added and selected immediately.

## 2.3.2

- **Search online…** now appears in the native mpv subtitle menu as soon as
  playback starts, using the signed-in account's permissions. The player no
  longer waits for the server's provider-list request before showing it, which
  could leave the entry hidden when that request was slow or stuck.
- The Web player already used the account answer, so both engines now agree.

## 2.3.1

- **Search online…** appears in the native mpv subtitle menu again for
  administrators. Jellyfin keeps `EnableSubtitleManagement` off for new admin
  accounts, so the player treated them as not allowed and hid the entry.
- A failed request for the server's subtitle providers no longer hides the
  search entry; the search itself reports the server problem.

## 2.3.0

- Missing episodes keep their release date on the card: **Missing - Air Date
  5 Dec** replaces the bare **Missing** badge.
- **Your shows** puts the air date on both waiting states, for example
  `Missing: S2E05 - Air Date 5 Dec` and `Upcoming: S3E01 - Airs 5 Dec`.

## 2.2.0

- **Search online** in the player's Subtitles menu finds subtitles from the
  providers installed on the Jellyfin server and downloads one without leaving
  playback.
- On the Web player, a downloaded text subtitle is added to the running stream
  and turned on immediately; image subtitles still reload for burn-in.
- The native mpv OSD has the same flow: **Search online…**, language cycling,
  provider results, and the downloaded track added with `sub-add`.
- The account policy and installed-provider check runs once at startup and is
  cached, so opening the menu or downloading does not repeat it.
- A missing provider, a restricted account and an empty result each get a
  distinct message.

## 2.1.0

- **Settings → User** is the signed-in account: profile picture, password,
  server and session. Switching users and signing out stay together in the
  Session group.
- **Choose image** uploads a PNG or JPEG as the account's profile picture.
  Jellyfin TV crops it to a square, resizes it, and shows it in Settings and
  the Switch user dialog; **Remove image** deletes it from the server.
- **Change password** uses the account's current password, or an empty one
  when the account has none. Jellyfin keeps this device signed in and signs
  out the account's other devices.
- The Switch user dialog shows the signed-in account's picture even when the
  server's public user list omits that account, and falls back to the initial
  only when no image is available.
- An administrator can still lock preference changes for an account; the
  server's refusal is shown instead of pretending the change worked.

## 2.0.0

- **Switch user** from the user chip in the left rail, or from **Settings →
  Account**. It lists the accounts the server offers on its sign-in screen,
  marks the signed-in one, and shows avatars and last sign-in dates.
- Choosing another account asks for its password and only replaces the current
  session after the server accepts it. A wrong password leaves the current
  account signed in; the previous device session is revoked once the switch
  succeeds.
- **Sign in with a username** reaches accounts the server keeps off its login
  screen, such as hidden users and accounts created after the list was read. An
  account with no password is entered with the password field left blank.
- Signing out now also revokes this device's session on the server instead of
  leaving a stale device behind.
- Accounts are still created in the Jellyfin dashboard; this client does not
  create users.

## 1.4.0

- **Check for updates** replaces **Refresh content** in the left rail. It opens
  the update dialog and shows the accent dot when a release is waiting, so the
  check is no longer hidden under Settings → About.
- **Refresh content** now lives in **Settings → Server**, beside **Scan
  libraries** and **Refresh metadata**. It re-reads Home, Browse, Favourites and
  the library list on this device and remains available to every user; the
  server-wide actions stay administrator-only.
- Settings → About keeps the version, platform and licences, and points to the
  rail for updates.

## 1.3.0

- **Settings → Backup** exports the data Jellyfin TV keeps on this device and
  account: settings, calendar interests, hidden calendar titles and stopped
  shows and films. Each category can be selected for export and selected again
  on import.
- The file is versioned JSON. Importing a category replaces it; categories that
  are not selected are untouched. Tokens, API keys, caches and pending playback
  progress are never included.
- Exported files keep importing in later versions. The format has a frozen v1
  fixture and test, and an incompatible shape needs a new format version with
  the old parser kept.

## 1.2.0

- Settings → Calendar lists networks as shown by default. Switching one off
  hides its releases, instead of the old reversed list where every switch began
  off and selecting one hid the rest.
- **Show all** restores every network. Followed titles and releases from your own
  library stay visible even when their network is hidden.

## 1.1.0

- A day card in Home's Upcoming shelf opens a day sheet with every release it
  counted, instead of jumping to the calendar. The sheet follows the shelf's own
  rule, so the calendar's saved view cannot leave it empty.
- Releases in the sheet open their details first, whether they are virtual
  library items or titles from an external source. **Open episode** /
  **Open series** opens the library page, **Open in calendar** opens the month,
  and **Close** returns to the day list. The dialog closes at the same point
  whichever source the release came from.

## 1.0.1

- A day opened from Home's Upcoming shelf stays selected in the calendar even
  when the current view or filters have no release on it. It no longer jumps to
  the month's first release.
- A source's season start is ignored when the library already has an earlier
  episode of that season, so a differently numbered season's specials no longer
  appear as a second, false "new season".

## 1.0.0

- Jellyfin TV reaches 1.0.
- Home's Upcoming shelf keeps scrolling: reaching the end of the day strip loads
  the next 28 days in place, with skeleton cards while an uncached month is
  fetched. The cursor starts at the first day the previous batch left out, and
  quiet stretches are skipped instead of ending the strip at the first gap.

## 0.13.0

- The calendar gains a **Movies** view with US digital release dates from TMDb,
  and films also appear in All releases. A film appears once, on its first
  digital date, so a later re-release or streaming pickup does not reappear in
  another month.
- Film sheets show the poster, digital date and status, with **Add to Upcoming**
  and **Hide this title**. Home keeps films off the Upcoming shelf until they are
  followed, the same as other titles outside the library.
- Releases that share a day are ordered by importance: followed titles first,
  then your library, then source popularity (TMDb popularity or TVmaze weight),
  then status and title. The first card and the large month tile are the notable
  release, not whatever sorts first alphabetically.
- The calendar's first paint is a skeleton of the month grid and selected day
  instead of a spinner. Reloading the same month keeps the current cards on
  screen with an Updating indicator.

## 0.12.1

- Native playback keeps the display awake while a video is playing and releases
  it on pause, stop, close or a crash, so the screensaver and blanking no longer
  interrupt a movie. This covers Wayland sessions, where the bundled mpv's
  `--stop-screensaver` only reached X11.

## 0.12.0

- Seeking a long film no longer means hundreds of 10-second presses. Tap
  left/right for ±10 s; hold to scrub and the target accelerates through 1, 3,
  10 and 30 minutes per second, with a pill showing the step and the target
  time. A held seek pauses the picture and resumes on release.
- The paused scrubber moves with the same acceleration, so it can cross an
  hour in a couple of seconds.
- The native mpv player gains the same held seek and, for parity with the Web
  player, a paused scrubber: Up while paused, left/right to move the marker,
  A to jump.
- The scrub preview, the playhead and the pill are measured against the
  timeline itself, and the release lands on the target the marker showed.

## 0.11.0

- A month release calendar with All releases, New series and New seasons views.
  One card per show per day, a compact month mosaic, and a selected-day panel
  that scales from one full card to a three-column grid.
- New series come from TVmaze without a key; new seasons come from TVmaze and
  the shows in your library. TMDb remains optional for its catalogue and network
  filter.
- Home Upcoming shows only days with releases, one card per day with distinct
  posters and a show count. My shows only is the default; new series are opt-in.
- Add to Upcoming follows a title outside the library, keeps it on Home and marks
  it with a star in the month, the day card and the Home day card.
- Networks are collected from the calendar data and toggleable individually.
- Sources are deduplicated by TMDb/TVDB/IMDb identity and season/episode.
- Month paging on shoulder buttons, PageUp/PageDown and [/]; focus no longer
  jumps when changing month, view, filters or the Home shelf setting.

## 0.10.1

- Normalized Settings spacing to a 4/8/12/16/24/32 rhythm across the master,
  groups, fields, hints and action rows.
- Fixed adjacent hint paragraphs running together, and gave action pills enough
  room for their focus rings.

## 0.10.0

- Settings is now a master–detail screen with six destinations: Playback,
  Languages, Home & menus, Account, Server and About. The master shows the
  current values and the detail holds one job.
- Manage Home is folded into Home & menus as Shelves, Your shows, Stopped and
  Rail tabs; the separate screen is gone.
- Server maintenance is administrator-only and asks for confirmation before it
  starts. Check for updates moved to About; the Settings rail item shows a dot
  when a release is waiting.
- Account now shows credential storage and Sign out; the rail account chip opens
  it.
- Fixed focus-ring clipping on the first tag in a detail row, disclosure
  spacing, and detail scrolling to the last focused control.
- Settings are still stored per device; the screen now labels the scope of each
  choice honestly.

## 0.9.0

- Item pages have **Delete** when the server's `CanDelete` allows it. A
  confirmation names the item and says the files are removed for every user;
  deletion needs an administrator account and a library that allows media
  deletion, and the previous screen refreshes afterwards.

## 0.8.0

- New **Your shows** Home shelf: one card per started series with an episode
  after the furthest watched one, whether that episode is playable, missing or
  not aired yet. Cards say Next, Continue, Upcoming or Missing and keep the
  series' own progress and unplayed count.
- **Stop watching** a series or **Abandon watching** a movie without changing
  watch history: a stopped series leaves Your shows, Continue watching, Next up
  and Upcoming; an abandoned movie leaves Continue watching but keeps its resume
  point. Manage Home lists both and restores them, and playing the item again
  clears the stop. The list is local to the account and device.
- Manage Home now has **Your shows order**, a precedence list of rules: has an
  episode ready now, last watched episode, episode in progress, next episode
  air date and title. Reorder rules with Up/Down and turn them on or off.
- Missing and unaired episodes stay visible on series and season pages with
  **Missing** / **Airs 4 Dec** badges; a new **Upcoming episodes** Home shelf
  lists the nearest unaired episodes. Recently added rows no longer show
  virtual placeholders.
- Movie and series pages have **Fix match**, the remote-friendly Identify
  dialog: search metadata providers by name, see provider artwork and the
  current match, and apply the right title, metadata and images. Administrator
  only, like Refresh metadata.

## 0.7.0

- Episode cards now prefer the episode's own Jellyfin `Primary` image over the
  series-level parent thumb. Episodes with a still image no longer all share the
  same series thumbnail. If Jellyfin has no per-episode still, the series image is
  still the only standard fallback.
- Settings → Library maintenance now also has **Refresh metadata**. It asks
  Jellyfin to refresh metadata and replace images for every library
  (administrator only), separately from the missing-file scan.
- Movie, series and episode detail pages now have **Refresh metadata** for that
  item. A series refresh is recursive, so its seasons and episodes are included.
- Manage Home chooses **Poster** or **Landscape** independently for each shelf.
  Episode shelves default to landscape, movie and Favourites shelves to poster.
  Landscape movies use the movie backdrop; poster episodes use the series
  poster; **My media** stays wide.

## 0.6.3

- The bundled mpv no longer opts into
  `VK_KHR_internally_synchronized_queues`. Gamescope's WSI layer on SteamOS
  3.8.x aborts (`vkroots.h:129: assert(obj)`) when an app creates queues with
  that flag, which killed native playback in Game Mode with SIGABRT. HDR,
  VAAPI and gpu-next are unaffected; the flag is only a queue-locking
  optimisation.

## 0.6.2

- The native failure notice now shows the error nearest mpv's death instead of
  the first line it printed, waits for the exit event so a crash reports its
  signal, and ignores Steam's harmless "gameoverlayrenderer.so from LD_PRELOAD"
  warning.
- mpv is spawned with `LD_PRELOAD` removed, so Steam's overlay shim no longer
  loads into the player.

## 0.6.1

- The native player now says why mpv failed instead of only "mpv disconnected":
  the fallback notice carries mpv's own last error line, and a crash reports its
  signal. mpv's stderr, previously discarded, is kept in memory for that notice
  (URLs scrubbed) and is never written to disk.

## 0.6.0

- Added **Settings → Library maintenance → Scan libraries**. It asks Jellyfin to
  rescan all libraries; the server removes items whose files are gone. The
  client cannot inspect the server filesystem, and a scan requires an
  administrator account. Live updates or **Refresh content** apply the result.

## 0.5.0

- Added an experimental native playback engine. Electron negotiates DirectPlay
  and hands the original file to one prewarmed mpv process in its own
  fullscreen window, with a small Lua UI, keyboard and SDL2 gamepad controls,
  audio/subtitle track menus, resume and progress reporting. Web remains the
  default and the fallback.
- Added Settings → **Playback engine** with mpv discovery
  (`JELLYFIN_MPV_PATH`, bundled path, `PATH`, Flatpak `io.mpv.Mpv`) and a status
  line; the Native option is disabled when no mpv is found.
- Native playback strips the token from stream URLs, sets the Authorization
  header over IPC before loading, and keeps the socket directory `0700`.
- The native OSD now mirrors the Web player's control bar: back, play/pause,
  subtitles, audio and speed, navigated with a d-pad and activated with A.
  It is drawn at the window size with vector icons and a smooth scrim, Esc/B
  closes the menu, then the bar, then playback, moving the mouse reveals it,
  and clicking the video pauses or resumes.
- Native handoff hides the Electron window instead of destroying it, restores
  it after a renderer ack, and does not refresh content or clear caches on
  return.
- Added unit tests for mpv discovery/arguments, JSON IPC, DirectPlay-only start,
  idempotent close and window restore, track index mapping, token stripping, the
  native device profile, settings and the renderer handoff/fallback.
- `resources/mpv/jellyfin.lua` ships as an extra resource. The AppImage now
  bundles a pinned mpv build (`packaging/mpv/`, mpv 0.42 + LGPL FFmpeg +
  libplacebo + libass + LuaJIT + SDL2), so native playback needs nothing
  installed; the sources and build recipe are attached to each release.
- Added **Settings → About → Licences and notices**, which shows the
  third-party notices and every licence text, scrollable with the d-pad. Web
  playback does not need mpv. See [docs/native-player.md](docs/native-player.md).

## 0.4.0

- Added live content updates over Jellyfin's WebSocket. A completed library
  scan clears the Home/page caches and refreshes Home, Browse, Favourites and
  the open Detail page without a restart. The socket reconnects with backoff and
  closes on sign-out.
- Added **Refresh content** to the rail as a manual fallback for servers that do
  not deliver the library event.
- HDR is now Auto / Force HDR / Off. When detection fails, Settings shows the
  Electron display, Chromium media-query, session and Wayland signals; Force HDR
  advertises HDR on false-negative SteamOS/Game Mode displays.

## 0.3.0

- Added MKV direct play when the runtime can play Matroska. MP4 and MKV now use
  the probed H.264/HEVC/AV1/VP9 and audio codec set.
- Added fMP4 HLS profiles so HEVC/AV1/VP9 video is copied instead of re-encoded
  to H.264 when a remux is needed.
- Added codec, level and HDR-range profiles. HDR10/HLG are advertised only when
  the display and Main 10/AV1 10-bit support allow them.
- Raised the default maximum bitrate to 120 Mbps; transcoded audio now uses the
  device's channel count instead of always downmixing to stereo.
- The player now distinguishes **Direct play**, **Direct stream** (container or
  audio remux with copied video) and **Transcode**.
- A failed direct play retries the same position through the transcoder instead
  of stopping.
- EAC3/AC3/DTS/TrueHD still require audio transcoding in Chromium; those items
  become a cheaper “Direct stream + audio transcode” rather than a video
  re-encode.

## 0.2.0

- The HDR preference buttons are usable on SDR displays: the choice is stored
  and applies when an HDR display is connected, while playback stays SDR until
  then.
- Disabled tabs are visibly muted, so they no longer look clickable.
- Removed the duplicate Sign out button from Settings; the left rail keeps it.

## 0.1.2

- Quality options now include 120 Mbps and **No limit** in Settings and the
  player. **Auto** uses the Settings limit; the quality menu shows the current
  stream method separately, so Auto no longer reads as if it forces transcoding.
- Added preferred audio languages with precedence. The first matching track is
  selected, with the server default as the fallback.
- Added preferred subtitle languages with precedence and a per-language
  **Default on/off** flag. With no preference the server default applies; if
  preferences exist but none match, subtitles stay off.
- Manage Home can hide watched cards per shelf.
- Settings detects HDR display support, shows the colour depth and gamut, and
  offers an HDR playback toggle when supported. HDR sources are converted to SDR
  when the display cannot show them or the toggle is off.
- Removed the empty About section from Settings.
- Changing audio, subtitles or quality mid-playback now reopens the stream at the
  current position.

## 0.1.1

- Added **Check for updates** to the left rail. It reads the latest stable
  GitHub release, shows the notes, downloads the AppImage, verifies it against
  `SHA256SUMS.txt` and replaces the running file in place.
- Resume works again: playback uses the account's saved position unless Start
  over is chosen, and the saved position is no longer overwritten with zero.
- Removed the fullscreen button from the player control bar; F11 still toggles
  fullscreen.
- Added the SteamOS AppImage installer, Steam library artwork, tag-driven
  release workflow and release notes tooling.
- Removed the top Search control; Search lives only in the left rail.
- Left at the leftmost item of any carousel opens the rail. Right at a row's end
  jumps to the first item of the next carousel, and the last carousel stays put.
  Menu (`m` / Y / Start) also focuses the rail; Right from the rail returns to the
  last content control.
- Escape at Home now quits the app again. Escape/Backspace elsewhere go back and
  close the player immediately.
- Added a "Recently added episodes" shelf for TV libraries.
- Home shelves can be reordered, hidden and restored from a dedicated
  Settings → Manage Home screen, without carrying reorder controls on Home.
- Show Jellyfin libraries as rail entries, with a Settings toggle for which
  libraries appear.
- The rail now pushes the page instead of covering the title, tabs and first
  poster column while it is focused.
- Fixed grid and Settings vertical navigation jumping back to the top; the pivot
  animation also cannot be overwritten by a held key any more.
- Vertical movement now chooses the nearest visual row first, then the closest
  control across it, so Settings reorder buttons are reachable by remote.
- Mouse/pointer focus updates the same focus state as the remote, so arrows carry
  on from the control that was clicked.
- Spatial picking now uses viewport coordinates, so navigation stays coherent
  after a row or grid is scrolled.
- Browse recovers focus into the new grid after changing library, and Settings
  opens on Playback instead of Sign out.
- Wider focus padding around rows, tabs and the search keyboard; Onboarding
  panels no longer clip their top on short windows.
- Removed grid row-pivoting that made vertical movement jump.
- Multi-line tile titles instead of a hard, single-line ellipsis.
- Home rows fade at the right edge, and the refresh/status pill sits at the top
  instead of over content. The bottom scroll fade that looked like a dark band
  was removed.

## 0.1.0

First working release.

- Server discovery over UDP, Quick Connect and username/password sign-in.
- Home: Continue watching, Next up, My media, Recently added movies, Recently
  added TV and Favourites.
- Browse libraries with Newest, Oldest, A–Z and Z–A sorting.
- Search with an on-screen d-pad keyboard and live results.
- Movie, series, season and episode pages, cast and More like this.
- Player with direct play, HLS transcode, resume, progress reporting, paused
  scrub, external/burned-in subtitles, audio tracks, quality, speed, fullscreen
  and Up Next autoplay.
- Favourite and watched/unwatched with optimistic updates.
- Disk-first Home cache and in-memory detail cache.
- TV focus engine for d-pad, keyboard, standard gamepad and Steam virtual pad.
- Windows installer and portable builds; Linux AppImage target.
- `JELLYFIN_MOCK=1` demo mode and a read-only `test:live` smoke script.
