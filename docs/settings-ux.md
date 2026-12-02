# Settings UX: inventory and master–detail proposal

Status: implemented (Phases 1 and 2). Phase 3, the per-account split, remains
open.

This covers the Settings screen, Manage Home, and the settings-like actions around
the app. The current visual contract is in [ux.md](ux.md), whose §9 now describes
the implemented master–detail screen.

Implementation notes and deliberate differences from the first draft:

- Six destinations: Playback, Languages, Home & menus, Account, Server, About.
- Manage Home was folded into Home & menus as Shelves / Your shows / Stopped /
  Rail tabs; the separate route is gone.
- Server stays visible so every user can refresh cached content; only its
  server-wide scan and metadata refresh require `SessionInfo.user.isAdministrator`.
- Scan libraries and Refresh metadata use an inline confirmation panel rather
  than an app-level modal, so the TV focus engine stays in the page.
- The rail's account chip is now a button that opens Settings → Account. The
  rail's update action is **Check for updates** in the footer, marked with a dot
  while an update is available.
- Refresh content moved from the rail to Settings → Server.
- Back leaves Settings; Left at the detail's leading edge returns focus to the
  selected master item. The focus engine learned `data-focus-enter` and
  `data-focus-return` for this.
- Saves are serialized and stale responses are ignored; a failure rolls back and
  shows the error in the detail. The focused control keeps its ring because
  active states use `data-active` instead of a changing `className`.
- Component and summary tests were added; the old `ManageHome` screen was removed.
- Per-account preferences are still a follow-up. The current UI labels scope
  honestly and keeps the storage model unchanged.

The inventory in §2 and the findings in §2.5 describe the screen before the
change; they are kept as the record of why the reorganisation happened.

## 1. The problem

Settings grew one release at a time. The result is a single vertical scroll with
eleven sections:

1. Playback
2. Audio language
3. Subtitles
4. Playback engine
5. Display
6. Next episode
7. Home
8. Libraries in the rail
9. Library maintenance
10. Account
11. About

The order is historical, not semantic. Six sections describe one job — how video
plays — while Home and the rail are split, and a server-wide administrative
action sits between personal preferences and legal notices. There is no map, no
summary of current values, and no indication of whether a choice belongs to this
device, this Jellyfin account, the server, or the app.

This is an information-architecture problem, not a styling problem. Adding
another section makes it worse. The fix is a stable structure with a small number
of destinations, each holding one job, plus a detail area that can grow without
lengthening the main list.

The app shell is already master–detail: a permanent rail selects a section and
the content area shows it. Settings should reuse that pattern at a smaller scale.
That makes the screen feel native to the app rather than like a long preferences
form bolted onto it.

## 2. Inventory

### 2.1 The Settings screen

Source: `src/renderer/src/screens/Settings.tsx`.

| # | Feature | Current location | Control | Scope | Notes |
|---|---|---|---|---|---|
| 1 | Maximum streaming bitrate | Settings → Playback | 8 segmented options, 4–120 Mbps and No limit | This device | Default 120 Mbps. Used by Auto in the player and by the web device profile. No limit is stored as 1 Gbps. |
| 2 | Audio language order | Settings → Audio language | Ordered list with Up, Down, Remove; add chips | This device | First matching track wins. Server default is the fallback. 48 common languages offered. |
| 3 | Subtitle language order | Settings → Subtitles | Ordered list with On/Off default, Up, Down, Remove; add chips | This device | Only languages marked On turn subtitles on automatically. No match means subtitles stay off. |
| 4 | Playback engine | Settings → Playback engine | Web / Native (mpv) segmented control, status line | This device / platform | Native is disabled when mpv is unavailable. Selecting it prewarms mpv. Experimental; Web remains the default. |
| 5 | HDR mode | Settings → Display | Auto / Force HDR / Off | This device / display | Auto follows Electron and Chromium detection. Force advertises HDR when detection is wrong. Off converts HDR sources to SDR. |
| 6 | HDR detection details | Settings → Display | Read-only details | This device / display | Only shown when HDR is not detected: Electron, Chromium, session, Wayland/X11, ozone, bit depth, gamut. |
| 7 | Next episode behaviour | Settings → Next episode | Autoplay / Ask first | This device | Controls the Up Next card and whether the next episode starts on end. |
| 8 | Home entry | Settings → Home | Button to a separate Manage Home route | This device | The button is the only way into the Home editor. |
| 9 | Shelf order | Manage Home → Shelves | Up / Down per shelf | This device | Eight known shelves, plus any shelf a newer build adds. |
| 10 | Shelf visibility | Manage Home → Shelves | Hide / Show per shelf | This device | Hidden shelves stay in the manager so they can return. |
| 11 | Hide watched per shelf | Manage Home → Shelves | Toggle per shelf | This device | Not offered for My media. |
| 12 | Shelf card shape | Manage Home → Shelves | Poster / Landscape per shelf | This device | Not offered for My media. Episode shelves default to landscape. |
| 13 | Reset Home | Manage Home → Shelves | Action | This device | Resets order, hidden rows, watched filter, shapes and Your shows order. |
| 14 | Show all shelves | Manage Home → Shelves | Action | This device | Clears the hidden list. |
| 15 | Show watched everywhere | Manage Home → Shelves | Action | This device | Clears the hide-watched list. |
| 16 | Your shows order | Manage Home → Your shows order | Five rules, Up/Down, On/Off | This device | Precedence list: pending, last played, in progress, air date, title. |
| 17 | Stopped watching | Manage Home → Stopped watching | List with Restore | This account, this device | Only rendered when non-empty. Stored in `watching.json` keyed by `serverId:userId`, not in `settings.json`. |
| 18 | Libraries in the rail | Settings → Libraries in the rail | All libraries plus one toggle per library | This device | `null` means all. The list comes from the server and is filtered for this install. |
| 19 | Scan libraries | Settings → Library maintenance | Action, busy state, inline result | Server-wide, administrator | No confirmation. Requires a Jellyfin administrator; a non-admin gets a server refusal. |
| 20 | Refresh metadata | Settings → Library maintenance | Action, busy state, inline result | Server-wide, administrator | No confirmation. Re-fetches metadata and replaces images for every library; can take minutes and overwrite custom images. |
| 21 | Account information | Settings → Account | Read-only text | This account | Shows user and server. Says sign out is in the left menu. |
| 22 | Licences and notices | Settings → About | Button opening a dialog | This app | Third-party notices and every licence text. |

### 2.2 Settings-like actions elsewhere

These are part of the same mental model even though they do not live on the
Settings screen. The proposal keeps most of them contextual.

| Feature | Where it lives | Control | Scope | Notes |
|---|---|---|---|---|
| Sign out | Rail footer, with a confirmation dialog | Button + modal | This account | Clears the token and caches. Account in Settings only points at it. |
| Check for updates | Rail footer | Button opening a modal | This app | Reads GitHub Releases, shows notes, downloads and replaces a writable AppImage. |
| Refresh content | Settings → Server | Button with busy state | This app / cache | Re-reads Home, Browse, Favourites and the library list. Manual fallback for the WebSocket. |
| Account chip | Rail footer | A `<div>` | This account | `ux.md` says it opens Settings; it is not focusable and does nothing. |
| Library entries | Rail | Buttons | Server content | Filtered by Libraries in the rail. |
| Version | Rail footer | Text | This app | Not shown in Settings. |
| Player quality | Player menu | Menu | This playback | Auto uses the maximum bitrate; a chosen value overrides it for that playback. Not remembered. |
| Player audio track | Player menu | Menu | This playback | Defaults come from the audio language order. The choice is not written back. |
| Player subtitle track | Player menu | Menu | This playback | Defaults come from the subtitle preferences. The choice is not written back. |
| Player speed | Player menu | Menu | This playback | 0.75–2×. Not remembered. |
| Refresh metadata (item) | Movie, series or episode page | Button | This item, administrator | Recursive for a series. |
| Fix match | Movie or series page | Dialog | This item, administrator | Identify against metadata providers. |
| Delete | Item page | Confirmation | This item, permission | Offered only when the server sets `CanDelete`. |
| Stop / abandon watching | Item page | Button | This account | Restored from Manage Home or by playing the item again. |
| Add to Your shows | Item page | Button | This account | Reverses a stop for a series. |
| Server discovery, Quick Connect, password sign-in | Onboarding | Flow | This session | Not a preference screen. |
| Update notes and install | Update modal | Flow | This app | Launched from the rail today. |
| Native fallback notice | Overlay | Information | This playback | Explains why mpv handed back to the Web player. |

### 2.3 What should stay out of Settings

The proposal deliberately does not turn Settings into a directory of every
action.

- **Player menus** stay in the player. They are per-playback decisions; Settings
  holds their defaults.
- **Item actions** stay on the item page. Refresh metadata, Fix match, Delete,
  Stop watching and Add to Your shows are contextual and permission-gated.
- **One-off flows** stay flows: onboarding, server discovery, Quick Connect,
  the update dialog.
- **Global actions** are not preferences. Refresh content lives with the server
  maintenance actions; Check for updates stays in the rail.

### 2.4 Scope and storage facts

- `settings.json` lives in main under `userData`, is written with mode `0600`,
  and is **per install, not per account**. Every field in `Settings` is global to
  the app: bitrate, languages, Home layout, rail libraries, HDR and engine.
- `watching.json` is **per account and per device**, keyed by `serverId:userId`.
  The stopped-watching list is the only current settings-like state that is
  account-scoped.
- `session.bin` holds the encrypted session. `servers.json` holds recent server
  addresses without tokens.
- `SessionInfo` exposes user name, server name/version/url and credential
  storage. It does **not** expose whether the user is an administrator, even
  though the Jellyfin `/Users/Me` response has `Policy.IsAdministrator`.
- Server maintenance actions are visible to every signed-in user and fail
  server-side for non-administrators.
- Native engine availability is platform- and installation-dependent.
- HDR detection is specific to this display and this launch.
- The library list is server data; the rail filter is local.

### 2.5 Findings

1. **Order is historical.** New features were appended near related ones, which
   produced six playback sections and pushed Home and rail into the middle.
2. **One long scroll.** Eleven sections; autoplay is five screens down, library
   maintenance at the bottom. There is no persistent map.
3. **Scopes are mixed and unlabelled.** Device, account, server-wide and app
   information look identical.
4. **Administrative actions look like preferences.** Scan and Refresh metadata
   sit next to autoplay, are offered to non-admins, and Refresh metadata has no
   confirmation despite replacing images server-wide.
5. **No summaries.** The screen never says what is currently set. You must scroll
   to find out.
6. **Account is a dead end.** It is read-only text and points to the rail for the
   one action it implies. The rail's account chip is not even focusable.
7. **App information is split.** Version and updates are only in the rail;
   About is only licences.
8. **Manage Home is a separate route reached from a mid-list button.** Home and
   rail libraries describe the same layout job but are separated.
9. **The screen is a wall of prose.** Long hints are always visible, and HDR
   diagnostics expand in the failure case, which is exactly when the screen is
   already hard to read.
10. **Save errors are rendered at the bottom of the page.** A failed save near the
    top can be off-screen and invisible.
11. **Saving has a race.** Each update merges from the current render and then
    replaces state with the server's full response. A slower earlier response
    can overwrite a later optimistic change, for example when reordering
    languages quickly.
12. **The code is large and duplicated.** `Settings.tsx` is about 720 lines and
    `ManageHome.tsx` about 400; both carry their own fetch, save and focus logic.
    Neither has a component test.
13. **Focus restoration is fragile.** React rewrites `className` when a control
    becomes active, which removes the focus engine's `is-focused` class; the
    screen works around it in an effect. Static class names plus `data-active`
    would avoid the problem.
14. **The spec has drifted.** `ux.md` lists Skip intro as a setting (it is not
    implemented) and says the account chip opens Settings (it does not).
15. **Personal preferences are shared by every account on the TV.** Because
    `settings.json` is per install, one household member's Home layout,
    languages and rail choices apply to the next.

## 3. Semantic model

Organise by the question the viewer is asking, then show scope as a secondary
label. This is the core of the proposal.

| Question | Category | Contains | Scope |
|---|---|---|---|
| How should video play? | **Playback** | Maximum bitrate, playback engine, HDR, next episode | This device |
| What language do I want? | **Languages** | Audio order, subtitle order and defaults | This device |
| What should the app show, and where? | **Home & menus** | Shelves, Your shows order, stopped shows, rail libraries | This device; stopped shows this account |
| Who is signed in? | **Account** | User, server, credential storage, sign out | This account |
| How do I maintain the server? | **Server** | Refresh content, scan libraries, refresh metadata | This device; server-wide for administrators |
| What is this app? | **About** | Version, updates, licences, diagnostics | This app |

Why this shape:

- **Group by job, not by data type.** Bitrate, engine, HDR and autoplay are all
  answers to "how does playback work?". Splitting them was the source of the six
  playback sections.
- **Keep Languages separate.** It is a large ordered-list editor that is changed
  independently and would otherwise turn Playback into another long scroll.
- **Keep Server separate.** It has a different permission, a different blast
  radius, and a different audience. It should never be adjacent to autoplay.
- **Home and menus belong together.** Manage Home and rail libraries both answer
  "what do I see, and where do I go?".
- **Account and About are different kinds of information.** One is identity and
  session; the other is the app, its updates and its licences.
- **HDR stays inside Playback.** It is an output decision, not a general display
  preference, and its diagnostics are contextual. That keeps the master at six
  destinations instead of seven.

Rejected alternatives:

- **One list with sticky headings.** Less work, but keeps the long scroll, the
  mixed scopes and the admin actions in the same stream. Good as a transitional
  step, not as the destination.
- **Top tabs instead of a left master.** Labels compete with the Browse tabs,
  truncate on a TV and cannot show value summaries comfortably.
- **Group everything by scope.** Clear, but splits playback from languages and
  Home from rail, and makes storage an organising principle rather than a fact.
- **Fold everything into Manage Home.** Administrative and app information do
  not belong there.

## 4. Proposed information architecture

### 4.1 The master list

```
Settings
┌───────────────────────┬──────────────────────────────────────────────┐
│ Playback              │ Playback                       This device   │
│ 120 Mbps · Web · HDR  │ How video starts and continues on this TV.   │
│                       │                                              │
│ Languages             │ Video quality                                │
│ English · off         │ [4] [8] [12] [20] [40] [80] [120] [No limit] │
│                       │ Auto in the player uses this cap.            │
│ Home & menus          │                                              │
│ 8 shelves · 3 libs    │ Playback engine                              │
│                       │ [Web (default)] [Native (mpv)]               │
│ Account               │ Web is the default. Native is experimental.  │
│ carlo · Jellyfin      │                                              │
│                       │ HDR                                          │
│ Server                │ Detected · HDR10 and HLG                     │
│ Administrator         │ [Auto] [Force HDR] [Off]                     │
│                       │ Detection details ›                          │
│ About                 │                                              │
│ v0.10.0                │ Up next                                      │
│                       │ [Autoplay] [Ask first]                       │
└───────────────────────┴──────────────────────────────────────────────┘
```

The master always shows six destinations and a short, current-value summary.
The detail shows only the selected job.

### 4.2 Playback — This device

Groups, in order:

- **Video quality** — maximum streaming bitrate. One line under it: "Auto in the
  player uses this cap." A Details disclosure explains when the server still
  transcodes (codecs, HDR, subtitles) and that a player choice overrides the cap
  for that playback.
- **Playback engine** — Web or Native (mpv). Show the availability status as a
  second line. Put mpv version, path, prewarmed state and the reason it is
  unavailable behind a Details disclosure. Mark Native as Experimental in text,
  not only in colour.
- **HDR** — a status row (`Detected`, `Not detected`, `Forced`, `Off`), then
  Auto / Force HDR / Off, then one sentence. Put the Electron, Chromium, session,
  Wayland/X11, ozone, bit-depth and gamut diagnostics behind "Detection details".
  Keep "Takes effect on the next playback."
- **Up next** — Autoplay or Ask first, with one sentence about the 15-second card.

An optional "Reset playback settings" action can come later. Do not add it in
Phase 1.

### 4.3 Languages — This device

- **Audio** — the ordered list, add chips, and an empty state that says the
  server default is used. Keep the first-match rule in one sentence.
- **Subtitles** — the ordered list with per-language On/Off, add chips, and the
  same empty state. Put the long precedence explanation in a Details disclosure.
- A short summary at the top of the section can read: "Audio: English first.
  Subtitles: English turns on automatically; otherwise off."
- Do not duplicate the player's per-playback track menus here. Add one line:
  "The player can override these for the current playback."

### 4.4 Home & menus — This device; stopped shows this account

A tabbed detail, not a new route:

- **Shelves** — the eight shelves, Up/Down, Hide/Show, Hide watched,
  Poster/Landscape. Actions: Reset home, Show all, Show watched everywhere.
- **Your shows** — the five precedence rules, Up/Down and On/Off, with the
  "first rule that separates two shows decides" explanation.
- **Stopped** — stopped series and movies, Restore, and an explicit empty state.
  A scope note: "Kept for this Jellyfin account on this device."
- **Rail** — All libraries, or one toggle per library. Empty state when the
  account can see no libraries.

The tabs reuse the existing segmented-control look. Switching tabs resets the
detail scroll to the top and focuses the first control in the new tab.

### 4.5 Account — This account

- User name and server name/version.
- Credential storage: System keyring, stored in plain text, or unavailable. This
  is useful security information that already exists in `SessionInfo.storage`
  but is not shown.
- A short scope note: "Playback and Home preferences are stored on this device
  and stay when you switch accounts." This is honest until per-account settings
  exist.
- **Sign out**, with the existing confirmation. The rail keeps its shortcut.
- Do not show a disabled "Switch user" until a real profile picker exists.

### 4.6 Server — This device and server

Shown to every signed-in user. Recommended contents:

- **Refresh content** — re-reads Home, Browse, Favourites and the library list on
  this device. Available to everyone.
- The server-wide actions are administrator-only. For an administrator:
  - "These actions affect every user of this Jellyfin server."
  - **Scan libraries** — description, action, busy state, result. Confirm before
    starting, because it is server-wide.
  - **Refresh metadata** — description, action, busy state, result. Confirm with a
    stronger message: it re-fetches metadata and replaces images for every
    library, may overwrite custom images, and can take several minutes. Cancel is
    focused first.
- For a non-administrator, say "Administrator access is required for server-wide
  scans and metadata refreshes" and show no server action.

### 4.7 About — This app

- Version and platform.
- **Updates** — the check lives in the rail footer. About points there; the update
  dialog, notes and install flow are unchanged.
- **Licences and notices** — the existing dialog.
- **Diagnostics** — optional, later: app/Electron/Chromium versions and a Copy
  action. Keep contextual details (HDR, mpv) in their sections where they help.
- The existing legal sentence about the unofficial client and bundled mpv.

### 4.8 Master summaries

Summaries are short enough for two lines and never rely on colour:

| Category | Summary |
|---|---|
| Playback | `120 Mbps · Web · HDR auto` |
| Languages | `English first · subtitles off` |
| Home & menus | `8 shelves · 3 in rail` |
| Account | `carlo · Jellyfin` |
| Server | `Refresh content · Administrator` / `Refresh content` |
| About | `v0.10.0` / `v0.10.0 · update available` |

When a section is not applicable, the summary says so: `No libraries visible`,
`No stopped shows`.

## 5. Interaction specification

### 5.1 Layout

- Reuse the split screen: pinned header plus body.
- Body grid: master `300px`, gap `32px`, detail `minmax(0, 1fr)`.
- Page gutter `56px`; the nav rail is outside this at `64px` collapsed.
- At the 1280×800 design size the content width is 1104px: 300 + 32 + 772.
  The detail is capped at 760px, leaving a little breathing room.
- The master does not scroll at six items. If categories grow past eight, it
  gets its own vertical scroller.
- The detail is an independent vertical scroller with 96px bottom padding. The
  master stays visible while the detail scrolls.
- At 1920×1080 the whole design is zoomed, so the proportions are unchanged.

### 5.2 Focus model

Two zones: **master** and **detail**.

- **On open:** focus the selected master item. Default to Playback, or the last
  section used in this session. This makes the map discoverable before the
  viewer commits to a section.
- **Up/Down in master:** move the selection. The detail updates immediately
  (selection follows focus) and its scroll resets to the top. This lets the
  viewer preview sections without entering them.
- **Right or A/Enter in master:** move focus to the first focusable control in
  the detail, not merely to the pane.
- **In detail:** normal spatial navigation. Left at the left edge — when there is
  no focusable candidate inside the detail — returns to the selected master item,
  not the nearest category. This is important: a detail control halfway down the
  page must not select a different category.
- **Left from master:** opens the nav rail, as it does elsewhere. The master is
  content; the rail is further left.
- **Back:** leaves Settings from anywhere. Both panes are one screen, so this is
  the least surprising behaviour. Left is the way back to the master. If user
  testing shows people expect Back to go to the master first, change it in one
  place; do not add a second mental model now.
- **Section change:** reset the detail scroll to the top. Re-entering a section
  also starts at the top. Remembering per-section scroll is possible later but
  not worth the state in Phase 1.
- **After a save:** do not move focus. The control keeps the ring, the value
  updates, and the master summary changes.

### 5.3 Focus-engine additions

The current engine already special-cases Search; add two generic attributes
rather than branching on "settings":

- `data-focus-enter="<selector>"` on a master item. On Right, if the focused
  element has this attribute, focus the first focusable element inside the
  target selector. This replaces "Right does nothing" with the expected TV
  behaviour.
- `data-focus-return="<selector>"` on the detail pane. On Left, if the focused
  element is inside this pane and there is no focusable candidate to its left
  inside the same pane, focus the target selector (the selected master item).
  Left inside a horizontal bitrate row still moves within that row.

Guard both with `!scope` and `!fromRail`, and add unit tests with a master/detail
fixture. This is a small, reusable extension; it is not a settings-specific hack.

### 5.4 Saving

- Fetch settings once when the screen mounts. Keep a ref for the latest confirmed
  value and React state for rendering.
- Every change saves immediately, as today. There is no Save button.
- Show a quiet, non-focusable status in the detail header: `Saving…`,
  `Saved`, or `Couldn't save`.
- Serialize writes, or ignore stale responses by sequence number, so a slow
  earlier response cannot overwrite a later change. On failure, roll the
  affected value back to the last confirmed value and show an inline error with
  a focusable **Try again**.
- Admin actions have their own busy and result state. They must not disable
  unrelated preferences.
- Do not render a single page-level error at the bottom. Put the error in the
  section that failed.

### 5.5 Mouse, touch and keyboard

- Mouse click on a master item selects it and moves focus into the detail. Mouse
  focus on a master item also selects it, so the two input models agree.
- Touch: tap a category to open it; the detail scrolls normally.
- Hover changes nothing.
- Keyboard: arrows, Enter and Back follow the same rules as the remote.

### 5.6 Accessibility

- Master is a `<nav aria-label="Settings sections">`; each item is a real
  `<button>` with `aria-current="true"` when selected. Do not use tab roles
  without a real tablist.
- The detail is a `<section>` labelled by its `<h2>`.
- The scope chip is text, not colour alone.
- The save status uses `role="status"` and polite live updates.
- Selected master state has an accent bar and a filled background, not just an
  accent colour.
- Focus ring stays 3px accent with 3px offset.
- Reduced motion disables pane transitions; section changes are instant.
- Disabled controls are actually `disabled`, and their reason is in adjacent
  text and `aria-describedby`.

### 5.7 States

| State | UI |
|---|---|
| Settings loading | Skeleton or a delayed spinner; the master can render with placeholder summaries |
| Settings fetch failed | Error in the detail with Retry; master disabled |
| Section data loading (libraries, native, display) | Inline "Checking…" row inside the section, not a full-screen block |
| Save failed | Inline error in the section, with Try again |
| No libraries | "No libraries are visible to this account." |
| No stopped shows | "Nothing stopped." in the Stopped tab |
| Native engine unavailable | Disabled Native option, reason text, Details |
| Non-admin | Server shows Refresh content only; no server-wide actions |
| Update available | About summary and rail Settings badge |
| Update failed | Existing error state in the update dialog |

## 6. Visual and content rules

- **Master item:** 72px minimum height, 16px horizontal padding, label 0.95rem
  at 650 weight, summary 0.78rem at 500 weight in muted. One or two lines. The
  selected item gets a 3px accent bar on the left and a subtle accent-tinted
  background. Focus adds the standard ring.
- **Detail header:** section title at 1.35rem/700, one-sentence description at
  0.85rem muted, scope chip right-aligned (or below on narrow widths). The title
  is the page's `h2`.
- **Groups:** 28px apart. Group title 0.95rem/650. Hint 0.82rem muted, max 68ch.
  Controls 8px under their label.
- **Controls:** reuse `.tab` for segmented choices. Active state uses accent
  border and fill plus `aria-pressed`; disabled uses opacity and the real
  `disabled` attribute. Keep class names static and drive active state with
  `data-active` so React cannot remove `is-focused`.
- **Rows:** reuse `.settings-row` for label plus actions. Ensure the focus ring
  is never clipped; allow wrapping rather than squeezing five actions below
  their minimum width.
- **Hints:** one sentence is always visible. Longer explanations and technical
  diagnostics go behind a **Details** disclosure. Do not hide safety
  information: destructive consequences belong in the confirmation, visible.
- **Icons:** optional 20px monochrome icons for the six categories (play,
  language, home, user, server, info). Text remains primary. If they add noise,
  omit them.
- **Copy:** sentence case, second person, concrete. Scope labels are exactly
  "This device", "This account", "Server-wide", "This app". Use
  "Administrator" as a badge, not an icon alone.
- **No** hero, no settings search, no cards inside cards. Use spacing and
  dividers for hierarchy.

## 7. Mapping from today

| Today | Proposed | Change |
|---|---|---|
| Settings → Playback (bitrate) | Playback → Video quality | Same control, new home |
| Settings → Audio language | Languages → Audio | Same editor, new home |
| Settings → Subtitles | Languages → Subtitles | Same editor, new home |
| Settings → Playback engine | Playback → Engine | Status and diagnostics behind Details |
| Settings → Display | Playback → HDR | Mode stays; detection details disclosed |
| Settings → Next episode | Playback → Up next | Same control, new home |
| Settings → Home button | Home & menus → Shelves | No separate route |
| Manage Home → Shelves | Home & menus → Shelves | Folded in as a tab |
| Manage Home → Your shows order | Home & menus → Your shows | Folded in as a tab |
| Manage Home → Stopped watching | Home & menus → Stopped | Folded in, with an empty state |
| Settings → Libraries in the rail | Home & menus → Rail | Folded in as a tab |
| Settings → Library maintenance | Server | Admin-only, confirmations, own section |
| Settings → Account | Account | Add credential storage and sign out |
| Settings → About | About | Add version and updates |
| Rail → Check for updates | Rail footer | Stays; rail item shows a badge |
| Rail → Refresh content | Settings → Server | Moved beside Scan and Refresh metadata |
| Settings → About → Check for updates | Rail → Check for updates | Moved out of About |
| Rail → Sign out | Account and rail | Same confirmation in both places |
| Rail account chip (`div`) | Button opening Settings → Account | Fix the dead control |
| Manage Home route | Settings with `section: 'home'` | Remove the extra route |

Stored keys do not change in the first phase. This is a UI refactor, not a data
migration.

## 8. Implementation outline

### 8.1 Files

```
src/renderer/src/screens/settings/
  SettingsScreen.tsx        shell, fetch, section switching, status
  SettingsMaster.tsx        six items, summaries, selection
  SettingsDetail.tsx        header, scope chip, section switch
  sections/Playback.tsx
  sections/Languages.tsx
  sections/Home.tsx         Shelves / Your shows / Stopped / Rail tabs
  sections/Account.tsx
  sections/Server.tsx
  sections/About.tsx
  useSettingsEditor.ts      optimistic update, save queue, rollback
  summaries.ts              pure summary functions
  primitives.tsx            SettingGroup, ChoiceRow, OrderedList, ActionRow,
                            ScopeChip, Disclosure
```

`src/renderer/src/screens/ManageHome.tsx` is folded into `sections/Home.tsx` and
the route is removed. `Settings.tsx` becomes a thin re-export or is renamed.

### 8.2 State

- Keep the existing `Settings` shape and `settings.get()` / `settings.set()`.
- One fetch in `SettingsScreen`; pass settings and `update` down.
- `useSettingsEditor` owns the confirmed value, the optimistic value, the save
  sequence and the inline error.
- Section-specific data is fetched lazily on first selection and cached:
  libraries for Home & menus, native status for Playback, display info for
  Playback.
- Summaries are pure functions over `Settings`, `SessionInfo` and the small
  section-data caches. Unit-test them.

### 8.3 Routing

- Route `{ name: 'settings'; section?: SettingsSection }`.
- Remove `{ name: 'manage-home' }`.
- Rail Settings opens `settings` with no section, or the last section.
- Account chip opens `settings` with `section: 'account'`.
- A future deep link (for example, from an update notification) can open
  `section: 'about'`.
- Back still pops the route stack. There is no nested route for a category.

### 8.4 Permissions

- Add `isAdministrator` to `UserInfo` (from `/Users/Me` `Policy.IsAdministrator`)
  or to `SessionInfo`.
- Hide the Server category for non-admins.
- Keep the server's refusal handling anyway; the policy can change and the API
  can disagree.
- Add confirmations for Scan libraries and Refresh metadata.

### 8.5 Tests

- Focus engine: `data-focus-enter` from master to the first detail control;
  `data-focus-return` from the first control in detail to the selected master;
  Left inside a horizontal row stays in the row; Left from master still opens
  the rail.
- Component: initial focus on master; Up/Down changes the detail and summary;
  Right/A enters; Left returns to the selected category; Back leaves; changing a
  setting updates the master summary; save failure rolls back and shows an
  inline error; rapid reorder does not flicker backwards; non-admin has no
  Server category; admin confirmations and busy states; each Home tab.
- Snapshot or screenshot at 1280×800 and 1920×1080 for every section, with
  master and detail focus, and with a save error.
- No new live-server tests are needed; the existing mock can back component
  tests.

### 8.6 Documentation

- Replace `ux.md` §9 with the new IA and interaction model.
- Update README paths such as "Settings → Playback engine" and
  "Settings → Library maintenance".
- Add the scope labels and admin gating to the UX spec.
- Add a release note that names the new sections and where old settings moved.

## 9. Phases

### Phase 0 — agree the direction

Confirm the six categories, the Back behaviour, admin gating, folding Manage
Home, and whether per-account settings are in scope now.

### Phase 1 — shell and easy sections (done)

- Master–detail shell, primitives, summaries, save queue.
- Playback, Languages, Account, About.
- Focus-engine attributes and tests.

### Phase 2 — Home and Server (done)

- Fold Manage Home into the Home tabs; remove the route.
- Add `isAdministrator`, gate Server, add confirmations.
- Make the account chip open Account; add sign out to Account.
- Move Check for updates to About; add the rail badge.

### Phase 3 — polish (next)

- Per-account settings decision and, if approved, a migration.
- Full visual QA at 1280×800 and 1920×1080.
- Release note and any README follow-ups.

Rough effort: Phase 1 one to two days, Phase 2 one to two days, Phase 3 one day,
excluding a per-account storage migration.

## 10. Risks and trade-offs

- **Master-first adds a press** to the most common task (bitrate). Live preview
  and defaulting to Playback keep it cheap. If this is a real problem, focus the
  first detail control on repeat visits while leaving the master visible.
- **The focus engine is central.** A small generic addition is safer than
  screen-specific branching, but it needs geometry tests.
- **Folding Manage Home** makes the Home detail the longest section. Tabs and
  scroll contain it; if it still feels heavy, keep it as a drill-down page.
- **Removing the Manage Home route** changes the Back stack. Verify focus and
  scroll restoration from the rail and from Settings.
- **Admin gating** depends on a new session field. Test with a non-admin account
  and with a changed policy.
- **Moving updates** may reduce discoverability. The rail action keeps its own
  dot and the About summary still names a waiting release.
- **Per-account settings are a larger change.** Do not bundle the storage split
  into Phase 1; label the current scope honestly first.
- **No settings search.** At six categories it is unnecessary. Revisit only if
  the master grows past eight or nine destinations.

## 11. Decisions

1. **Six categories, HDR inside Playback.** Chosen.
2. **Manage Home folded into Home & menus tabs.** Chosen.
3. **Back leaves Settings; Left returns to the master.** Chosen.
4. **Check for updates in the rail, with a dot on the action.** Chosen.
5. **Server visible to everyone; server-wide actions administrator-only.** Chosen.
6. **Settings stay per install for now, scope labelled honestly.** Open follow-up.
7. **Master stays text-only.** Chosen; icons can be added without changing the
   structure.
8. **Name: Home & menus.** Chosen.

## 12. Next step

Phases 1 and 2 are implemented. The remaining work is a real-remote pass at
1280×800 and 1920×1080, then the per-account storage decision. The latter is a
data migration, not a layout change, and should not be bundled with further UI
polish.
