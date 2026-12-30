# Jellyfin API notes

These notes describe the Jellyfin REST subset this client uses. Server-specific
values (address, name, ids, version, credentials, library names and contents)
are deliberately omitted.

## 1. Target server

Run these against the server the app will connect to:

```
GET {server}/System/Info/Public
GET {server}/api-docs/openapi.json
```

`/System/Info/Public` supplies the display name, version, server id and whether
the setup wizard is complete. The OpenAPI document is the contract for that
build; do not commit it, and re-fetch it before relying on a newer endpoint.

What to expect from a Jellyfin library:

- Movies and TV are separate user views (`CollectionType: movies` and
  `tvshows`). A server can also expose `boxsets`, `mixed`, music, books or Live
  TV. Read the views instead of hard-coding libraries.
- Media sources vary in container, video/audio codec and subtitle format. Do not
  assume the web engine can direct play a source; use the capability probe and
  the server's negotiation. See [plan.md](plan.md#7-playback).
- Continue Watching and Next Up depend on the account's watch history and may be
  empty for a new user. Treat empty as a normal state, not an error.

Two server behaviours are configuration-dependent and must be checked at
runtime, not assumed:

- **Quick Connect.** Probe `/QuickConnect/Enabled` or handle a 401 from
  `/QuickConnect/Initiate`.
- **Public user list.** `/Users/Public` may return `[]` when the server hides
  users. Do not build onboarding around a public profile picker.

CORS also varies. Some Jellyfin servers return `Access-Control-Allow-Origin: *`
for API and image routes; others do not. The playback design must keep a
same-origin or proxy fallback. See [plan.md](plan.md#77-token-handling-and-media-urls).

## 2. Authentication

### 2.1 Client identity header

Every authenticated call carries one consistent header:

```
Authorization: MediaBrowser Client="Jellyfin TV", Device="Living Room", DeviceId="<stable-id>", Version="0.3.0", Token="<access-token>"
```

- `DeviceId` is generated once per install and never changes across sign-ins.
  It groups this app's sessions in the Jellyfin dashboard.
- The same header without `Token` is sent on `AuthenticateByName` and
  `AuthenticateWithQuickConnect`.
- `X-Emby-Token: <token>` also works, but keep one style.

### 2.2 Username and password

```
POST /Users/AuthenticateByName
Content-Type: application/json
Authorization: MediaBrowser Client="Jellyfin TV", Device="Living Room", DeviceId="<id>", Version="0.3.0"

{ "Username": "<username>", "Pw": "<password>" }
```

Response (`AuthenticationResult`):

```json
{
  "User": { "Name": "<username>", "Id": "<userId>", "Policy": { } },
  "AccessToken": "<token>",
  "ServerId": "<serverId>"
}
```

Store `ServerId`, `UserId`, `AccessToken` and the display names. There is no
refresh token; the token stays valid until revoked or the server is reset.

### 2.3 Quick Connect

Quick Connect is the primary TV sign-in because it needs no keyboard. It is a
server setting, so check availability first (the `/QuickConnect/Enabled` route,
or a 401 from `Initiate`) and keep password sign-in as the fallback.

```
POST /QuickConnect/Initiate        (no authentication)
  → { "Secret": "...", "Code": "483920", "Authenticated": false, ... }

GET /QuickConnect/Connect?secret=<secret>    (poll every 2 s)
  → { "Authenticated": true, ... }

POST /Users/AuthenticateWithQuickConnect
  { "Secret": "<secret>" }
  → AuthenticationResult (AccessToken, User, ServerId)
```

Show the six-character `Code` on the TV and tell the viewer to approve it in the
Jellyfin web UI or the Jellyfin mobile app (Settings → Quick Connect). Cancel
must stop the poll. If `POST /QuickConnect/Initiate` returns 401, Quick Connect
is disabled on the server; fall back to password sign-in.

### 2.4 Session check and sign-out

```
GET /Users/Me
```

Returns the current `UserDto` with `Policy` and `Configuration`. A 401 means the
stored token is no longer valid; return to onboarding.

Signing out is local: delete the stored token and clear that account's caches.
Optionally call `POST /Sessions/Logout` so the dashboard drops the session.

### 2.5 Discovery

Jellyfin answers a UDP broadcast on port `7359`:

```
who is JellyfinServer?
```

Replies are JSON objects with `Address`, `Id`, `Name`, and sometimes
`EndpointAddress`. Discovery is a convenience; manual URL entry is always
available. Validate a URL with `GET /System/Info/Public`.

## 3. Reading the library

### 3.1 User views

```
GET /UserViews?includeHidden=false
```

Returns a `BaseItemDtoQueryResult`. Use each `Item.Id` as the library id and
`Item.CollectionType` to choose what to browse:

| `CollectionType` | Browse item types |
|---|---|
| `movies` | `Movie` |
| `tvshows` | `Series` |
| `boxsets` | `BoxSet` |
| `mixed` | `Movie,Series,BoxSet` |

Library names are user-defined; never hard-code them.

### 3.2 Home rows

**Continue watching**

```
GET /UserItems/Resume?limit=12&mediaTypes=Video&fields=MediaSources,Overview
    &enableUserData=true&enableImages=true&imageTypeLimit=1
```

Returns a `BaseItemDtoQueryResult`. Entries may be `Movie`, `Episode` or even
`Season`. Either render seasons as a series card with a progress bar, or filter
`IncludeItemTypes=Movie,Episode` for a uniform Continue watching row. Prefer
filtering for v1.

**Next up**

```
GET /Shows/NextUp?limit=12&enableUserData=true&enableImages=true
    &imageTypeLimit=1&enableResumable=true
```

Returns episodes in series order, typically the next unwatched episode for each
series. A new account can get an empty result.

**Your shows and stopped items**

These are client-side viewing-state features, not Jellyfin API behaviour.
Their definition, derivation, local storage and upstream proposal are in
[client-side-enhancements.md](client-side-enhancements.md). The client uses
`NextUp`, recent played episodes and virtual episodes to derive them; treat the
local stopped list as a preference, not server data.

**Latest**

```
GET /Items/Latest?parentId=<libraryId>&limit=18&includeItemTypes=Movie,Series
    &enableUserData=true&enableImages=true&imageTypeLimit=1
```

Returns a **bare array of items**, not a query result. Use one call per library
for the "Recently added movies" row. For recently added episodes, use
`/Items?parentId=<tvLibraryId>&recursive=true&includeItemTypes=Episode&sortBy=DateCreated&sortOrder=Descending`.

**Favourites**

```
GET /Items?Filters=IsFavorite&Recursive=true&IncludeItemTypes=Movie,Series,BoxSet
    &SortBy=DateCreated&SortOrder=Descending&Limit=20
    &EnableUserData=true&EnableImages=true&ImageTypeLimit=1
```

**User-item data**

Every read that shows progress, watched state or favourites must pass
`enableUserData=true`. The relevant `BaseItemDto.UserData` fields are
`PlaybackPositionTicks`, `PlayedPercentage`, `PlayCount`, `Played`, `IsFavorite`,
`UnplayedItemCount`, `LastPlayedDate`.

### 3.3 Browse

```
GET /Items?parentId=<libraryId>&recursive=true
    &includeItemTypes=Movie
    &sortBy=DateCreated&sortOrder=Descending
    &startIndex=0&limit=100
    &fields=Overview,Genres,People,ProviderIds,DateCreated,PrimaryImageAspectRatio,ChildCount,RecursiveItemCount
    &enableUserData=true&enableImages=true&imageTypeLimit=1&enableTotalRecordCount=true
```

Sort mapping:

| App sort | `sortBy` | `sortOrder` |
|---|---|---|
| Newest | `DateCreated` | `Descending` |
| Oldest | `DateCreated` | `Ascending` |
| A–Z | `SortName` | `Ascending` |
| Z–A | `SortName` | `Descending` |

For a TV library browse `Series`; for movies browse `Movie`; for box sets browse
`BoxSet`. Episodes belong on the series page, not in the library grid.

Useful filters for v2:

- `Filters=IsUnplayed` / `IsPlayed` / `IsResumable` / `IsFavorite`
- `Genres=<name>` (pipe-delimited for multiple)
- `Years=<year>` / `minPremiereDate` / `maxPremiereDate`
- `OfficialRatings=...` (pipe-delimited)
- `MinCommunityRating=<number>`

### 3.4 Detail pages

**Movie**

```
GET /Items/{id}?fields=Overview,Genres,People,ProviderIds,Taglines,ProductionYear
    &enableUserData=true&enableImages=true&imageTypeLimit=1
```

`People` entries with `Type: "Actor"` populate Cast. `ProviderIds.Tmdb` etc. are
optional. `RunTimeTicks` is the runtime.

**Similar**

```
GET /Items/{id}/Similar?limit=12&fields=Overview&enableUserData=true
    &enableImages=true&imageTypeLimit=1
```

**Series**

```
GET /Items/{seriesId}?fields=Overview,Genres,People,ProductionYear&enableUserData=true
    &enableImages=true&imageTypeLimit=1

GET /Shows/{seriesId}/Seasons?enableUserData=true&enableImages=true&imageTypeLimit=1

GET /Shows/{seriesId}/Episodes?seasonId=<seasonId>
    &fields=Overview,MediaSources&enableUserData=true
    &enableImages=true&imageTypeLimit=1
    &sortBy=ParentIndexNumber,IndexNumber&sortOrder=Ascending
```

Specials arrive as a season with `IndexNumber: 0`. Keep the server's order and
label it "Specials" rather than hiding it.

**Missing and upcoming episodes**

Jellyfin stores episodes it knows from metadata but has no file for as virtual
items (`LocationType: "Virtual"`). The season and episode endpoints hide them
unless the signed-in user has `DisplayMissingEpisodes` on. Read them directly,
but not with `parentId=<seriesId>`: Jellyfin 12.x ignores the filter for a series
parent and returns the owned episodes. Read the library instead and match
`SeriesId`:

```
GET /Items?recursive=true&includeItemTypes=Episode&locationTypes=Virtual
    &startIndex=0&limit=500&enableTotalRecordCount=true
    &enableUserData=true&enableImages=true&imageTypeLimit=1
```

Page until `TotalRecordCount`, cache briefly, and filter the result by
`SeriesId`. Merge those with the owned episodes for each season, deduplicating by
season/episode number and preferring the item that has a file. A virtual
episode's season may not appear in `/Shows/{id}/Seasons`; create it from the
episode's `SeasonId`, `ParentIndexNumber` and `PremiereDate`. `PremiereDate` is
always present in the DTO (it is not an `ItemFields` value): a past date means a
released episode is missing, a future date means unaired. Neither is playable,
so keep them out of Play, Next up and autoplay.

For the Home shelf, ask for exactly the unaired virtual episodes, soonest
first. Do not use `/Shows/Upcoming`: it starts at yesterday and includes files
the library already has, so an owned episode can appear as "upcoming".

```
GET /Items?recursive=true&includeItemTypes=Episode&locationTypes=Virtual
    &isUnaired=true&sortBy=PremiereDate&sortOrder=Ascending&limit=18
    &enableUserData=true&enableImages=true&imageTypeLimit=1
```

Virtual items must also be kept out of "Recently added episodes". Exclude them
in the query with `excludeLocationTypes=Virtual`; filtering the returned page in
the client is too late, because the newest virtual entries can fill the limit and
leave only owned episodes outside it.

**Box set**

```
GET /Items?parentId=<boxSetId>&recursive=true&includeItemTypes=Movie
    &sortBy=SortName&sortOrder=Ascending&enableUserData=true
```

### 3.5 Search

For full cards (preferred for the results rows):

```
GET /Items?searchTerm=<query>&recursive=true
    &includeItemTypes=Movie,Series,Episode,BoxSet
    &limit=24&enableUserData=true&enableImages=true&imageTypeLimit=1
    &fields=Overview,ProductionYear,SeriesId
```

For fast suggestions:

```
GET /Search/Hints?searchTerm=<query>&limit=12
    &includeItemTypes=Movie,Series,Episode,BoxSet&includeMedia=true
```

Search hints are lightweight (`ItemId`, `Name`, `Type`, `Series`,
`ProductionYear`, `ImageTag`); use them for a suggestion strip or while typing,
then resolve ids to cards only when needed. The app groups results by `Type`.

### 3.6 Live updates (WebSocket)

Jellyfin pushes library and user changes over one socket:

```
ws(s)://<server>/socket?deviceId=<deviceId>
Authorization: MediaBrowser Client="Jellyfin TV", Device="...", DeviceId="...", Version="...", Token="<token>"
```

Jellyfin 10.11 rejects the handshake with **403** when only `api_key` is sent;
the `Authorization` header is required. Do not put the token in the URL; the
main process holds it in the header so it never reaches the renderer or logs.

- Send `{"MessageType":"KeepAlive"}` about every 30 s, and reset the timer on
  `ForceKeepAlive`.
- `LibraryChanged` is batched after a scan. Treat it as "content may have
  changed", clear the Home and page caches, and let the visible screens re-read.
- Reconnect with backoff after a close or network change; stop on sign-out and
  app quit.
- A manual refresh is still worth keeping: events can be delayed or missed.

## 4. Images

Image routes are usually public and return permissive CORS headers. Check the
target server; if it requires auth for images, add `api_key` or switch to the
loopback media proxy described in the plan.

```
Poster:   /Items/{id}/Images/Primary?tag={tag}&maxWidth=440&quality=90
Backdrop: /Items/{id}/Images/Backdrop/0?tag={tag}&maxWidth=1920&quality=90
Thumb:    /Items/{id}/Images/Thumb?tag={tag}&maxWidth=640&quality=90
Logo:     /Items/{id}/Images/Logo?tag={tag}&maxWidth=800
Person:   /Items/{id}/Images/Primary?tag={tag}&maxWidth=200&quality=90
```

- `ImageTags.Primary`, `BackdropImageTags[0]`, `ImageTags.Thumb` supply `tag`.
- Use the parent's backdrop when an episode has no art:
  `ParentBackdropItemId` + `ParentBackdropImageTags[0]`.
- The tag makes the URL immutable, so the HTTP cache can keep it for a year.
- `fillWidth`/`fillHeight` crop; do not use them for posters or backdrops.
- If a server is configured to require auth for images, add `api_key` or switch
  to the loopback media proxy described in the plan.

## 5. Playback

### 5.1 Negotiation

```
POST /Items/{itemId}/PlaybackInfo
Content-Type: application/json

{
  "UserId": "<userId>",
  "StartTimeTicks": 0,
  "MaxStreamingBitrate": 20000000,
  "AudioStreamIndex": 1,
  "SubtitleStreamIndex": null,
  "EnableDirectPlay": true,
  "EnableDirectStream": true,
  "EnableTranscoding": true,
  "AllowVideoStreamCopy": true,
  "AllowAudioStreamCopy": true,
  "DeviceProfile": { ... }
}
```

Response:

```json
{
  "MediaSources": [ { "Id": "...", "Container": "...", "SupportsDirectPlay": true,
                      "TranscodingUrl": "...", "MediaStreams": [ ... ] } ],
  "PlaySessionId": "<guid>"
}
```

`PlaySessionId` must be attached to every progress report for this playback.

### 5.2 Representative negotiation outcomes

With a Chromium device profile (`mp4,mov` direct play for H.264/HEVC/AV1/VP9;
HLS `ts` transcode at H.264/AAC; text subtitles external, image subtitles
encode):

| Source under test | Result |
|---|---|
| MP4, H.264, AAC | `SupportsDirectPlay: true`, no `TranscodingUrl` |
| MKV, HEVC, AAC | `SupportsDirectPlay: false`, HLS transcode URL |

Transcode URL shape (values redacted):

```
/videos/{id}/master.m3u8?DeviceId=...&MediaSourceId=...&VideoCodec=h264
  &AudioCodec=aac&AudioStreamIndex=...&VideoBitrate=...&AudioBitrate=...
  &MaxFramerate=...&SegmentContainer=ts&MinSegments=2&PlaySessionId=...
  &ApiKey=[redacted]&TranscodingMaxAudioChannels=2&RequireAvc=false
```

- The URL is relative to the server root; resolve it with `new URL(url, serverUrl)`.
- `TranscodingContainer: "ts"`, `TranscodingSubProtocol: "hls"` → hls.js.
- The server already put `ApiKey` in the URL. Do not append a second one.
- The server may choose a bitrate well above the source bitrate. Cap
  `MaxStreamingBitrate` explicitly rather than relying on the source bitrate.

### 5.3 Direct-play URL

When `SupportsDirectPlay` is true and `TranscodingUrl` is absent:

```
{Videos/{id}/stream?static=true&mediaSourceId={mediaSourceId}
 &deviceId={deviceId}&api_key={token}}
```

`/Videos/{id}/stream.{container}` is equivalent. Chromium handles range
requests. A `MediaSourceId` is required when an item has multiple versions.

### 5.4 Media streams

`MediaStreams[]` of interest:

| `Type` | Fields used |
|---|---|
| `Video` | `Index`, `Codec`, `Width`, `Height`, `BitRate`, `Profile`, `VideoRangeType`, `IsDefault` |
| `Audio` | `Index`, `Codec`, `Language`, `DisplayTitle`, `Channels`, `IsDefault` |
| `Subtitle` | `Index`, `Codec`, `Language`, `DisplayTitle`, `IsDefault`, `IsForced`, `IsExternal`, `IsTextSubtitleStream`, `DeliveryUrl`, `DeliveryMethod` |

`DefaultAudioStreamIndex` and `DefaultSubtitleStreamIndex` give the starting
tracks. For text subtitles with `DeliveryMethod: "External"`, load
`DeliveryUrl` (resolve relative to the server) into a `<track>`; append
`api_key` if it is missing. For image subtitles, request burn-in through
`SubtitleStreamIndex` and do not draw a `<track>`.

### 5.5 Progress reporting

Ticks: **1 ms = 10,000 ticks**. Convert all positions with `Math.round(ms * 10_000)`.

Start:

```
POST /Sessions/Playing
{
  "ItemId": "<id>",
  "MediaSourceId": "<sourceId>",
  "PlaySessionId": "<playSessionId>",
  "PositionTicks": 0,
  "IsPaused": false,
  "CanSeek": true,
  "PlayMethod": "DirectPlay" | "DirectStream" | "Transcode",
  "PlaybackStartTimeTicks": 0,
  "AudioStreamIndex": 1,
  "SubtitleStreamIndex": null
}
```

Progress, every 10 seconds and immediately on pause, seek, track change and app
background:

```
POST /Sessions/Playing/Progress
{
  "ItemId": "<id>",
  "MediaSourceId": "<sourceId>",
  "PlaySessionId": "<playSessionId>",
  "PositionTicks": 1234567890,
  "IsPaused": false,
  "CanSeek": true,
  "PlayMethod": "Transcode",
  "AudioStreamIndex": 1,
  "SubtitleStreamIndex": 2
}
```

Stop:

```
POST /Sessions/Playing/Stopped
{
  "ItemId": "<id>",
  "MediaSourceId": "<sourceId>",
  "PlaySessionId": "<playSessionId>",
  "PositionTicks": 1234567890,
  "Failed": false
}
```

Notes:

- These calls update `UserData.PlaybackPositionTicks`, Continue Watching and the
  dashboard's now-playing panel.
- Sending `Stopped` at the end marks the item played according to the server's
  configured threshold. Do not synthesize a fake 97% position like Beacon had to.
- A late stop after an offline period is accepted on the next launch.
- `PlayMethod` must match what actually happened; it is shown in the dashboard.

### 5.6 Next episode and segments

```
GET /Shows/NextUp?seriesId=<seriesId>&limit=1&enableUserData=true
GET /MediaSegments/{itemId}?includeSegmentTypes=Intro,Outro
```

`MediaSegments` returns `{ Id, ItemId, Type, StartTicks, EndTicks }`. Use it for
Skip Intro/Outro in v2. Not every library has segments; treat an empty list as
normal.

### 5.7 Downloading subtitles

```
GET  /Items/{itemId}/RemoteSearch/Subtitles/{language}
POST /Items/{itemId}/RemoteSearch/Subtitles/{subtitleId}
```

`language` is an ISO 639-2/B code (`eng`, `spa`). The GET returns
`RemoteSubtitleInfo[]`: `Id`, `Name`, `ProviderName`,
`ThreeLetterISOLanguageName`, `Format`, `DownloadCount`, `CommunityRating`,
`IsHashMatch`, `Forced`, `HearingImpaired`. POST saves the chosen subtitle next
to the media file and refreshes the item; it answers 204.

- A subtitle download provider plugin must be installed and configured on the
  server (Open Subtitles is the official one). Jellyfin has no generic
  "list subtitle providers" endpoint; the installed `/Plugins` list is the
  closest check, and only an administrator can read it. The first search is the
  reliable test.
- The account needs `EnableSubtitleManagement` (Jellyfin 10.9+). A non-admin
  gets 403 when the policy is off.
- An empty GET result is normal: no provider matched, or none is installed.
- After POST, re-read the item until a new `Subtitle` stream appears in the
  playing media source. That stream's
  `/Videos/{itemId}/{mediaSourceId}/Subtitles/{index}/Stream.vtt?api_key=...`
  can be attached to the running text track without renegotiating playback.
  In native mpv, strip the token from that URL and pass it to `sub-add`; the
  Authorization header set before `loadfile` covers the request. Image formats
  still need a new PlaybackInfo request with `SubtitleStreamIndex` so the
  server burns them in.
- Downloading writes a subtitle file into the media folder. Treat it as an
  administrative action, not a read-only search.

## 6. User data writes

**Favourite**

```
POST   /UserFavoriteItems/{itemId}
DELETE /UserFavoriteItems/{itemId}
```

Returns the updated `UserItemDataDto` (or 200 with data depending on the
endpoint). Update the card from `IsFavorite`.

**Watched**

```
POST   /UserPlayedItems/{itemId}?datePlayed=<optional ISO>
DELETE /UserPlayedItems/{itemId}
```

Marking an episode watched may update the parent series' unplayed count. Passing
a season or series id applies the played/unplayed state recursively to its
episodes. Re-read the series page after a mark rather than guessing.

**Read one item's data**

```
GET /UserItems/{itemId}/UserData
```

Useful after a write if the response shape is not enough.

**Identify (fix a match)**

Search the providers the item's library has enabled:

```
POST /Items/RemoteSearch/Series            (or /Movie)
{ "SearchInfo": { "Name": "Demo Movie 1234" } }

-> [ { "Name": "...", "ProviderIds": { "Tmdb": "171802" },
       "ProductionYear": 2026, "PremiereDate": "...",
       "ImageUrl": "https://image.tmdb.org/...",
       "SearchProviderName": "TheMovieDb", "Overview": "..." } ]
```

Apply one result by posting the object back unchanged:

```
POST /Items/RemoteSearch/Apply/{itemId}?replaceAllImages=true
<the RemoteSearchResult above>
```

- Send **no year** in `SearchInfo`. A year parsed from the file name is often
  what broke the automatic match; repeating it hides the right result.
- `ImageUrl` is absolute and can be shown directly (the CSP allows http/https).
- Apply is administrator-only (`RequiresElevation`, 403 otherwise). It sets the
  provider ids, then runs a full item refresh with `ReplaceAllMetadata = true`
  and `RemoveOldMetadata = true` before it answers, so metadata and images are
  current on return. A series brings its seasons and episodes with it; an
  episode cannot be identified on its own, because its match belongs to the
  series.
- Because all metadata is replaced, local edits on the item are lost. Say so in
  the UI before applying.

**Delete an item and its files**

```
DELETE /Items/{itemId}
```

- Administrator only. A 403 also comes back when the item's library does not
  allow media deletion, so the client cannot tell the two refusals apart.
- Removes the file on disk for every user, permanently, and a series takes its
  episodes with it. There is no undo and no trash.
- `BaseItemDto.CanDelete` says whether the current account may delete that item;
  it is false for virtual items such as collections.
- After success, drop cached pages and re-read the screens: the item is gone.

## 7. Pitfalls

- **Ticks everywhere.** Never pass milliseconds to `PositionTicks` or
  `StartTimeTicks`.
- **`/Items/Latest` returns an array.** Most other list endpoints return
  `{ Items, TotalRecordCount, StartIndex }`.
- **`/Users/Public` may be empty.** Do not build onboarding around a
  public profile picker; use per-user sign-in or an authenticated `/Users` call
  (admin only).
- **GUID formats.** The server returns 32-character hex ids and accepts dashed
  GUIDs too. Keep the returned form unchanged.
- **`LocalAddress` is not the client URL.** Use the URL the user entered, not
  `System/Info/Public.LocalAddress`.
- **Relative media URLs.** Resolve `TranscodingUrl` and external subtitle
  `DeliveryUrl` against the server base.
- **Token in media URLs.** Direct play and HLS need `api_key`; the Jellyfin web
  client does the same. Treat media URLs as secrets in logs and diagnostics.
- **HEVC direct play is platform-dependent.** Probe with `MediaSource` and keep
  MKV out of direct-play profiles.
- **CORS varies.** Do not assume `Access-Control-Allow-Origin: *`. hls.js needs
  the transcode playlist and segments to be readable; a custom protocol or
  loopback proxy is the portable fallback.
- **`EnableUserData=true`** is required for progress, watched and favourite
  state. Forgetting it produces a UI that looks empty.
- **Titles that end in a number.** `Demo Movie 1234` is parsed with production
  year 1234, and a provider search filtered by that year finds nothing. Search
  by name when identifying (see Identify above).
- **`Fields`** controls payload size. Ask for `MediaSources` only on playback
  and detail requests, not on every browse page.

## 8. Integration-test environment

```
JELLYFIN_URL=https://jellyfin.example.com
JELLYFIN_USERNAME=<test user>
JELLYFIN_PASSWORD=<test password>
# or, for a pre-issued token:
JELLYFIN_TOKEN=<token>
```

Never commit credentials or a captured token. Do not put a real server address,
name or id in the repository, test fixtures or logs.

Minimum live checks:

1. `/System/Info/Public` returns a server id and name.
2. `/Users/AuthenticateByName` returns a token; `/Users/Me` matches the user.
3. `/UserViews` contains a `movies` and a `tvshows` library.
4. `/UserItems/Resume` and `/Shows/NextUp` return at least one item.
5. `/Items?searchTerm=...` returns a movie and a series.
6. PlaybackInfo for an MP4/H.264 item reports direct play.
7. PlaybackInfo for an MKV/HEVC item returns an HLS transcode URL.
8. A start/progress/stop round trip updates `/UserItems/{id}/UserData`.
