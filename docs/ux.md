# UX specification

The app is a ten-foot Jellyfin client. This document is the visual and
interaction contract; the architecture is in [plan.md](plan.md).

## 1. The skeleton

```
┌───────────┬──────────────────────────────────────────────────────────┐
│  rail     │  screen header (pinned, optional)                        │
│  64 px    │  ┌────────────────────────────────────────────────────┐  │
│           │  │ Continue watching                                  │  │
│  Home     │  │ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐         │  │
│  Browse   │  │ │        │ │        │ │        │ │        │         │  │
│  Faves    │  │ └────────┘ └────────┘ └────────┘ └────────┘         │  │
│  Search   │  │                                                    │  │
│           │  │ Next up                                             │  │
│           │  │ ┌────────┐ ┌────────┐ ┌────────┐                    │  │
│           │  │ │        │ │        │ │        │                    │  │
│           │  │ └────────┘ └────────┘ └────────┘                    │  │
│  ─────    │  │                                                    │  │
│  user     │  │ Recently added movies                               │  │
│  server   │  │ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐            │  │
│  settings │  │ │    │ │    │ │    │ │    │ │    │ │    │            │  │
│  sign out │  │ └────┘ └────┘ └────┘ └────┘ └────┘ └────┘            │  │
└───────────┴──────────────────────────────────────────────────────────┘
```

- The rail is the only persistent chrome. It is 64 px wide at rest and 232 px
  while it holds focus. The content area reserves 64 px normally and shifts to
  232 px while the rail is focused, so the labels never cover the page.
- Every screen is a vertical scroller made of horizontal rows, or a grid whose
  rows behave like horizontal rows. Settings is the exception: a 300 px master
  list and a detail pane, each with its own scroller.
- Pinned headers (detail title, browse tabs, the Settings detail header) do not
  scroll with the content.
- The player and dialogs cover the whole window. The route behind them stays
  mounted.

## 2. Global layout rules

| Rule | Value |
|---|---|
| Design canvas | 1280 × 800 |
| Page gutter | 56 px left/right |
| Content bottom padding | 96 px |
| Scroll padding | 80 px top, 28 px bottom |
| Rail | 64 px collapsed, 232 px expanded |
| Row gap | 18 px horizontal, 34 px vertical between rows |
| Row title | 1.1rem, 650 weight, 8 px below the title |
| Landscape tile | 280 × 158, 14 px radius |
| Poster tile | 190 × 285, 14 px radius |
| Wide tile (libraries) | 320 × 150 |
| Focus ring | 3 px `--accent`, 3 px offset |
| Focus scale | 1.035 (tiles), 1.04 (buttons) |

The window opens fullscreen at the display's own resolution and Chromium is
zoomed by `min(width/1280, height/800)`, so the layout keeps its proportions on
a 1080p or 4K set without drawing at a scaled-up, blurry size.

No horizontal page scrolling. Only row tracks and the vertical screen scroller
move.

## 3. The rail

Order:

1. Home
2. Browse
3. Favourites
4. Search
5. (space)
6. Libraries configured for the rail: one entry per Jellyfin library, with a
   Movies or TV icon.
7. Check for updates, with an accent dot when an update is available
8. Settings
9. Sign out (or Switch user)
10. User / server chip (opens Settings → Account)
11. Version

Collapsed state: 20 px icon, centered, 48 px item height.
Expanded state: icon + label, 18 px gap, current section has the accent icon and
a subtle filled background.

Focus behaviour:

- Left at the leftmost item of any carousel opens the rail. Right moves to the
  next item and, at the end of a carousel, jumps to the first item of the next
  carousel. The last carousel stays on its last item.
- Menu (`m` / Y / Start) also focuses the rail; Up/down move within it.
- Right returns from the rail to the content that was focused, or the nearest
  content control.
- The rail expands on real DOM focus, not on hover.
- Active section is set by the route, not by focus. Home stays marked while a
  movie detail is open on top of it.

Footer items are normal focus targets. Sign out opens a confirmation dialog.

## 4. Home

```
Home
┌──────────────────────────────────────────────────────────────┐
│ Continue watching                                            │
│ [tile] [tile] [tile] [tile] [tile] ...                       │
│                                                              │
│ Your shows                                                   │
│ [poster] [poster] [poster] ...                               │
│                                                              │
│ Next up                                                      │
│ [tile] [tile] [tile] ...                                     │
│                                                              │
│ Upcoming episodes                                            │
│ [landscape] [landscape] ...                                  │
│                                                              │
│ My media                                                     │
│ [Movies] [Series] [Collections]                              │
│                                                              │
│ Recently added movies                                        │
│ [poster] [poster] [poster] [poster] [poster] [poster] ...    │
│                                                              │
│ Recently added episodes                                      │
│ [landscape] [landscape] [landscape] ...                      │
│                                                              │
│ Favourites                                                   │
│ [poster] [landscape] [poster] ...                            │
└──────────────────────────────────────────────────────────────┘
```

- No hero for v1. Rows only, like Beacon's current Home.
- The first row with content gets focus, on its first tile.
- Continue watching uses landscape tiles with a progress bar at the bottom of the
  artwork and a resume label under the title.
- Next up uses landscape episode tiles: series name as the subtitle, `S1E4` and
  runtime as the second line.
- Your shows uses series posters: one card per started series with an episode
  after the furthest one watched. The subtitle says `Next`, `Continue`,
  `Upcoming` or `Missing`, with the air date when one is known for a waiting
  episode, so a caught-up show with an announced or missing episode stays on the
  shelf. Ordering follows the Home & menus → Your shows
  rules; the default is an episode ready now first, then the most recently
  watched show. The rules, local stop list and upstream proposal are in
  [client-side-enhancements.md](client-side-enhancements.md).
- Upcoming episodes uses the same landscape episode tile for unaired virtual
  episodes, soonest first.
- Recently added episodes uses the same landscape episode tile, sorted by the
  library's DateCreated.
- My media uses wide cards with the library name and item count.
- Poster and landscape are per-shelf choices in Home & menus → Shelves.
  Defaults: episode shelves landscape, movie, Your shows and Favourites shelves
  poster.
- A poster-shaped episode uses its series poster, so a portrait frame never
  holds a cropped still. A landscape movie uses its backdrop when Jellyfin has
  one, otherwise it falls back to the poster.
- Favourites uses the server order (`DateCreated` descending).
- Empty rows disappear. A new account never sees "Continue watching" with
  nothing under it.
- Refresh on window focus and reconnect. Keep the previous rows on screen; show
  the quiet pill after 1.5 s.

Tile states:

| State | Visual |
|---|---|
| Default | artwork + one-line title + optional subtitle |
| Focused | accent ring, slight scale, title turns white |
| In progress | thin accent progress bar at the bottom of the art |
| Watched | check badge + dimmed art (episodes/movies only) |
| Unplayed count | badge `3` on series posters |
| Missing artwork | neutral gradient with the title's first letter |

## 5. Browse

```
Browse
[ Movies ] [ Series ] [ Collections ]              ← library tabs
Sort   [Newest] [Oldest] [A-Z] [Z-A]               ← sort row
┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐
│    │ │    │ │    │ │    │ │    │ │    │
└────┘ └────┘ └────┘ └────┘ └────┘ └────┘
```

- One tab per video library returned by `/UserViews`. The tab label is the
  server's library name. No hard-coded distinction between "series" and
  "collections".
- Tab row and sort row are separate focus rows.
- Sort applies to the active library:
  - Newest: `DateCreated` descending.
  - Oldest: `DateCreated` ascending.
  - A–Z / Z–A: `SortName`.
- The grid is one focus row group; Right at the end of a visual line stops.
  Up/down continue to the next line.
- Changing tab or sort resets the scroll to the top before paint.
- Focus starts on the tab row when there are at least two tabs, otherwise on the
  first poster.
- Paged loading: fetch 100 at a time; append as focus approaches the end
  (a first release can fetch a few hundred and stop there).

## 6. Detail pages

### 6.1 Movie

```
┌──────────────────────────────────────────────────────────────┐
│  backdrop (full width, 320 px tall, dark gradient)           │
│  Title (large)                                               │
│  2025 · 1h 52m · PG-13 · Drama, Thriller                     │
│  Overview, clamped to three lines ... See More               │
│  [ Resume ] [ Start over ] [ ♥ ] [ Mark watched ]            │
├──────────────────────────────────────────────────────────────┤
│ Cast                                                         │
│ [round] [round] [round] ...                                  │
│                                                              │
│ More like this                                               │
│ [poster] [poster] [poster] ...                               │
│                                                              │
│ Collection                                                   │
│ [poster] [poster] ...                                        │
└──────────────────────────────────────────────────────────────┘
```

- Initial focus: Resume/Play. See More is reachable but never first.
- Primary button label: `Resume` when a position exists, else `Play`.
- `Start over` only when resuming.
- Favourite is a toggle with a heart; optimistic, spinner while writing.
- Watched is a toggle. Marking a movie watched clears its resume point.
- On a series, **Mark series watched** / **Mark series unwatched** marks every
  episode in the show; **Mark season watched** / **Mark season unwatched** does
  the same for the selected season tab. A season page has the single-item toggle.
- The header is pinned; only the rows scroll. The backdrop fades into the page
  background.
- See More expands the overview in place; it does not open a dialog.
- **Refresh metadata** asks Jellyfin to refresh this movie and replace its
  images. It is administrator-only and separate from a library scan.
- **Fix match** opens the identify dialog when the metadata is missing or came
  from the wrong title. It is administrator-only, like Refresh metadata.
- **Delete** appears only when the server sets `CanDelete`, which covers both an
  administrator account and a library that allows media deletion. It opens a
  confirmation naming the item and saying the file is removed for every user;
  Cancel is focused first and the request runs once. Success closes the page and
  refreshes the previous screen, because the item no longer exists; a refusal
  stays in the dialog as an error.

### 6.2 Series

```
Series title
2024 · 3 seasons · TV-MA · Comedy
Overview ... See More
[ Resume S2E4 ] [ ♥ ]

[ Season 1 ] [ Season 2 ] [ Season 3 ] [ Specials ]
┌──────────┐ ┌──────────┐ ┌──────────┐
│ thumb    │ │ thumb    │ │ thumb    │
│ S2E1 ... │ │ S2E2 ... │ │ S2E3 ... │
└──────────┘ └──────────┘ └──────────┘
```

- Primary action resolves to Next Up for the series; if there is none, it plays
  the first unwatched episode; if everything is watched, the first episode.
- Season tabs appear only when more than one season exists. The current season is
  remembered while the page is mounted.
- Episode tiles are landscape: thumbnail, `S2E4 · Title`, runtime. Watched
  episodes are dimmed with a check; the resume episode shows a progress bar.
- **Refresh metadata** on a series refreshes the series and, recursively, its
  seasons and episodes. On an episode, it refreshes only that episode.
- **Fix match** is offered on the series page as well: one apply fixes the
  series and brings its episodes with it.
- Initial focus: season tab row if there is more than one season, else the first
  episode.
- Selecting an episode opens the episode page (mirroring Beacon's content page)
  rather than playing immediately. The episode page's primary button starts
  playback.

### 6.3 Episode

```
Demo Series ›  (eyebrow link)
S1E4 · Demo Episode
48 min · 2025-01-12
Overview ...
[ Resume ] [ Start over ] [ View series ] [ ♥ ] [ Mark watched ]

Next episode
[landscape]

More from this season
[landscape] [landscape] [landscape] ...
```

- The series eyebrow is an "up" navigation: if the series page is directly
  behind, pop to it; otherwise remove an older copy of the series from the stack
  and push it, so Back returns to the episode.
- Initial focus: Resume/Play.
- The episode page is optional in Jellyfin clients, but it is part of the Beacon
  shape and is useful for description, tracks and watched state on a TV.

### 6.4 Season and collection

- Season: same header as a series but smaller; episode grid only.
- Collection/box set: backdrop header, overview, movie poster grid.

### 6.5 Fix match

```
Fix match
Choose the right title for "Demo Movie 1234". ...
┌───────────────────────────────┬──────────────────────────────────────┐
│ ["demo movie 1234"|]          │ [poster] Demo Movie 1234 (2026)      │
│                               │          TheMovieDb · Current match  │
│ A B C D E F                   │          Fifty years after ...       │
│ G H I J K L                   │ [poster] Demo Movie: Alternate       │
│ M N O P Q R                   │          2021 · TheMovieDb           │
│ S T U V W X                   │                                      │
│ Y Z 0 1 2 3                   │                                      │
│ 4 5 6 7 8 9                   │                                      │
│ [Clear] [Delete] [Search]     │                                      │
└───────────────────────────────┴──────────────────────────────────────┘
                                        [ Cancel ]
```

- Only on movie and series pages: an episode's match belongs to its series.
- The query starts as the item's title and searches on open. It goes to the
  library's enabled metadata providers; no year is sent, because a year read
  from the file name is a common reason the scan found nothing.
- The field is not an input: the on-screen keyboard types, as in Search.
  Physical keys append, Backspace deletes, Escape/Back closes.
- Results show provider artwork, `Title (year)`, the provider and a two-line
  overview. The item's current match is labelled.
- Choosing a result applies it immediately: the server stores the provider ids
  and replaces metadata and images before it answers. The page then refreshes.
  There is no extra confirmation, matching Jellyfin's own Identify behaviour;
  the dialog's subtitle says that choosing replaces metadata.
- Initial focus: the first result once the first search returns, unless the
  viewer has started typing; otherwise the first keyboard key.

## 7. Search

```
Search
┌───────────────────────────────┬──────────────────────────────┐
│ [display field: "the           │ Movies                       │
│  trai|"]                       │ [poster] [poster] ...        │
│                               │                              │
│ A B C D E F                   │ Series                       │
│ G H I J K L                   │ [poster] [poster] ...        │
│ M N O P Q R                   │                              │
│ S T U V W X                   │ Episodes                     │
│ Y Z 0 1 2 3                   │ [landscape] ...              │
│ 4 5 6 7 8 9                   │                              │
│ [Space] [Del] [Clear] [Go]    │                              │
└───────────────────────────────┴──────────────────────────────┘
```

- No native input. The display field shows the query with a blinking caret and a
  fixed-size busy slot.
- Physical keyboard: `[a-z0-9 ]` appends, Backspace deletes while the query is
  non-empty (with an empty query it falls through to Back), Enter jumps focus to
  the first result.
- Minimum two characters; 220 ms debounce.
- Results grouped into Movies, Series, Episodes, Collections. Empty query shows
  recent searches; no matches shows `Nothing matches "…"`.
- `Go` (or Enter on the keyboard) moves focus into the first result. From there,
  Left returns to the on-screen keyboard.
- Initial focus: first key.

## 8. Player

```
┌──────────────────────────────────────────────────────────────┐
│ Demo Series · S1E4 · Demo Episode                 [Live]     │
│                                                              │
│                        video                                 │
│                                                              │
│ 01:12:20 ━━━━━━━━━━━●────────────────────── 00:48:10        │
│           [←]      [Pause]      [CC] [Audio] [1080p] [1x]     │
└──────────────────────────────────────────────────────────────┘
```

- Overlay covers the window; the route behind stays mounted.
- Chrome hides after 4 seconds of inactivity while playing. Any action wakes it.
- The progress bar is always visible when the chrome is up. While paused, Up
  enters scrub mode: a second marker appears, left/right move it, A jumps, A
  again plays. Down leaves the scrubber.
- Left/right is a two-speed seek when the bar is unfocused. A tap steps ±10 s.
  Holding keeps moving and accelerates through 1, 3, 10 and 30 minutes per
  second, with a pill showing the step and the target time in place of the
  current time. A held seek pauses the picture and resumes on release. The
  paused scrubber moves with the same ramp, so a long film is a few seconds
  away rather than hundreds of presses. LT/RT stay ±60 s.
- Up/down toggle the bar; left/right move between controls when focused.
- Controls, left to right: Back, Play/Pause, Subtitles, Audio, Quality, Speed.
  A single audio track or a fixed quality does not open a menu; it still shows
  the current value.
- Menus are popovers anchored above the pressed control, clamped inside the
  window. Up/left and down/right move; A chooses; B closes.
- Subtitle menu starts with `Off`; audio menu lists the server's tracks by
  language/title; quality lists `Auto`, 4–120 Mbps and `No limit`; speed
  0.75/1/1.25/1.5/2×.
- When the account may manage subtitles, the subtitle menu also ends with
  `Search online…`. It opens a language row and the server's provider results;
  A downloads the chosen result and turns the new text track on without
  restarting playback. B closes the search. The empty state names a missing
  provider when the app's startup check found none.
- Startup shows a spinner with the title after 300 ms. A failed open shows the
  error and `Try again` (A) plus Back.
- Up Next card: bottom-right, artwork, title, `Playing in 15…`, progress bar.
  A plays now, B keeps watching. `ended` autoplays when not dismissed.
- v2: `Skip Intro` button bottom-right during an intro segment, A skips.
- The quality menu shows the current stream method (`Direct play` / `Direct
  stream` / `Transcoding`) separately from `Auto`; `Auto` uses the maximum
  bitrate from Settings, not a forced transcode.

## 9. Onboarding and settings

### Onboarding

1. **Find your server**
   ```
   Jellyfin TV
   Choose a server

   [ Home server · jellyfin.example.com ]      ← discovered, focused
   [ Enter address manually ]
   ```
   Discovery is a UDP broadcast; the list updates as replies arrive. Manual entry
   accepts `jellyfin.example.com`, `jellyfin.example.com:8096`, or a full URL.

2. **Sign in**
   ```
   <Server name> · <version>
   [ Sign in with Quick Connect ]     ← primary when the server supports it
   [ Use username and password ]      ← secondary
   ```
   Quick Connect shows a six-character code with instructions to open the
   Jellyfin web UI or mobile app and approve it. It polls every 2 seconds until
   approved, with a Cancel button.

3. **Password sign-in** (fallback)
   - Username and password fields are real `<input>`s so a platform on-screen
     keyboard works.
   - Submit with Enter; show the server's error text cleaned of HTTP noise.
   - Remember the username and server, never the password.

### Settings

Settings is a master–detail screen in the stack, not a modal. The master lists
six destinations with a one-line summary of their current values; the detail
shows one destination at a time. The Server destination is absent unless the
signed-in account is an administrator.

| Master | Detail | Scope |
|---|---|---|
| Playback | Maximum bitrate, engine, HDR, next episode | This device |
| Languages | Audio order, subtitle order and defaults | This device |
| Home & menus | Shelves, Your shows order, stopped shows, rail libraries | This device; stopped shows this account |
| Account | User, server, credential storage, sign out | This account |
| Server | Scan libraries, refresh metadata | Server-wide, administrator |
| About | Version, updates, licences | This app |

Focus and saving:

- Settings opens on the selected master item, normally Playback or the last
  destination used in this session. Up/down selects a destination and previews
  it in the detail; right or A enters the first control; left at the detail's
  leading edge returns to the selected destination; Back leaves Settings.
- Every change saves immediately. The detail header reports `Saving…`, `Saved`
  or `Couldn't save`; a failure rolls the control back to the last confirmed
  value and shows the error in the detail.
- Long explanations and technical diagnostics sit behind a **Details**
  disclosure, never the safety-facing parts of a confirmation.

Destinations:

- **Playback**
  - Maximum bitrate: 4 / 8 / 12 / 20 / 40 / 80 / 120 Mbps or No limit.
  - Playback engine: Web or Native (mpv), with mpv availability and version.
  - HDR: Auto / Force HDR / Off. Auto follows the detected display and the
    Chromium dynamic-range signal. Detection details (Electron display,
    Chromium media-query, session and Wayland signals) are behind **Details**.
    Force HDR advertises HDR anyway; the TV's HDR indicator is the real
    confirmation. Off converts HDR sources to SDR.
  - Next episode: Autoplay or Ask first.
- **Languages**
  - Preferred audio languages: an ordered list; the first matching track wins.
  - Preferred subtitle languages: an ordered list, each language with its own
    On/Off default. Only On languages turn subtitles on automatically. With no
    languages configured the server's default is used; if preferences exist but
    none match, subtitles stay off. The player can override both for the current
    playback.
- **Home & menus**
  - **Shelves** lists every shelf: Continue watching, Your shows, Next up,
    Upcoming episodes, My media, Recently added movies, Recently added episodes
    and Favourites. Move shelves up or down, hide them, show them again later,
    hide watched cards per shelf, choose **Poster** or **Landscape** per shelf,
    or reset Home. My media stays wide because a library card carries its name
    and item count.
  - **Your shows** is a precedence list of rules: has an episode ready now, last
    watched episode, episode in progress, next episode air date and title. Move
    a rule up or down or turn it off; the first rule that separates two shows
    decides their order.
  - **Stopped** lists series and movies stopped on this account and offers
    Restore. It is stored per account and device, not in `settings.json`.
  - **Rail** shows all libraries by default, or toggles individual libraries so
    Series, Movies and other Jellyfin libraries get their own rail entry.
- **Account**
  - Current user, server and credential storage. **Sign out** is here, with the
    same confirmation as the rail shortcut.
- **Server**
  - **Refresh content** re-reads Home, Browse, Favourites and the library list on
    this device. It is the manual fallback when a live update does not arrive,
    and is available to every user.
  - **Scan libraries** asks Jellyfin to rescan all libraries. The server removes
    items whose files are gone when the scan completes; the client cannot read
    the server filesystem.
  - **Refresh metadata** re-fetches metadata and replaces existing images from
    the provider for every library. It is separate from a scan, can take several
    minutes, and may overwrite custom images.
  - Scan and Refresh metadata ask for confirmation first and only appear for
    administrators. Live updates or **Refresh content** apply the result.
- **About**
  - App and platform version, and licences and notices.
  - **Check for updates** lives in the left rail, where the same item shows a dot
    when an update is available. About points to it.

Settings are stored in `settings.json` in main, per app install (not per
account). The detail header names the scope of each destination; stopped shows
are the one account-scoped list.

## 10. Focus rules

Ported from Beacon; these are the invariants every screen must keep.

1. Every interactive element has `data-focus` and `tabIndex={-1}`. Disabled
   elements must actually be `disabled`, so focus cannot park on them.
2. A horizontally scrolling shelf has `data-focus-row` on its track. A grid also
   has `data-focus-row`; its visual lines are the rows.
3. Horizontal moves never leave the row unless the elements overlap vertically.
   At the right edge, focus jumps to the first item of the next row.
4. Left moves to the previous item, and at the leftmost item of any carousel it
   opens the rail. Right moves to the next item and, at a row's end, jumps to
   the first item of the next carousel; the last carousel stays put. Menu
   (`m` / Y / Start) also focuses the rail, and Right from the rail returns to
   the last content control.
5. Up/down do not cross between the rail and content.
6. Dialogs, menus and the on-screen keyboard pass a `scope` to `move()`, so focus
   cannot escape. Search keeps Left/Right between its keyboard and results.
7. Settings uses `data-focus-enter` on a master item to name the pane Right
   enters, and `data-focus-return` on the detail to name the selected master
   item Left returns to. `data-focus-group` keeps Up/Down inside the master or
   the detail; Left inside a horizontal row still stays in that row.
8. Real DOM focus follows the highlight; text inputs, `:focus-within` and
   accessibility depend on it.
9. Focus is set in `useLayoutEffect` before paint. A page transition snapshots
   the screen after commit, so a passive effect would capture no highlight.
10. Back restores the previous route's focus and scroll. If the saved element is
    gone, focus the screen's first candidate.
11. The player does not use the focus engine. It has its own explicit
    bar/panel/scrub state machine and `tabIndex={-1}` controls.
12. Up/down stay in the scroller that holds focus while it still has a row in
    that direction, so pinned chrome never takes an Up that belongs to a row
    scrolled out of sight. Down pivots the row it lands on to the top; Up only
    reveals a row that is off screen, so a row already visible stays put.

## 11. Control map

| Action | TV remote / keyboard | Gamepad |
|---|---|---|
| Move | Arrows, OK pad | D-pad / left stick |
| Select | Enter, Space, OK | A |
| Back | Escape, Backspace, GoBack | B |
| Menu / player controls | `m` | Y / Start |
| Search | `/` | rail |
| Previous / next month (calendar) | PageUp / PageDown, `[` / `]` | LB / RB |
| Seek −10 s / +10 s; hold to scrub | player only: ← / → | player: ← / → |
| Seek −60 s / +60 s | — | LT / RT |
| Chapter skip (player) | — | LB / RB |
| Play/pause | MediaPlayPause | A in player |
| Fullscreen | F11 | — |
| Quit | Ctrl+Q, Esc/Backspace at root | B at root |

Outside the player, Menu focuses the left rail; inside the player it shows the
control bar.

Input stops when the window loses focus; held buttons are cleared on blur.
Typing in a real input suppresses navigation except Escape. Escape, Backspace and
a remote's Back close the player immediately; gamepad B steps through the
player's panel, scrubber and chrome first.

## 12. States and copy

| State | UI |
|---|---|
| First paint, no cache | skeleton after 300 ms; title/art from the selected tile when available |
| Refresh with cache | content stays; `Updating…` pill after 1.5 s |
| Offline with cache | content stays; `You're offline` pill |
| Offline, no cache | error screen: `Can't reach <ServerName>.` with `Try again` |
| Empty library | `Nothing here yet.` + one sentence about the library |
| Empty search | `Nothing matches "<query>".` |
| Missing item | `This item is no longer in the library.` + Back |
| Playback error | `Couldn't start this video.` + `Try again` / `Back` |
| Session rejected | return to sign-in with `Your session expired. Sign in again.` |
| Sign out | modal: `Sign out of <user>?` Cancel / Sign out |

The status pill is never focusable and never takes a d-pad press.

## 13. Accessibility

- Every control is a real `<button>` or `<a>`; focus is real DOM focus.
- `aria-current="page"` on the active rail item; `aria-selected` on tabs;
  `aria-expanded` on panels and See More.
- Tiles announce title, year/runtime, progress and watched state through their
  text content; artwork is `alt=""` because the title is adjacent.
- Minimum contrast 4.5:1 for body text, 3:1 for large titles and focus rings.
- Reduced motion disables page transitions, row pivot animation and tile scale.
- No information is carried by colour alone: watched has a check, progress has a
  bar plus position, favourites has a filled heart.
