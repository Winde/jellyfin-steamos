# Implementation plan

Status: implemented in 0.1.x for movies and TV; see the README for what ships.

## 1. What we are building

An unofficial, TV-first Jellyfin client for a big screen and a simple remote.

The first release covers the parts a household actually uses on a TV:

- connect to a Jellyfin server on the LAN and sign in;
- browse Movies, Series and Collections;
- continue watching, next up, recently added and favourites;
- movie, series, season and episode pages;
- play video with resume, subtitles, audio tracks, quality, speed and next-episode autoplay;
- mark favourites and watched/unwatched;
- search with a d-pad keyboard;
- a left navigation rail over a row-based home screen, exactly like `beacon-linux`.

Out of scope for v1: Live TV/DVR, music, books, photos, SyncPlay, downloads,
remote control of other sessions, trailers outside the calendar's YouTube
lookup, and HDR-specific colour tuning. They
are good v2/v3 candidates and the data layer is not designed to block them.

The reference UX is `beacon-linux`: a permanent icon rail on the left, screens
made of horizontal rows, a focus engine that works with a d-pad, keyboard or
gamepad, and a full-screen player with a d-pad control bar. We mirror that shape
rather than invent a desktop Jellyfin UI.

## 2. Product principles

1. **Ten-foot first.** Every control must be reachable and readable from a sofa.
   No hover-only actions, no tiny targets, no text below roughly 0.78rem at the
   design size.
2. **One navigation model.** A d-pad/arrow key moves spatially. Enter/A selects.
   Back/B goes back. Mouse and touch work, but are not the design target.
3. **Rows, not pages of chrome.** The home screen is a stack of shelves. A
   detail page is a pinned header plus rows or a grid. Nothing needs a top bar.
4. **Paint before the network.** The last home screen and recently opened
   detail pages come from disk, then revalidate. A slow server never blocks the
   first frame.
5. **Never lose the viewer's place.** Back restores the previous screen's focus
   and scroll. Closing the player returns to the card that started it. Resume
   points survive crashes and offline periods.
6. **The renderer holds no account token.** API calls and tokens stay in the
   main process. Media URLs are the one documented exception (see §7.7).
7. **One code path for every input.** Remote, keyboard and gamepad emit the
   same actions; screens never branch on the source.

## 3. What we take from beacon-linux

Port, adapt, and keep the tests:

| Beacon module | Destination | Change |
|---|---|---|
| `src/renderer/src/nav/focus.ts` | `src/renderer/src/nav/focus.ts` | Add poster/landscape row handling only if needed. Keep geometry, rail special case, row wrap, pivot. |
| `src/renderer/src/input/useInput.ts` | `src/renderer/src/input/useInput.ts` | Add TV-remote key names (`GoBack`, `BrowserBack`, `MediaPlayPause`, `MediaStop`). |
| `src/renderer/src/App.tsx` route stack | same | Replace Beacon routes with Jellyfin routes; keep hidden-mounted routes and focus memory. |
| `NavRail`, `Row`, `Tile`, `ScreenScroll`, `Skeleton` | `components/` | Tile gains `poster` and `landscape` shapes; rail sections change. |
| `styles.css` | `styles.css` | New palette, poster sizes, same scale/gutter/focus conventions. |
| `HomeStore`, `PageStore`, `TtlCache`, `useAsync` | main/renderer | Re-key by server + user; same atomic writes and stale-while-revalidate. |
| `progress-queue.ts` | `main/progress-queue.ts` | Send Jellyfin session progress instead of Beacon mutations. |
| Main window/security/zoom | `main/index.ts` | Keep fullscreen, 1280×800 design zoom, sandbox, no navigation. |
| Player chrome/state machine | `screens/Player.tsx` | New media session hook for Jellyfin; same controls and Up Next behaviour. |

Beacon is MIT. When code is copied, keep its copyright notice and add an
`ACKNOWLEDGEMENTS.md` entry plus the MIT text. Do not copy Beacon's API client,
GraphQL queries, or Critical Role-specific copy.

## 4. UX blueprint

The detailed spec is in [ux.md](ux.md). The short version:

### Shell

- Permanent icon rail, collapsed to 64 px, expands to 232 px while focused.
- Home, Browse, Favourites, Search. Footer: current user/server, Settings,
  version, Sign out.
- Content reserves the collapsed rail width so rows never shift.
- Screens are a stack. The top route is visible; older routes stay mounted with
  their scroll and focus. Player, dialogs and the on-screen keyboard are
  overlays outside the stack.

### Home

A single vertical scroller of rows. No hero for v1, matching Beacon's current
Home (Beacon still ships a `Hero` component but does not render it).

Recommended order:

1. **Continue watching** — `/UserItems/Resume`, mixed movies and episodes, landscape.
2. **Next up** — `/Shows/NextUp`, episodes, landscape.
3. **My media** — user views/libraries, wide cards with item counts.
4. **Recently added movies** — `/Items/Latest` per movie library, posters.
5. **Recently added episodes** — `/Items` episodes sorted by `DateCreated`, landscape.
6. **Favourites** — `/Items?Filters=IsFavorite`, mixed shapes.
7. Optional genre shelves in v2.

Empty rows are omitted. A brand-new account sees My media, Recently added and
Favourites; no empty Continue watching heading.

### Browse

- Tabs generated from the server's user views: Movies, Series, Collections
  (box sets), plus any other video library. No hard-coded "series vs
  collections" split like Beacon, because Jellyfin libraries are user-defined.
- Sort row: Newest, Oldest, A–Z, Z–A (mirrors Beacon's four).
- Poster grid, 6 across at 1080p (fluid `auto-fill`), each tile focusable.
- v2 filter row: genre, year, rating, watched/unwatched.

### Detail pages

- **Movie:** backdrop header, title, year · runtime · rating · genres, clamped
  overview with See More, Play/Resume, Start over, Favourite, Watched. Rows:
  Cast, More like this, Collection (if in a box set).
- **Series:** backdrop header, title, season count, rating, overview, Favourite,
  Play/Resume (resolves to Next Up), season tabs, episode grid. Focus starts on
  the season tabs when there is more than one season, else on the first episode.
- **Season:** episode list without repeating the series header.
- **Episode:** backdrop/thumbnail, series eyebrow link, S1E2 · runtime · air
  date, overview, Play/Resume, Start over, View series, Favourite, Watched.
  Rows: Next episode, More from this season.
- **Collection/box set:** header and poster grid.

### Search

- No native text field for pad input. A 6-column on-screen keyboard plus live
  results, as in Beacon.
- Physical keyboards type directly (capture phase); the field is a display, not
  an input.
- Results grouped: Movies, Series, Episodes, Collections, People (v2).
- Debounce 220 ms, minimum 2 characters, stale results visible while refreshing.

### Player

Full-screen overlay, not a route. Same control grammar as Beacon:

- D-pad left/right seeks ±10 s while the bar is unfocused; LT/RT seeks ±60 s.
- Up (or menu/Y/Start) shows the control bar; left/right moves between controls.
- Paused, Up enters the scrubber; left/right moves a preview marker; A jumps;
  A again plays.
- Controls: Back, Play/Pause, Subtitles, Audio, Quality, Speed.
- Menus: subtitles (Off + server text tracks), audio (server tracks), quality
  (Auto, 4–120 Mbps, No limit), speed (0.75–2×).
- Up Next card in the last 15 s: A plays it, B keeps watching. Autoplay on end
  when the viewer has not dismissed it.
- The quality menu names the current stream method (Direct play / Direct stream /
  Transcoding) separately from Auto.
- v2: Skip Intro via Jellyfin media segments; trickplay thumbnails while
  scrubbing.

### Onboarding and account

- **Server step:** discovered servers (UDP 7359) and a manual address field.
  Validate with `/System/Info/Public`, show server name and version.
- **Sign-in step:** Quick Connect first (six-character code, approve in the
  Jellyfin web UI or mobile app), username/password fallback. Remember the
  server and user name.
- Switching user, switching server and signing out live in the rail footer and
  Settings. A full "Who's watching" profile picker is v2 because `/Users/Public`
  is not guaranteed to list users, and some servers hide it.

## 5. Focus and input model

Ported from Beacon, because it already behaves correctly on a TV:

- Focus is a DOM element, not React state. `data-focus` marks candidates;
  `.is-focused` plus real `document.activeElement` carry the highlight.
- Geometry is computed from viewport rectangles, so independent scrollers (the
  page, rows, rail libraries and Search results) share one coordinate system.
- Horizontal moves are bounded within a row, but not looped: Left at the
  leftmost item of any carousel opens the rail; Right at a row's end jumps to
  the first item of the next carousel. The last carousel stays put. Menu
  (`m` / Y / Start) also focuses the rail, and Right from the rail returns to the
  last content control.
- Up/down never cross between rail and content.
- Rows scroll horizontally just enough to reveal the target. Vertical moves
  pivot the focused row to a stable line under the pinned header.
- Dialogs and menus pass a `scope` so moves cannot escape them.
- Initial focus is set in `useLayoutEffect`, before paint and before a page
  transition snapshot.
- Back at the root quits the app. In the player, Escape/Backspace close it; the
  gamepad's B steps through an open panel, scrubber and the chrome first.

Input mapping is identical to Beacon plus TV-remote keys:

| Action | Remote / keyboard | Gamepad |
|---|---|---|
| Move | Arrows, remote d-pad | D-pad, left stick |
| Select | Enter, Space, OK | A / Cross |
| Back | Escape, Backspace, GoBack | B / Circle |
| Menu / show controls | `m` | Y / Start |
| Search | `/` | rail only |
| Seek ±1 min | — | LT / RT |
| Chapter skip | — | LB / RB |

Add `MediaPlayPause`, `MediaStop`, `MediaTrackNext/Previous` as aliases for
player actions. Remote keys vary by vendor; keyboard parity is the baseline.

## 6. Architecture

Same three-layer split as Beacon:

```
┌─────────────────────────────── Electron ───────────────────────────────┐
│  main process                                                          │
│    JellyfinClient      REST, auth, device profile, retries             │
│    SessionStore        server + user + token + device id (safeStorage) │
│    Discovery           UDP 7359 + manual URL + recent servers          │
│    HomeService         resume, next up, latest, favourites, views      │
│    LibraryService      browse, item, seasons, episodes, similar        │
│    PlaybackService     PlaybackInfo, URLs, subtitles, next episode     │
│    ProgressQueue       batched /Sessions/Playing/*, disk-backed        │
│    UserDataService     favourites, played/unplayed, resume             │
│    HomeStore/PageStore disk caches, account-scoped                     │
│    JellyfinEvents      WebSocket library changes, reconnect/keepalive  │
│                          │ IPC                                          │
│  renderer (React)        ▼                                             │
│    focus engine        spatial navigation from d-pad / stick / arrows  │
│    screens             onboarding, home, browse, detail, search, player│
│    hls.js              transcoded HLS playback                         │
└────────────────────────────────────────────────────────────────────────┘
```

### 6.1 Main process

- All HTTP through Electron `net.fetch` so system proxies and certificates are
  respected.
- One `JellyfinClient` holds the base URL, token, user id and device id. Every
  request adds a consistent `Authorization: MediaBrowser ...` header.
- Errors are normalized to a small set: `offline`, `unauthorized`, `not-found`,
  `server`, `playback`. The renderer never parses server problem details.
- Missing items return `null`, not a thrown error, so the renderer can show
  "not found" and forget the cached page.

### 6.2 Preload surface

```ts
interface JellyfinApi {
  auth: {
    session(): Promise<SessionInfo>
    servers(): Promise<ServerEntry[]>
    discover(): Promise<DiscoveredServer[]>
    addServer(url: string): Promise<ServerInfo>
    signIn(serverUrl: string, username: string, password: string): Promise<AuthStatus>
    quickConnectStart(): Promise<{ code: string; secret: string }>
    quickConnectPoll(secret: string): Promise<AuthStatus | null>
    switchUser(): Promise<void>
    signOut(): Promise<void>
    storage(): Promise<CredentialStorage>
  }
  catalog: {
    home(): Promise<HomeData>
    cachedHome(): Promise<HomeData | null>
    cachedPages(): Promise<CachedPages>
    browse(): Promise<BrowseData>
    library(id: string, sort: BrowseSort, start?: number): Promise<ItemPage>
    item(id: string): Promise<DetailData | null>
    series(id: string): Promise<SeriesData | null>
    season(id: string): Promise<SeasonData | null>
    episode(id: string): Promise<EpisodeData | null>
    search(query: string): Promise<SearchData>
  }
  favourites: { list(): Promise<Card[]>; toggle(id: string, on: boolean): Promise<void> }
  watch: { mark(id: string, watched: boolean): Promise<void> }
  playback: {
    open(id: string, options?: PlaybackOptions): Promise<PlaybackData | null>
    next(id: string): Promise<NextEpisode | null>
    start(report: ProgressReport): Promise<void>
    progress(report: ProgressReport): Promise<void>
    stop(report: StopReport): Promise<void>
    flush(): Promise<void>
  }
  app: {
    version(): Promise<string>
    platform(): Promise<string>
    quit(): void
    toggleFullscreen(): void
    initialItem(): Promise<string | null>
  }
  settings: { get(): Promise<Settings>; set(next: Partial<Settings>): Promise<Settings> }
}
```

No event channels in v1. Screens revalidate on focus, reconnect, route change and
an explicit refresh key, exactly as Beacon does. WebSocket user-data events are
v2.

### 6.3 Session and servers

Stored in `userData/session.bin`, encrypted with Electron `safeStorage`:

```ts
interface Session {
  serverUrl: string
  serverId: string
  serverName: string
  userId: string
  userName: string
  accessToken: string
  deviceId: string
}
```

- `deviceId` is generated once per install and persists across sign-ins. Jellyfin
  uses it to group playback sessions; reusing it keeps the dashboard tidy.
- A `servers.json` list keeps recent server URLs and display names, without
  tokens, for the onboarding screen.
- On launch, the stored session selects the first screen without a network call.
  `/Users/Me` confirms it behind the first frame; 401 returns to sign-in.
- Sign-out clears the token, home cache, page cache and in-flight progress queue
  for that account, but leaves other servers' entries alone.

### 6.4 Server discovery

- UDP 7359 broadcast: send `who is JellyfinServer?`, listen for JSON replies
  (`Address`, `Id`, `Name`). Do this in the main process with `dgram`.
- Manual URL entry accepts `host`, `host:port`, or a full `http(s)://` URL;
  normalize and validate with `/System/Info/Public`.
- Store the server's `Id` and reject a URL whose id changes, unless the user
  confirms it is a different server.

### 6.5 Caching and boot

Same pattern as Beacon, with Jellyfin data:

| Layer | Key | TTL / bound |
|---|---|---|
| Home memory | serverId + userId | 60 s, 4 entries |
| Detail memory | serverId + userId + itemId | 5 min, 40 entries |
| Search memory | serverId + userId + query | 5 min, 30 entries |
| Playback memory | serverId + userId + itemId + options | 5 min, 40 entries |
| `home-cache.json` | one slot for serverId + userId + schema version | atomic, mode 0600 |
| `page-cache.json` | LRU across movies/series/seasons/episodes | 2 MiB, 60 per kind |
| Progress queue | one file, events per serverId + userId | bounded 500 events |

- Boot reads session, home cache and page cache in parallel. No network on the
  first paint.
- Home and detail fetches keep cached data on screen and show a quiet
  "Updating…" pill after 1.5 s; failures keep the cached copy and label it
  offline.
- Cached data is account-scoped and deleted on mismatch, sign-out or schema
  change.
- Progress or watched changes bump a feed generation so an in-flight stale
  response cannot become the next cached Home.

### 6.6 Images

- Build URLs in main from `ImageTags`/`BackdropImageTags` and
  `ParentBackdropImageTag`:
  - poster: `/Items/{id}/Images/Primary?tag={tag}&maxWidth=440&quality=90`
  - backdrop: `/Items/{id}/Images/Backdrop/0?tag={tag}&maxWidth=1920&quality=90`
  - episode thumb: `.../Images/Thumb` or the parent's backdrop.
- Jellyfin image endpoints are usually public and return permissive CORS
  headers; no token is needed. If a server requires auth for images, add
  `api_key` or switch to the loopback media proxy described in the plan.
- The `tag` makes the URL immutable, so Chromium's HTTP cache can keep it.
- Preload the focused tile's neighbours one step left and right, as Beacon does.

### 6.7 Progress reporting

- One queued event per item per 10-second bucket, like Beacon.
- `POST /Sessions/Playing` when playback starts.
- `POST /Sessions/Playing/Progress` every 10 s and immediately on pause, seek,
  track change and app background.
- `POST /Sessions/Playing/Stopped` on close, error and natural end.
- Ticks: `PositionTicks = milliseconds × 10_000`.
- Include `ItemId`, `MediaSourceId`, `PlaySessionId`, `PlayMethod`,
  `PositionTicks`, `IsPaused`, `CanSeek`, `AudioStreamIndex`,
  `SubtitleStreamIndex`, `PlaybackStartTimeTicks`.
- Flush on window blur/hide/minimize, `powerMonitor` suspend/lock, and
  `before-quit` with a 2-second grace period.
- A queue that cannot reach the server stays on disk and retries with backoff.
  Jellyfin accepts a late `Stopped`; the next launch sends it before Home reads.

### 6.8 User data

- Favourite: `POST`/`DELETE /UserFavoriteItems/{itemId}`; optimistic UI, confirm
  with a re-read, restore on failure.
- Watched: `POST`/`DELETE /UserPlayedItems/{itemId}`; a watched mark also
  clears the resume point server-side.
- Unlike Beacon, Jellyfin's `UserData.Played` is authoritative, so no local
  watch-mark reconciliation is needed. The progress queue still covers positions.
- The Favourites row is server data. A local "move row" preference is optional
  and can wait; Beacon's row-position control is not required for v1.

## 7. Playback

This is the highest-risk area. The plan follows what Jellyfin actually returns,
not what the API docs suggest.

### 7.1 Runtime capability probe

On first launch, the renderer probes Chromium and sends the result to main:

```ts
const caps = {
  h264: MediaSource.isTypeSupported('video/mp4; codecs="avc1.640029"'),
  hevc: MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L153.B0"'),
  av1: MediaSource.isTypeSupported('video/mp4; codecs="av01.0.05M.08"'),
  vp9: MediaSource.isTypeSupported('video/webm; codecs="vp9"'),
  aac: MediaSource.isTypeSupported('audio/mp4; codecs="mp4a.40.2"'),
  ac3: MediaSource.isTypeSupported('audio/mp4; codecs="ac-3"'),
  eac3: MediaSource.isTypeSupported('audio/mp4; codecs="ec-3"'),
  opus: MediaSource.isTypeSupported('audio/webm; codecs="opus"')
}
```

The device profile is built from that result, so the app does not ask the server
to transcode HEVC to HEVC or to send a codec this Chromium cannot decode.

### 7.2 Device profile

```ts
const videoCodecs = ['h264', caps.hevc && 'hevc', caps.av1 && 'av1', caps.vp9 && 'vp9']
  .filter(Boolean)
  .join(',')
const audioCodecs = ['aac', 'mp3', 'opus', 'flac', 'vorbis', caps.ac3 && 'ac3', caps.eac3 && 'eac3']
  .filter(Boolean)
  .join(',')

{
  Name: 'Jellyfin TV',
  MaxStreamingBitrate: settings.maxBitrate,      // 120 Mbps default
  MaxStaticBitrate: settings.maxStaticBitrate,   // >= 100 Mbps
  DirectPlayProfiles: [
    { Container: 'mp4,mov,m4v', Type: 'Video', VideoCodec: videoCodecs, AudioCodec: audioCodecs },
    { Container: 'webm', Type: 'Video', VideoCodec: 'vp8,vp9,av1', AudioCodec: 'opus,vorbis' },
    { Container: 'mp3,aac,flac,opus,ogg,wav', Type: 'Audio', AudioCodec: 'mp3,aac,flac,opus,vorbis' }
  ],
  TranscodingProfiles: [
    {
      Container: 'ts',
      Type: 'Video',
      VideoCodec: 'h264',
      AudioCodec: 'aac',
      Protocol: 'hls',
      Context: 'Streaming',
      MaxAudioChannels: '2',
      MinSegments: 2,
      BreakOnNonKeyFrames: true
    }
  ],
  SubtitleProfiles: [
    // text tracks as external VTT; image subtitles must be burned in
    { Format: 'srt', Method: 'External' },
    { Format: 'subrip', Method: 'External' },
    { Format: 'ass', Method: 'External' },
    { Format: 'ssa', Method: 'External' },
    { Format: 'webvtt', Method: 'External' },
    { Format: 'vtt', Method: 'External' },
    { Format: 'pgssub', Method: 'Encode' },
    { Format: 'dvdsub', Method: 'Encode' },
    { Format: 'dvbsub', Method: 'Encode' }
  ]
}
```

The 0.3.0 profile adds a conditional `mkv` direct-play entry when the
`<video>` element can play Matroska. If that direct play fails, the player
retries through HLS at the same position. Transcoding uses fMP4 HLS with the
supported HEVC/AV1/VP9 codecs so the server can copy video instead of re-encoding
to H.264; the TS/H.264 profile remains as a fallback. Codec profiles guard H.264
profile/level, HEVC Main/Main 10, AV1 and HDR ranges. Transcoded audio uses the
device's channel count.

### 7.3 Negotiation

`POST /Items/{id}/PlaybackInfo` with:

```ts
{
  UserId,
  StartTimeTicks: resumeMs * 10_000,
  MaxStreamingBitrate: settings.maxBitrate,
  AudioStreamIndex,
  SubtitleStreamIndex,
  DeviceProfile,
  EnableDirectPlay: true,
  EnableDirectStream: true,
  EnableTranscoding: true,
  AllowVideoStreamCopy: true,
  AllowAudioStreamCopy: true
}
```

Outcomes:

- `MediaSources[0].SupportsDirectPlay && !TranscodingUrl` → build a static URL:
  `/Videos/{id}/stream?static=true&mediaSourceId={sourceId}&deviceId={deviceId}&api_key={token}`
  and play it in `<video>`.
- `TranscodingUrl` present → resolve it against the server URL and feed it to
  hls.js. Jellyfin returns a relative
  `/videos/{id}/master.m3u8?...&PlaySessionId=...` with `TranscodingContainer=ts`.
- DirectStream without a URL → use
  `/Videos/{id}/stream?static=false&mediaSourceId=...&container=mp4...` only if
  the container is supported; otherwise fall back to transcode.
- If direct play fails with a media error, retry once with
  `EnableDirectPlay: false, EnableDirectStream: false` and the same start time.

**Representative negotiation outcomes** (no server or item names recorded):

| Source under test | Result |
|---|---|
| MP4, H.264, AAC | Direct play supported, no transcode URL |
| MKV, HEVC, AAC | Direct play false; HLS transcode, `ts`, H.264/AAC, `PlaySessionId` returned |

### 7.4 Subtitles

- Text tracks: request external delivery, then load
  `/Videos/{itemId}/{mediaSourceId}/Subtitles/{index}/Stream.vtt?api_key=...`
  into a `<track>` (or a blob URL).
- Image tracks (PGS, DVDSUB): set `SubtitleStreamIndex` in PlaybackInfo and let
  the server burn them into the transcode. The player says "burned in" rather
  than pretending the track is toggleable.
- Selecting a subtitle stream renegotiates playback and resumes at the current
  position.
- Remember the chosen language per user; "Off" is a valid choice.

### 7.5 Audio and quality

- Audio track: renegotiate with `AudioStreamIndex`, resume at the current
  position. Jellyfin generally cannot switch audio in an open HLS session.
- Quality: map Auto and a short ladder to `MaxStreamingBitrate`, then renegotiate.
  Ladder: 4, 8, 12, 20, 40, 80, 120 Mbps and No limit. Show the current stream
  method separately from the selected cap.
- Preferred audio and subtitle languages are ordered; the first matching track
  wins. Subtitle languages also carry a default-on flag.
- Changing either shows the player's starting spinner for a beat and keeps the
  old audio until the new stream is ready where possible.

### 7.6 Up next

- `GET /Shows/NextUp?limit=1&seriesId={seriesId}` after playback data arrives.
- Show the card in the last 15 s; A plays it, B dismisses for the rest of the
  item, autoplay on `ended` if not dismissed.
- Replacing the player's item does not push a route, so Back returns to the card
  that started the run (same as Beacon).

### 7.7 Token handling and media URLs

Beacon keeps tokens out of the renderer. Jellyfin makes that harder because
`<video>` cannot send an `Authorization` header.

v1 decision: pass media URLs with `api_key` in the query, exactly as the
official web client does. Mitigations:

- The renderer loads no remote content and has a strict CSP; the API token is
  never in React state, logs or error messages.
- Catalog, auth and progress calls stay in main.
- The token is long-lived; it is not a password.

v2 option: an authenticated loopback proxy in main (`127.0.0.1` with a random
path prefix) that injects the header and streams ranges/HLS. That removes the
token from the renderer at the cost of a local HTTP surface. Do it only if the
security review asks for it.

### 7.8 Transcoding risk

Some sources may use containers or codecs Chromium cannot play directly. A server
can transcode that to H.264, which works, but costs CPU and may reduce quality.
Assume transcoding is needed until the capability probe says otherwise.
Mitigations, in order:

1. Prefer direct play when the probed container/codecs allow it, and only
   transcode what Chromium cannot play.
2. Cap the default bitrate at 120 Mbps and let the viewer raise it or choose No limit.
3. Measure transcode startup against a test server during M0; if it is slow,
   consider lowering segment length or using fMP4.
4. Keep the playback layer behind an interface (`WebPlaybackEngine`). A native
   mpv engine can be added later for native container/codec playback without
   touching the screens.

### 7.9 Native mpv engine (experimental, optional)

Native playback now exists as an opt-in Linux engine: Electron negotiates
DirectPlay, hands the original URL to one mpv process over JSON IPC, and hides
while mpv owns the window. It is the HDR path for SteamOS Game Mode, since
Electron's X11 surface is SDR. Web remains the default and the fallback; the
engine refuses a transcode. HDR in Game Mode, gamepad delivery under gamescope
and the Deck/TV acceptance run remain a gate, so this is not a shipped default.
The Linux AppImage bundles a pinned mpv build with its libraries
(`packaging/mpv/`, sources attached to each release), so the engine is present
after install; `THIRD-PARTY-NOTICES.md` records the licence obligations.
See [native-player.md](native-player.md).

## 8. Data model

Shared types in `src/shared/types.ts`, close to Beacon's:

```ts
type CardKind = 'movie' | 'series' | 'episode' | 'season' | 'collection' | 'library' | 'person'
type CardShape = 'poster' | 'landscape' | 'wide'

interface Card {
  kind: CardKind
  id: string                 // Jellyfin item id
  title: string
  subtitle?: string          // series name, S1E2, year
  image: string | null
  image2x?: string | null
  shape: CardShape
  year?: number | null
  minutes?: number | null
  progress?: number          // 0..1
  watched?: boolean
  unplayedCount?: number | null
  rating?: string | null
}

interface Row { id: string; title: string; shape: CardShape; items: Card[] }
interface HomeData { rows: Row[] }
```

Detail shapes:

```ts
interface MovieDetail {
  id: string; title: string; year: number | null; minutes: number | null
  rating: string | null; genres: string[]; overview: string
  image: string | null; image2x: string | null
  resumeAt: number; watched: boolean; favourite: boolean
  collectionId: string | null
  cast: Card[]; similar: Card[]
}

interface SeriesDetail {
  id: string; title: string; year: number | null; rating: string | null
  genres: string[]; overview: string
  image: string | null; image2x: string | null
  favourite: boolean
  seasons: { id: string; title: string; episodes: Card[] }[]
  nextUp: Card | null
  similar: Card[]
}
```

Jellyfin field mapping:

| App field | Jellyfin |
|---|---|
| `Card.id` | `BaseItemDto.Id` |
| `Card.title` | `Name` |
| `Card.subtitle` | `SeriesName` + `IndexNumber`/`ParentIndexNumber` |
| `Card.image` | Primary image; episodes prefer `Thumb`, else parent backdrop |
| `Card.progress` | `PlaybackPositionTicks / RunTimeTicks`, or `PlayedPercentage / 100` |
| `Card.watched` | `UserData.Played` |
| `Card.unplayedCount` | `UserData.UnplayedItemCount` |
| `Card.minutes` | `RunTimeTicks / 600_000_000` |
| `Card.rating` | `OfficialRating` (fallback `CommunityRating`) |
| `resumeAt` | `UserData.PlaybackPositionTicks / 10_000` ms |

## 9. Design system

Keep Beacon's proportional system, change the identity:

| Token | Value |
|---|---|
| Design canvas | 1280 × 800, fullscreen at display resolution, page zoom `min(w/1280, h/800)` |
| Page gutter | 56 px (TV safe area) |
| Rail | 64 px collapsed / 232 px expanded |
| Row track | 56 px horizontal padding, 18 px gap, 12 px vertical padding |
| Landscape tile | 280 × 158 (16:9) |
| Poster tile | 190 × 285 (2:3) |
| Focus ring | 3 px accent, 3 px offset; tile scale 1.035 |
| Radius | 14 px |
| Background | `#08090c` with a subtle top gradient |
| Foreground | `#f3f5f8` |
| Muted | `#98a1b3` |
| Accent | `#00a4dc` (Jellyfin blue) |
| Accent 2 | `#aa5cc3` (violet, used sparingly) |
| Danger | `#e5484d` |

Typography: system UI stack, root `0.8em` like Beacon, row titles ~1.1rem,
page titles `clamp(1.7rem, 2.8vw, 2.5rem)`, tile titles ~0.95rem. Nothing below
0.78rem on a TV.

States:

- skeleton after a 300 ms delay, never for a cached first paint;
- empty state with a sentence, not a blank row;
- error note with a Retry action reachable by d-pad;
- "Updating…" / "You're offline" pill top-right, never focusable;
- reduced motion respected in page transitions, row pivot and tile scaling.

## 10. Testing

### Unit

- `nav/focus.ts`: geometry, row confinement, wrap, rail, scopes, pivot, reduced
  motion. Port Beacon's jsdom traps (stubbed `getBoundingClientRect`,
  `scrollIntoView`, dimensions).
- `useInput.ts`: keyboard repeat, gamepad edge detection, Steam pad preference,
  blur handling, typing suppression, extra remote keys.
- Device profile builder: capability matrix, direct play vs transcode.
- Progress queue: dedupe, ordering, backoff, per-account isolation, ticks.
- Home/page stores: atomic writes, schema and account mismatches, LRU budget.

### Component

- Home, Browse, detail pages, Search and Player with a typed mocked
  `window.jellyfin`.
- Initial focus per screen; Back restores focus; player state machine
  (bar/panel/scrub/up-next).
- Loading, stale, offline, empty and error states.

### Live integration against a real server

Gated by environment; never in CI by default:

```bash
JELLYFIN_URL=https://jellyfin.example.com \
JELLYFIN_USERNAME=... JELLYFIN_PASSWORD=... \
npm run test:live
```

Checks:

1. `/System/Info/Public` returns a server id and name.
2. Sign-in returns a token and `/Users/Me` matches.
3. User views include a movie library and a TV library.
4. Resume and Next Up are readable for the test user.
5. Search returns at least one movie and one series.
6. PlaybackInfo for an MP4/H.264 item reports direct play.
7. PlaybackInfo for an MKV/HEVC item returns an HLS transcode URL.
8. One progress start/progress/stop round trip on a short item, then confirm the
   position via `/UserItems/{id}/UserData`. Use a dedicated test item or reset it
   afterwards.

### Visual

`JELLYFIN_SHOT=<path>` renders the app to a PNG and quits, like Beacon's dev
helper. Check 1280×800 and 1920×1080, with focus on a rail item, a tile, a
button, a panel and the scrubber.

## 11. Milestones

Estimates assume one developer familiar with Electron/React; adjust after M0.

### M0 — Feasibility spike (2–3 days)

- Scaffold electron-vite + React + TS, lint/format/typecheck/test, CSP.
- Port focus engine and input with their tests; build a static shell with rail
  and three dummy rows.
- Connect to a test server, sign in with username/password, list user views.
- Read Home data: Continue, Next Up, Latest.
- Playback spike: direct play an MP4/H.264 item; transcode an MKV/HEVC item
  through hls.js; external VTT subtitles.
- Screenshot harness.

**Exit criteria:** an MP4 and an HEVC item both play for 60 seconds with
progress reporting, and the rail/row focus works with keyboard and gamepad.

### M1 — Walking skeleton (1.5–2 weeks)

- Onboarding: server URL, sign-in, stored session, sign-out.
- Home with the six rows; Browse with library tabs and four sorts.
- Movie, series, season and episode pages.
- Player: resume, start over, progress, pause/seek, subtitles, audio, quality,
  speed, fullscreen, Up Next.
- Favourites and watched/unwatched with optimistic UI.
- TV-safe layout, skeletons, offline/error states.
- Windows and Linux dev builds.

**Exit criteria:** against a test server, a viewer can sign in, find a movie or series,
resume it, finish it, and see Continue/Next Up update on Home without a restart.

### M2 — TV polish (1–2 weeks)

- Quick Connect and server discovery.
- Cached first paint and stale-while-revalidate for Home and detail pages.
- On-screen keyboard search polish and recent searches.
- Settings: max bitrate, autoplay next, ordered audio subtitle languages with
  per-language defaults, per-shelf watched filters, HDR detection/toggle.
- Profile switching and "Who's watching" (if `/Users` is readable; otherwise
  per-user sign-in).
- Skip Intro via `/MediaSegments/{itemId}`.
- Page transitions carrying tile art to the header, row pivot tuning.
- Trickplay previews while scrubbing (if the server has them).

**Exit criteria:** cold launch shows the last Home before the network answers;
Quick Connect signs in without a keyboard; a remote-only user never needs a
mouse.

### M3 — Packaging and release (1 week)

- Windows installer/portable and Linux AppImage, icons, desktop entry.
- Update check against GitHub Releases: download, verify, replace in place.
- Diagnostics: log file, server/version/device info, copy to clipboard.
- README, install guide, controller layout notes, MIT acknowledgements.
- Release checklist, tag-driven CI and Steam artwork.

**Exit criteria:** a clean machine installs, connects to a test server, plays a
representative MP4 and HEVC item, and updates to the next build.

## 12. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Media Chromium cannot direct play (unsupported container, video or audio) | Server CPU load, slow starts, quality loss | Runtime container/codec probe, fMP4 remux, 120 Mbps default; measure in M0; keep an mpv engine option. |
| Chromium codec support differs by OS/GPU | One platform plays, another transcodes | Runtime capability probe, dynamic device profile, never hard-code HEVC. |
| Token appears in media URLs | Renderer compromise exposes the token | Strict CSP, no remote content, token only in media URLs; optional loopback proxy in v2. |
| Jellyfin version/API drift | Endpoint or payload changes | Use the stable subset (`/Items`, `/PlaybackInfo`, `/Sessions/Playing/*`), pin the OpenAPI snapshot, feature-detect. |
| TV remote key codes vary | Some buttons do nothing | Keyboard parity, gamepad mapping, map common media keys; document remotes. |
| Multi-user profile list hidden (`/Users/Public` may be empty) | No "Who's watching" picker | Per-user sign-in in v1; admin API or stored profiles in v2. |
| Large libraries make browse/search slow | Sluggish TV UI | Paged `/Items` with `startIndex`/`limit`, TTL caches, optional local index in v2. |
| 4K/HDR playback | Stutter, washed-out colours | Detect HDR, restrict the device profile to SDR when unavailable, allow HDR when enabled; tune in v2 with real hardware. |
| Beacon code license | Attribution missed | MIT notice, `ACKNOWLEDGEMENTS.md`, keep the license text in the repo. |

## 13. Decisions to confirm

1. **Platform priority.** Windows HTPC first, SteamOS/Steam Deck first, or both
   from day one? This changes packaging, controller testing and the fullscreen
   defaults.
2. **Playback engine.** Chromium + hls.js only for v1 (recommended), with mpv as
   a later direct-play engine? Or invest in mpv now for native container/codec
   playback?
3. **Profile switching at launch.** Single stored user in v1, or a "Who's
   watching" screen from the first release?
4. **Name and branding.** "Jellyfin TV" is a working title; the app needs its own
   name and icon before packaging.
5. **Default quality.** 120 Mbps / device audio channels by default, or No limit
   on a known-good LAN?

## 14. First week task list

1. Scaffold `electron-vite` with the same scripts as Beacon: `dev`, `build`,
   `test`, `lint`, `format:check`, `typecheck`, `verify`.
2. Add `src/shared/types.ts`, the preload bridge skeleton and a fake API for the
   renderer.
3. Port `focus.ts`, `useInput.ts`, `Row`, `Tile`, `ScreenScroll` and their tests.
4. Build the App shell, rail and a static Home with fixture rows.
5. Add the Jellyfin client, session storage and username/password sign-in against
   a test server.
6. Replace fixtures with `/UserViews`, `/UserItems/Resume`, `/Shows/NextUp` and
   `/Items/Latest`.
7. Build the device profile and a playback spike screen for one MP4 and one HEVC
   item.
8. Add `JELLYFIN_SHOT` and capture the first layout screenshot.
