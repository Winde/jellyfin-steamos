# Calendar

Status: implemented in the TV client. This is a client feature, not a Jellyfin
API feature; the server only supplies item data.

The calendar answers three questions:

- **What is new?** Series premieres (S01E01) from TVmaze, with their network,
  without any API key.
- **What is happening for the shows I have?** Episodes in the library, grouped
  into one card per show per day, with a clear state: *in library*, *missing*,
  *coming up*, *not in library*.
- **What can I watch at home?** US digital release dates for films — rent, buy
  or streaming — from TMDb, when a key is configured.

The screen is a month grid with the selected day beside it. The Home shelf is a
strip of days that have releases.

## 1. Where it appears

| Surface | Behaviour |
|---|---|
| Rail **Calendar** | Opens the month view. Hidden while the feature is off. |
| Home shelf **Upcoming** | One card per day that has a release, one card per show on that day. No empty days. Managed in Settings → Home & menus → Shelves. |
| Settings → Calendar | Master switch, default view, week start, TVmaze, TMDb key, networks, statuses, hidden titles, interested titles, source state, clear cache. |

**Off** hides the rail entry and the Home shelf, drops the route back to Home and
stops calendar reads. Nothing is deleted: cached months stay for when it is
turned back on.

The Home shelf is the calendar's only Home row. There is no separate "Your
calendar" shelf; when the feature is off, Home has no Upcoming row.

## 2. The month screen

```
┌ Calendar ─────────────────────────────────────────────────────────────┐
│  NOV 2026 · All releases · 12 cards   ‹  Today  ›  All|New series|Movies  Filters│
│  MON   TUE   WED   THU   FRI   SAT   SUN      TODAY · SUN 29 NOV   1 show│
│  ┌───┬───┬───┬───┬───┬───┬───┐              ┌───────────────────────┐│
│  │   │   │   │   │   │   │ 1 │              │ [art] Demo Series     ││
│  ├───┼───┼───┼───┼───┼───┼───┤              │       2 episodes  [IN]││
│  │ 2 │ 3 │ 4 │ 5 │ 6 │ 7 │ 8 │              └───────────────────────┘│
│  ├───┼───┼───┼───┼───┼───┼───┤                                       │
│  │ 9 │10 │11 │12 │13 │14 │15 │                                       │
│  ├───┼───┼───┼───┼───┼───┼───┤                                       │
│  │16 │17 │18 │19 │20 │21 │22 │                                       │
│  ├───┼───┼───┼───┼───┼───┼───┤                                       │
│  │23 │24 │25 │26 │27 │28 │29 │                                       │
│  └───┴───┴───┴───┴───┴───┴───┘                                       │
└───────────────────────────────────────────────────────────────────────┘
```

- **Month grid**: seven columns, one cell per day. A cell shows the day number,
  the number of releases, and up to three tiny posters. Empty days are muted, not
  hidden: the month still reads as a calendar.
- **Selected day**: a side panel with one card per title. A single release gets a
  full card; two or three use two columns; more continue as a three-column grid.
  Every release is rendered and the panel scrolls; there is no "+N more" on this
  side. Each card carries the poster, title, "2 episodes" / "New series" /
  "Digital release", the network or service, and the status pill. A show with
  several episodes that day is one card, never one card per episode.
- Releases on the same day are ordered by importance: followed titles first, then
  the viewer's library, then source popularity (TMDb popularity or TVmaze
  weight), then status, then title. The most important release gets the large
  mosaic tile and the first card.
- Focusing a day updates the side panel immediately. Pressing A on a day moves
  focus into that panel.
- The first paint is a skeleton of the month grid and the selected-day panel. A
  reload of the same month (settings, filters, a manual refresh) keeps the cards
  on screen with an **Updating…** note; paging or switching view loads the new
  range behind the same shell.
- Changing month, view, filters or the Home shelf setting never moves focus away
  from the control that was used.
- **All** shows every release; **New series** keeps only S01E01 premieres;
  **New seasons** keeps S02+E01 from TVmaze and from the shows in the library,
  unless that month's library episodes already include the season earlier;
  **Movies**
  shows US digital release dates for films — rent, buy or streaming — from TMDb.
  The view is a device default in Settings and a switch on the screen.
- **Filters** opens an inline status panel (in library, missing, coming up, not
  in library) plus each source's state. At least one status stays selected.
- `‹` / `Today` / `›` page one month. Shoulder buttons (LB/RB) page too, as do
  PageUp/PageDown and `[`/`]` on a keyboard. Paging from the toolbar keeps focus
  on the pager; paging with the shoulder buttons while a day is focused follows
  the month. The range is three months back and twelve forward.
- Selecting a row:

| Event | Action |
|---|---|
| Episode with a file or a virtual placeholder | Episode page (Play only when a file exists) |
| A day card for a show with several episodes, or a premiere | Series page |
| Title outside the library, or a film | Detail sheet: poster, network or digital date, status, **Add to Upcoming**, **Open in calendar**, **Hide this title**, Close |

`Hide this title` is local and reversible in Settings → Calendar → Hidden titles.
It never marks anything watched. **Add to Upcoming** is local too: it marks the
title as followed and puts its release on Home even when the shelf is set to
"My shows only". Followed titles carry a ★ in the month cell, the selected-day
card and the Home day card, and appear in Settings → Calendar → Interested
titles with a Remove action.

When a trailer exists, the details sheet and an in-library page show **Watch
trailer**. It opens a dialog with the embedded YouTube player. The trailer is
looked up when the sheet opens: the library's `RemoteTrailers` first (localized,
and covering library titles), then TMDb's `/videos` endpoint when a key is
configured. A title with neither has no trailer action, so a missing trailer is
never a broken button.

The packaged renderer is served over a loopback HTTP origin
(`http://127.0.0.1:<port>`) instead of `file://`. YouTube rejects an embed that
arrives without a Referer (error 153), and a `file://` page has no origin to
send. The iframe also carries the matching `origin` parameter from
`window.location.origin`. The loopback server answers GET and HEAD for the built
renderer files only, on an ephemeral loopback port.

## 3. Sources

### 3.1 Jellyfin library (always on)

`calendarLibraryEpisodes(from, to)` reads the account's episodes for the month:

```
GET /Items?recursive=true&includeItemTypes=Episode
    &excludeLocationTypes=Virtual&minPremiereDate=…&maxPremiereDate=…
    &fields=…&enableUserData=true&enableImages=true&limit=500
GET /Items?recursive=true&includeItemTypes=Episode&locationTypes=Virtual
    &minPremiereDate=…&maxPremiereDate=…
    &fields=…&enableUserData=true&enableImages=true&limit=500
```

Files and virtual items are both needed: the second call is how a missing or
unaired episode is known at all.

`calendarSeriesProviders()` reads up to 2,000 visible series with
`ProviderIds.Tmdb/Tvdb/Imdb`. Those ids matche external premieres to the library.

The same items can carry `RemoteTrailers`. The trailer lookup reads that field
for the episode or its series and accepts only YouTube links, so servers whose
metadata providers already attached a trailer need no external key.

### 3.2 TVmaze (default, no key)

One request to `https://api.tvmaze.com/schedule/full`, cached for 6 hours. The
response is filtered to season starts (`number === 1`) inside the requested
month:

- S01E01 becomes a **New series**; S02+E01 becomes a **New season N**.
- Each event carries title, poster, episode still, summary, `network` /
  `webChannel`, and `externals.themoviedb/thetvdb/imdb` for matching.
- No account, no key, no user input.

Attribution is required and the data is CC BY-SA; see §10. The endpoint lists
**future** episodes, so a premiere that already aired before the app first ran
is not in TVmaze's answer. The library and optional TMDb cover past months.

### 3.3 TMDb (optional)

The same key covers series premieres and movie digital dates. It is optional and
stored in `secrets.bin` with the same protection as the Jellyfin token. It never
enters `settings.json`, the renderer or logs. Both an API key and a v4 read token
are accepted.

**Series premieres.** One discover call per selected network for the month:

```
GET https://api.themoviedb.org/3/discover/tv
    ?with_networks=<id>&first_air_date.gte=<month start>&first_air_date.lte=<month end>
    &sort_by=popularity.desc&include_null_first_air_dates=false&language=en-US&page=1
```

It adds TMDb-only catalog entries and the network filter. TMDb returns at most 20
titles per network per page; this feature asks for one page. A premiere outside
that top 20 for its network can be missing from TMDb, but TVmaze does not have
that ranking cap.

**Movie digital dates.** The movie source is US-only:

```
GET https://api.themoviedb.org/3/discover/movie
    ?with_release_type=4&region=US&release_date.gte=<month start>&release_date.lte=<month end>
    &sort_by=popularity.desc&language=en-US&page=1..3
GET https://api.themoviedb.org/3/movie/<id>/release_dates
```

Discover supplies up to 60 candidates per month (three pages) sorted by
popularity. The date on a discover row is the film's primary release date, not
necessarily the Digital one, so every candidate is checked against its own
release dates; only the first US type-4 date becomes a card. That drops
theatrical-only entries and films that were rentable earlier, and a later
digital re-release or streaming pickup does not bring a film back into the
calendar. Per-film release dates are cached for a week; the discover pages for
six hours.

The card says **Digital release** and carries the date, not a streaming service.
TMDb's type 4 is the first legal at-home date, which can be rental, purchase or
streaming; it is not the later "included with Netflix" date. TMDb does not
publish a reliable future service for that date. Without a key, the Movies view
is empty and the source row is Off.

The optional key also resolves YouTube trailers for titles outside the library:

```
GET https://api.themoviedb.org/3/movie/<id>/videos
GET https://api.themoviedb.org/3/tv/<id>/videos
```

An official YouTube trailer wins over a teaser and an unofficial trailer; other
sites and video types are ignored. The lookup runs only when a trailer action is
needed and is cached in memory for 30 minutes.

## 4. Matching and deduplication

Duplicates are treated as a bug, not as a safe fallback. Identity is built from
strong ids first:

```
show:    tmdb > tvdb > imdb > exact title (only when unique)
episode: <show> + s<season>e<episode>
film:    tmdb id, one card per film per day
special: excluded (season 0)
```

- The library's `ProviderIds`, TVmaze's `externals` and TMDb's numeric id are
  joined. When a source matches a library series, the event is bound to that
  series and hidden/stopped filters apply to both.
- Films are kept out of the series merge entirely. A film and a series with the
  same title are never one card; a film keeps `unit: 'movie'` and its TMDb id.
- The same episode from TVmaze and TMDb is one event. A show with two episodes
  on one day is one card with `episodeCount = 2`. Two days are two cards.
- The library wins its fields: status, air date, artwork, progress. TVmaze fills
  a missing date, art or network. TMDb fills the rest.
- A title fallback is used only when the external event has no ids **and**
  exactly one library series has that normalized title. Two shows with
  conflicting ids are never merged, even with the same title; that is not a
  duplicate but two different shows.
- A premiere bound to a library series stays **Coming up** until an episode
  exists; it does not become "In library" just because the series is.
- Series-level TMDb entries are normalized to S01E01 and collapse into the
  TVmaze/library episode when it exists.
- A source's season start is only a new season when the month's library
  episodes do not already include that season earlier. Jellyfin may number a
  season's specials differently (for example E3/E4 before the source's E1); the
  source's E1 is then a duplicate and is dropped, leaving the library's own
  releases for that season.

## 5. Status rules

Computed on every read; nothing is written to Jellyfin.

| Aired | In library | Playable file | Status | Strip |
|---|---|---|---|---|
| future | no | — | `upcoming` | Coming up |
| future | yes | no | `upcoming` | Coming up |
| future | yes | yes | `available` | In library |
| past | yes | no | `missing` | Missing |
| past | yes | yes | `available` | In library |
| past | no | — | `outside` | Not in library |

`available` means a file exists, not that it was watched. Watched and progress
are separate indicators. A stopped series is hidden with the same local signal
as *Your shows*.

Films are `upcoming` before their digital date and `outside` after it. They are
not bound to a library film: a film already in the library is playable today, so
the card is about its digital release, not about ownership.

## 6. Home: Upcoming

- One card per day that has at least one release. Days with nothing are not
  rendered, so the strip is a schedule, not a fixed 14-slot calendar.
- **My shows only by default.** Titles outside the library appear on Home only
  when **Settings → Calendar → Home shelf → My shows + new series** is selected,
  **or** when they were added with **Add to Upcoming** from their sheet. The
  calendar's New series view is unaffected.
- The count is **releases**, not episodes: two episodes of one show on a day is
  "1 release".
- Up to two distinct posters per card. A repeat of the same show does not fill
  both slots. The two posters are the two most important releases on that day,
  using the same order as the calendar.
- A film has no library series, so it appears on Home only when followed with
  **Add to Upcoming**. The My shows + new series switch is about series; it does
  not add every film.
- The digest covers 28 days ahead and stops after 14 day cards. It reads cached
  months only and is budgeted at **250 ms** inside `JellyfinClient.home()`. A
  missing month starts a background refresh and returns no row for that paint;
  the next Home read shows it.
- **Endless scroll.** Focusing one of the last three day cards, or scrolling
  near the right edge, asks for the next 28-day batch. Four skeleton cards stay
  in the strip while a month that was never cached is fetched; the batch then
  replaces them. The cursor starts at the first day the previous batch had to
  leave out, so a dense first window is not skipped. Empty windows are skipped
  automatically; after six empty batches (about half a year) the strip stops
  instead of walking years of calendar.
- Selecting a card opens a **day sheet** with every release the card counted.
  The sheet uses the shelf's own rule (My shows only, plus followed titles, with
  the same status and network filters that produced the card), not the
  calendar's saved view. Switching the calendar to New series or Movies can
  therefore never leave it empty on a day the card showed.
- Every release in the day sheet opens the same **details sheet** inside it,
  whether it is a virtual library episode or a title from an external source.
  The first click never closes the day sheet. When the title has a trailer, the
  details sheet also offers **Watch trailer** (see §2). From the details sheet:
  **Open episode** / **Open series** opens the library page, and **Open in
  calendar** opens that month and day; either closes the day sheet and
  navigates. **Close** returns to the day list. This keeps the dialog depth the
  same whichever source the release came from.
- The day sheet's own **Open in calendar** goes straight to the month view
  without opening a title first. Closing the day sheet returns focus to the card
  that was opened.

## 7. Settings

`Settings.calendar` (device-wide):

```ts
interface CalendarSettings {
  enabled: boolean            // default true
  view: 'all' | 'premieres' | 'seasons' | 'movies'   // default 'all'
  weekStart: 'monday' | 'sunday'
  hiddenNetworks: string[]   // network names to hide; empty = all
  statuses: CalendarStatus[]  // visible statuses; empty = all
  tvmaze: boolean             // default true; needs no key
  homePremieres: boolean      // default false; new series on Home
}
```

Hidden titles are per account and stored in `calendar-hidden.json`:

```json
{ "version": 1, "accounts": { "<serverId>:<userId>": [{ "id": "…", "title": "…" }] } }
```

Interested titles are per account too, in `calendar-interest.json`:

```json
{ "version": 1, "accounts": { "<serverId>:<userId>": [{ "id": "tmdb:9001", "title": "The Far Shore", "ids": { "tmdb": "9001" } }] } }
```

Networks are **names**, collected from the calendar data, not a fixed TMDb list.
Settings → Calendar → Networks lists every name seen in cached months with a
count and an On/Off switch; every network is shown by default, and switching
one off hides its releases. **Show all** clears the list. A network you follow
with **Add to Upcoming** stays visible even if its network is filtered out.

## 8. Cache

| Data | Memory | Disk | Policy |
|---|---|---|---|
| Merged events, one entry per month | 5 min | `calendar-cache.json`, per `serverId:userId` | Up to 12 months, oldest evicted |
| TVmaze full schedule | 6 h | — | One request per session window |
| TMDb per network/month | 6 h | — | Refetched after restart |
| TMDb movie discover pages/month | 6 h | — | Up to 3 pages, popularity order |
| TMDb per-film release dates | 7 days | — | US type-4 dates, region-keyed |

- Atomic writes, mode `0600`, account-scoped, cleared on sign-out.
- `content:changed` clears all months.
- A failed refresh keeps the cached month and labels the feed stale.
- Hiding a show, stopping a series or clearing the cache drops the month cache
  so the next read is authoritative.

## 9. API surface

```ts
interface JellyfinApi {
  calendar: {
    feed(range: { from: string; to: string; view: 'all' | 'premieres' | 'seasons' | 'movies' }): Promise<CalendarFeed>
    digest(): Promise<CalendarDigest | null>
    digestPage(from: string): Promise<CalendarDigest | null>
    day(day: string): Promise<CalendarDay | null>
    sources(): Promise<SourceStatus[]>
    hidden(): Promise<CalendarHiddenEntry[]>
    hide(entry: CalendarHiddenEntry): Promise<CalendarHiddenEntry[]>
    unhide(id: string): Promise<CalendarHiddenEntry[]>
    interest(): Promise<CalendarInterest[]>
    setInterest(entry: CalendarInterest, on: boolean): Promise<CalendarInterest[]>
    networks(): Promise<CalendarNetwork[]>
    clearCache(): Promise<void>
    setTmdbKey(key: string | null): Promise<SourceStatus>
    hasTmdbKey(): Promise<boolean>
  }
  trailers: {
    /** YouTube trailer for a calendar release or a library item, or null. */
    find(query: TrailerQuery): Promise<Trailer | null>
  }
}
```

`CalendarFeed.days` is sparse: it contains only days with events. Channels are
`calendar:feed`, `calendar:digest`, `calendar:digestPage`, `calendar:day`,
`calendar:sources`, `calendar:networks`, `calendar:hidden`, `calendar:hide`,
`calendar:unhide`, `calendar:interest`, `calendar:setInterest`,
`calendar:clearCache`, `calendar:setTmdbKey`, `calendar:hasTmdbKey` and
`trailers:find`.

### Files

| Concern | File |
|---|---|
| Month orchestration, cache, digest | `src/main/calendar/service.ts` |
| Library mapping, IDs | `src/main/calendar/library.ts` |
| TVmaze premieres | `src/main/calendar/tvmaze.ts` |
| Optional TMDb premieres and movie digital dates | `src/main/calendar/tmdb.ts` |
| Trailer lookup and YouTube link parsing | `src/main/trailers.ts` |
| Identity merge and field precedence | `src/main/calendar/merge.ts` |
| One card per show per day | `src/main/calendar/group.ts` |
| Per-month cache, hidden list | `src/main/calendar/{cache,hidden,interest}.ts` |
| Screen, month grid, day list | `src/renderer/src/screens/Calendar.tsx`, `src/renderer/src/calendar/*` |
| Home day sheet | `src/renderer/src/calendar/DaySheet.tsx` |
| Shared types and day/month helpers | `src/shared/{calendar,day}.ts` |

## 10. Limits and gaps

- **TVmaze horizon.** `/schedule/full` only carries episodes with announced air
  dates. A November 2026 check found new-series premieres for 22 shows in
  November, 44 in December, 20 in January, 8 in February, 1 in March and none in
  April onward, while ordinary episodes continued into 2028. Nothing is broken:
  broadcasters simply have not announced that far ahead. TMDb can add its own
  announced titles, but no source has a reliable twelve-month premiere calendar.
  The TVmaze source status reports its latest announced date, and paging covers
  twelve months so an empty far month is visible instead of blocked.
- **New seasons are library and TVmaze.** TVmaze supplies every season start
  (`number === 1`) it has scheduled, so an external show's S02E01 appears too.
  TMDb discover only knows a show's first air date; it adds new series, not new
  seasons.
- **Movie dates are US digital dates.** The Movies view, and films in All, is
  US-only and uses TMDb release type 4 — the first legal at-home date, which may
  be rental, purchase or streaming. It is not the later subscription date and
  names no service. A film outside the top 60 by popularity for the month can be
  missing. A TMDb key is required; the series key is reused.
- **Home window.** Upcoming starts with 28 days and extends in 28-day batches as
  the strip is scrolled; a followed show appears when its date reaches the
  loaded part of the strip. The calendar and its ★ show it immediately.
- **TMDb caps.** One discover page per network for series (20 titles); up to
  three pages per month for films (60 candidates before release-date filtering).
- **Library matching cap.** 2,000 series with provider ids.
- **No Simkl or Trakt adapter yet.** They would add monthly archives and
  premiere calendars; the merge layer is already source-agnostic.
- **Anime absolute numbering is not mixed with TV season/episode.** Anime is out
  of scope for this calendar for now.
- **No request action** until the Seerr provider ships.
- **Trailers are library or TMDb only.** The client does not scrape YouTube
  search: a title outside the library needs the optional TMDb key, and a library
  title needs `RemoteTrailers` from the server's metadata providers. When neither
  has one, the trailer action is simply absent. Only YouTube is embedded.
- **Month paging** is limited to −3/+12 from the current month.
- **Attribution.** TVmaze data is CC BY-SA and must be credited; TMDb requires
  its own notice. Both are shown in About and listed here.

## 11. Tests

- `src/shared/day.test.ts` — day arithmetic, month grids, month keys, ranges.
- `src/main/calendar/group.test.ts` — one card per show per day, premieres only,
  later-season starts, a source season start the library already has earlier,
  duplicate premieres, status priority, specials, and films kept separate from
  series.
- `src/main/calendar/merge.test.ts` — one event across two sources, library
  binding, conflicting ids kept apart, date precedence, library-only dates, and
  a stale source season start dropped once the library has that season earlier.
- `src/main/calendar/service.test.ts` — per-month grouping, sparse days, status
  filters, hidden/stopped, sparse digest, batch cursors, month cache reuse,
  TVmaze keyless premieres, TMDb failure isolation, an interested show joining
  Home while the shelf stays "My shows only", the Home day sheet matching its
  card, and a film on its first digital date with theatrical-only and re-release
  dates dropped.
- `src/main/trailers.test.ts` — YouTube link forms, library-first lookup, the
  series fallback for an episode, TMDb ranking and auth, and the no-key answer.
- `src/main/renderer-server.test.ts` — the loopback renderer server, asset MIME
  types, HEAD, method refusal, path-traversal refusal and loopback binding.
- `src/renderer/src/lib/trailer.test.ts` — the embed URL carries the app origin
  and omits an opaque `file://` origin.
- `src/renderer/src/calendar/DayStripRow.test.tsx` — skeleton cards while a
  batch loads, focus-near-the-end prefetch, empty-window skipping, and the focus
  handoff from a loading card to the first new day.
- `src/renderer/src/calendar/DayPanel.test.tsx` — all releases rendered with no
  "+N more", and the one/two/three-card scaling.
- `src/renderer/src/calendar/DaySheet.test.tsx` — every release behind a Home
  day card, the calendar action, focus landing on the first release, and the
  empty state.
- `src/renderer/src/calendar/EventSheet.test.tsx` — the same details step for a
  library series, a virtual episode and an external title, each navigation
  action, and the trailer action that appears only when a lookup found one.
- `src/renderer/src/screens/Calendar.test.tsx` — current month fetch, one card
  per show, a Home day kept selected when this view has no release on it, New
  series refetch, Movies tab and film sheet, bumper month paging, pager/menu
  focus, no released strip.

## 12. Attribution

- Premiere data from [TVmaze](https://www.tvmaze.com/) is used under CC BY-SA.
- Optional series and movie data from TMDb: this product uses the TMDb API but
  is not endorsed or certified by TMDb.
- Trailers are played by the embedded YouTube player
  (`youtube-nocookie.com`); trailer availability and metadata come from the
  Jellyfin library or TMDb, never from YouTube search.
