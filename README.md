# Jellyfin TV (working title)

An unofficial, TV-first Jellyfin client built with Electron, React and TypeScript.
It borrows the shell, focus model and ten-foot layout of the `beacon-linux`
reference client, and implements Jellyfin's REST API playback and library model.

A working movie/TV client: connect to a server, browse, search, play, resume,
choose subtitles/audio/quality, favourite and mark watched. It also has a month
calendar of releases: episodes from your library, new-series premieres from
TVmaze (no key), and optional US digital film dates from TMDb. An optional native
mpv engine adds HDR direct play on SteamOS.

## Run it

Requires Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

The first screen discovers Jellyfin servers on the LAN (UDP 7359). Pick one and
approve the six-character Quick Connect code in the Jellyfin web UI or mobile
app, or enter a username and password.

```bash
npm run verify     # typecheck + unit tests
npm run build      # production bundle
npm run test:live  # read-only smoke check; needs JELLYFIN_URL and credentials
npm run build:win  # Windows installer/portable
npm run build:linux
```

`build:linux` first builds the bundled mpv (podman or docker, pinned sources in
`packaging/mpv/versions.env`, cached after the first run), then packages the
AppImage. `npm run mpv:check` compares the pin with upstream.

### Demo mode

No server needed:

```bash
JELLYFIN_MOCK=1 npm run dev
```

Demo mode is development-only and never active in a packaged build. It serves
fixture rows, detail pages and a public HLS test stream.

### Dev helpers

- `JELLYFIN_OPEN=<itemId>` opens a detail page at launch.
- `JELLYFIN_SHOT=<path>` renders the app, saves a PNG and quits (development only).
- `JELLYFIN_SHOT_SCRIPT` runs JavaScript before the capture, for example
  `document.querySelector('.tile').click()`.
- `JELLYFIN_MOCK=1` uses the fixture server.
- `JELLYFIN_DEBUG_EVENTS=1` logs Jellyfin WebSocket connect, close and reconnect
  events in the main process.
- `JELLYFIN_URL`, `JELLYFIN_USERNAME`, `JELLYFIN_PASSWORD` are read by live
  integration checks.

## Install on SteamOS

The AppImage is the only published Linux build. In Desktop Mode, with Steam
running:

```sh
curl -fsSL https://github.com/Winde/jellyfin-steamos/releases/latest/download/install.sh | bash
```

The installer verifies the download, puts it in `~/Applications`, adds a Steam
shortcut and applies the library artwork. See
[docs/install-steamos.md](docs/install-steamos.md) for the manual path,
controller layout, updates and troubleshooting.

Once installed, **Check for updates** in the left rail downloads and verifies a
new AppImage and asks you to reopen the app from Steam. The same rail item shows
a dot when a release is waiting.

## Native mpv playback (experimental)

An optional Linux-only engine plays the original file in a native mpv window,
the only path this app has for HDR through gamescope in SteamOS Game Mode. Web
is still the default and the fallback.

mpv is bundled in the released AppImage, so there is nothing to install. A
development or custom build without the bundle falls back to `mpv` on `PATH`
or the Flatpak build:

```sh
flatpak install flathub io.mpv.Mpv
```

Then choose **Settings → Playback → Engine → Native (mpv)**. The button stays
disabled when no mpv is found. Steam Deck/TV HDR acceptance is not complete
yet; see [docs/native-player.md](docs/native-player.md) for controls, HDR,
prewarm, security and current limits.

## What works

- Server discovery, Quick Connect and username/password sign-in.
- Home rows: Continue watching, Your shows, Next up, Upcoming episodes, My media,
  Recently added movies, Recently added episodes, Favourites.
- Missing and unaired episodes stay visible with **Missing - Air Date 4 Dec** /
  **Airs 4 Dec** badges; the **Upcoming episodes** shelf lists the nearest
  unaired ones.
- Live content updates over Jellyfin's WebSocket: a completed library scan
  refreshes Home, Browse, Favourites and the open Detail page without a
  restart. **Settings → Server → Refresh content** is the manual fallback.
- Browse every video library with Newest / Oldest / A–Z / Z–A.
- Search with a d-pad on-screen keyboard and live results.
- Movie, series, season and episode pages, cast and More like this.
- Player: direct play, HLS transcode through hls.js, resume, progress reporting,
  paused scrub, subtitles (external VTT, image subtitles burned in), audio track,
  quality (4–120 Mbps or no limit), speed and Up Next autoplay. When a title is
  missing a language, **Subtitles → Search online…** searches the server's
  provider and adds the chosen text track to the running stream without
  restarting it.
- Optional native mpv engine for SteamOS Game Mode: DirectPlay in a fullscreen
  mpv window with HDR passthrough, controller-friendly on-screen controls, the
  same online subtitle search and download, and the same resume and progress
  reporting. Web stays the default and the Linux AppImage bundles mpv.
- Direct play for MP4 and MKV when the runtime probe supports them; fMP4 HLS
  remux for HEVC/AV1/VP9; codec, level and HDR-aware device profile. The player
  reports Direct play, Direct stream and Transcode separately.
- Preferred audio and subtitle languages with precedence; each subtitle language
  can be set to turn on automatically. With no preference, the server default
  applies.
- Favourite and watched/unwatched, optimistic and confirmed by the server.
- **Your shows** is the series-level shelf Jellyfin itself does not have: one
  poster per show with an episode still ahead of the furthest one watched —
  playable, missing, or not yet aired. A caught-up show with an announced or
  missing episode stays on the shelf instead of disappearing, labelled
  `Upcoming: S3E01 - Airs 5 Dec` or `Missing: S2E05 - Air Date 5 Dec`.
  **Settings → Home & menus → Your shows** stores a
  precedence list for its order: an episode ready now first and the most recently
  watched next by default, with in-progress, air-date and title rules also
  available. **Stop watching** on a series page removes it from that shelf and
  from Continue watching, Next up and Upcoming (starting it again, or **Add to
  Your shows**, brings it back). Movies have **Abandon watching** on their detail
  page: the movie leaves Continue watching, keeps its resume point, and returns
  when you play it again. Home & menus → Stopped lists stopped items and restores
  them. This is local to the account and never marks episodes watched. The
  derivation and the upstream proposal are in
  [docs/client-side-enhancements.md](docs/client-side-enhancements.md).
- Reorder Home shelves, hide and restore them, hide watched cards per shelf, and
  choose which libraries get their own rail entry, from
  **Settings → Home & menus** (Shelves and Rail).
- **Settings → Server → Refresh content** re-reads Home, Browse, Favourites and
  the library list from the server. **Scan libraries** asks Jellyfin to rescan
  all libraries and remove items whose files are gone. The server does the
  check; the client cannot inspect its filesystem. **Refresh metadata** is a
  separate administrator action that re-fetches metadata and replaces images for
  every library; it can take several minutes and may overwrite custom images.
  Movie, series and episode detail pages also have a targeted **Refresh
  metadata** action; a series refresh includes its seasons and episodes.
- **Fix match** on a movie or series page searches the library's metadata
  providers and applies the right title: provider ids, metadata and images, with
  seasons and episodes for a series. It searches by name, not the year parsed
  from the file, so a title like *Demo Movie 1234* (read as year 1234) can
  still be matched. Administrator action, like Refresh metadata.
- **Delete** on an item page removes the item and its files from the server for
  every user, after a confirmation that names what goes. The button follows the
  server's own `CanDelete`, so it is offered only to an administrator on a
  library that allows media deletion.
- HDR display detection with Auto / Force HDR / Off. When detection fails,
  **Settings → Playback → HDR → Detection details** shows the Electron display,
  Chromium media-query, session and Wayland signals, and Force HDR lets a SteamOS
  display be tested anyway.
- **Settings → Backup** exports and restores the data kept on this device:
  settings, calendar interests, hidden calendar titles and stopped shows. The
  versioned JSON file never contains tokens, API keys or caches. See
  [docs/backup.md](docs/backup.md).
- **Check for updates** in the left rail reads GitHub Releases, shows the notes
  and installs a verified AppImage in place. The same rail item shows a dot when
  a release is waiting.
- Recently added episodes for TV libraries.
- Disk-first Home cache, with detail pages kept in memory for Back and re-reads.
  Home revalidates on focus, reconnect and server library changes.
- TV focus engine: d-pad, keyboard, standard gamepad, Steam virtual pad.

## Controls

| Action | Remote / keyboard | Gamepad |
|---|---|---|
| Move | Arrows | D-pad / left stick |
| Select | Enter, Space, OK | A |
| Back | Escape, Backspace, GoBack | B |
| Menu / player controls | `m` | Y / Start |
| Search | `/` | rail |
| Previous / next month (calendar) | PageUp / PageDown, `[` / `]` | LB / RB |
| Seek ±10 s; hold to scrub fast | player ← / → | player ← / → |
| Seek ±60 s | — | LT / RT |
| Chapter skip (player) | — | LB / RB |
| Play/pause | MediaPlayPause | A in player |
| Fullscreen | F11 | — |
| Quit | Ctrl+Q, Esc/Backspace at the root | B at the root |

Outside the player, Menu (`m` / Y / Start) focuses the left rail. Left moves to
the previous item and, at a carousel's leftmost item, opens the rail. Right
moves to the next item and, at the end of a carousel, jumps to the first item of
the next carousel; the last carousel stays on its final item. Escape, Backspace
and a remote's Back close the player immediately. The gamepad's B steps back
through an open panel, the scrubber and the control bar first, matching the TV
player grammar.

## How it works

```
main process
  JellyfinClient       REST, auth, device profile, playback negotiation
  SessionStore         server + user + token + device id (safeStorage)
  ProgressQueue        batched /Sessions/Playing/* reports, disk-backed
  HomeStore/PageStore  account-scoped caches, atomic writes
  JellyfinEvents       WebSocket library changes, reconnect and keepalive
        │ IPC
renderer (React)        ▼
  focus engine          spatial navigation from d-pad / stick / arrows
  screens               onboarding, home, browse, search, detail, settings
  hls.js                transcoded HLS playback
```

The renderer never talks to the Jellyfin API. Authentication, library reads,
progress writes and media negotiation stay in the main process. The one
documented exception is the media URL itself, which Chromium needs to play.

## Known limits

- Movies, series, seasons, episodes and box sets. No music, books, photos,
  Live TV/DVR or SyncPlay yet.
- One stored account per install. Switching user means signing out and in.
- HEVC/MKV direct play depends on the runtime codec/container probe. MKV is
  advertised when Chromium can play it; EAC3/AC3/DTS/TrueHD still transcode
  audio because Chromium cannot decode them.
- Updates are a manual **Check for updates** in the left rail; nothing installs
  silently.
- 4K/HDR direct play depends on the display's HDR support, the compositor path
  and Chromium's codec support. SteamOS Game Mode may report HDR to Steam while
  Electron still sees SDR; Force HDR in Settings advertises it anyway, but the
  TV's HDR indicator is the real confirmation. Trickplay thumbnails are
  follow-ups.
- Live end-to-end tests need a Jellyfin account; the repository contains no
  credentials or server addresses.

## Documents

- [docs/plan.md](docs/plan.md) — scope, architecture, milestones.
- [docs/ux.md](docs/ux.md) — screen-by-screen UX and focus rules.
- [docs/jellyfin-api.md](docs/jellyfin-api.md) — endpoints and playback contract.
- [docs/client-side-enhancements.md](docs/client-side-enhancements.md) — local
  viewing-state features and their upstream proposal.
- [docs/install-steamos.md](docs/install-steamos.md) — AppImage, Steam shortcut,
  controller layout and updates.
- [docs/native-player.md](docs/native-player.md) — optional native mpv engine,
  HDR, controls and troubleshooting.
- [docs/backup.md](docs/backup.md) — the versioned local-data export format and
  its compatibility rules.
- [docs/releasing.md](docs/releasing.md) — tags, artifacts and release notes.

## Legal

Unofficial and unaffiliated with the Jellyfin project. Jellyfin is a trademark
of the Jellyfin project. The app bundles no Jellyfin artwork or media and loads
everything from the user's own server at runtime.

MIT for this project's own code. The Linux AppImage bundles an mpv build under
GPLv2-or-later; its exact sources and build recipe are attached to every
release, and the app can show every licence text under **Settings → About**.
See [LICENSE](LICENSE), [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md) and
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
