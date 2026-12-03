# Native mpv playback (experimental)

An optional second playback engine. Electron stays the library, settings and
navigation shell; `mpv` plays the original file in its own fullscreen window.
Web remains the default engine.

Status: implemented and verified on Linux with the bundled mpv: DirectPlay of a
4K HEVC HDR10 title at 23.976 fps through VAAPI and gpu-next, with the native OSD
and return to the library. Steam Deck / TV acceptance, including real HDR
output, has not been signed off yet.

## Why native exists

The Web player renders video inside Electron's window. On SteamOS Game Mode
that window is an X11/XWayland surface, and Electron/Chromium cannot present
HDR there: the diagnostics show a 24-bit sRGB surface and
`dynamic-range: standard` even when the TV is HDR-capable. Force HDR only
changes what the app advertises to Jellyfin; it cannot make the X11 window HDR.

The HDR path that works in Game Mode is a Vulkan client under gamescope, using
the gamescope WSI layer. Chromium and the libmpv render API both composite into
the SDR window, so the player process must own the window:

```
Electron (browse, settings, lifecycle)  ->  hide
mpv (fullscreen Vulkan window)          ->  vo=gpu-next, gamescope WSI, HDR10/HLG
```

Native exists for that case, not to replace the Web player. On a desktop
session it is a direct-play convenience with the trade-offs listed at the end.

## Architecture

- Electron shell: auth, Jellyfin negotiation, progress, settings, React tree.
- One mpv process per app session. It is spawned prewarmed when Native is
  selected in Settings, or lazily on the first play. It stays idle between
  videos.
- Control is one line-buffered JSON IPC socket in `$XDG_RUNTIME_DIR/jellyfin-tv/`
  (falling back to Electron's temp directory), `0700`.
- The renderer does not play native video. It shows a "Starting native player"
  overlay, then Electron **hides** the window. `hide()`/`show()` keeps the React
  tree, route, scroll and focus state; nothing is unmounted or reloaded.
- Returning: mpv stops, main sends `native:closed`, the renderer restores focus
  and commits, then sends `native:uiReady`. Main shows and focuses the window
  after that ack (400 ms fallback).

```
main
  JellyfinClient        PlaybackInfo, DirectPlay profile, progress
  NativePlayer          spawn, prewarm, IPC, tracks, hide/show
  NativeWindow          BrowserWindow.hide()/show()/focus()
mpv
  jellyfin.lua          ASS overlay, track menus, key/gamepad bindings
```

## Requirements and setup

- Linux only. macOS and Windows report the engine as unavailable.
- The released AppImage **bundles mpv**, so native playback needs nothing
  installed. Detection order:
  1. `JELLYFIN_MPV_PATH` (absolute path to an executable, for development)
  2. the bundled `resources/mpv/mpv` (built by `packaging/mpv/build.sh`; absent
     from a plain `npm run build`)
  3. `mpv` on `PATH`
  4. Flatpak `io.mpv.Mpv`
- The bundled build is pinned in `packaging/mpv/versions.env`, built against
  glibc from an older Debian base, and includes `vo=gpu-next`, VAAPI,
  SDL2 gamepad and Lua. It is GPLv2-or-later (mpv) with an LGPL FFmpeg; the
  exact sources, the build recipe and every licence text ship with the release
  and are readable in **Settings → About → Licences and notices**. Nothing is
  committed to this repository: the release workflow builds it.
- The recipe builds mpv without `VK_KHR_internally_synchronized_queues`:
  gamescope's WSI layer on SteamOS 3.8.x aborts on queues created with that
  flag (`ValveSoftware/gamescope#2261`), and the extension only replaces
  libplacebo's queue locking. The patch is in
  `packaging/mpv/container-build.sh`; HDR is unaffected.
- Like any desktop player, it uses the host's Vulkan/VAAPI drivers, X11 or
  Wayland libraries, font stack and PulseAudio/ALSA. SteamOS and desktop
  distributions provide those; [packaging/mpv/README.md](../packaging/mpv/README.md)
  lists the exact set. The app and Web playback do not need them.
- On a development build, or if the binary is missing, the Flatpak build works
  too:

  ```sh
  flatpak install flathub io.mpv.Mpv
  ```

  The socket and a copy of the Lua UI live in `$XDG_RUNTIME_DIR/jellyfin-tv/`,
  which the Flatpak spawn is granted with
  `--filesystem=xdg-run/jellyfin-tv`. The script is copied there because the
  sandbox cannot read the AppImage.
- Web is the default. The Native button is disabled when no mpv is found.

## Enable it

1. Settings → Playback → **Engine**.
2. Choose **Native (mpv)**. The status line shows the detected version, path
   and whether the process is prewarmed, for example
   `mpv 0.38.0 · /usr/bin/mpv · prewarmed`.
3. If mpv is missing, the hint names the reason and points at Flatpak or
   `JELLYFIN_MPV_PATH`.

Choose **Web (default)** to go back. Playback already in progress is not
migrated between engines.

## Controls

The native OSD mirrors the Web player: a back button, a centre play/pause
button, and subtitles, audio and speed controls at the right, with the same
pill sizes, focus ring, title block and scrim. It is drawn at the window size,
so icons and type are not stretched on wide screens. Move with the d-pad,
activate with A/Enter. A mouse click on the video pauses or resumes; clicking a
control uses it. Subtitles sit higher while the bar is visible so they clear
the progress bar.

Keyboard and SDL2 gamepad are bound in `resources/mpv/jellyfin.lua`; mpv runs
with `--no-input-default-bindings`. The launcher also passes
`--input-gamepad=yes` only when the discovered mpv was built with SDL2 gamepad
support (mpv aborts on an unknown option, so the app probes for it first), so
only these bindings apply.

| Action | Keyboard | Gamepad |
|---|---|---|
| Show controls / focus bar | ↑ / ↓, `m` | D-pad ↑ / ↓, Start |
| Move focus in the bar | ← / → (bar focused) | D-pad ← / → |
| Activate focused control | Enter | A |
| Play / pause | Space, Enter (bar not focused) | A (bar not focused) |
| Seek −10 s / +10 s; hold to scrub | ← / → (bar not focused) | D-pad ← / → (bar not focused) |
| Paused scrubber | ↑ while paused, ← / → move, A jumps | D-pad ↑ while paused |
| Seek −60 s / +60 s | `,` `[` / `.` `]` | LB / RB, LT / RT |
| Volume −/+ | `-` / `=` | TV volume |
| Subtitles menu shortcut | `s` | — |
| Audio menu shortcut | `a` | — |
| Back | Esc, Backspace (close menu → hide bar → stop) | B |
| Mouse | move reveals controls; click video pauses/resumes; click a control uses it | |

Menus list mpv's `track-list`, including an **Off** entry for subtitles.
Subtitles are selected by mpv track id, mapped from Jellyfin's FFmpeg stream
index (see below). Quality is not offered natively because the engine always
DirectPlays; speed is handled by mpv.

When the account may manage subtitles, the subtitle menu also ends with
**Search online…**. The OSD asks the main process for the server's provider
results through mpv's shared `user-data` properties, cycles the language in the
first row, downloads the chosen result, then adds it with `sub-add` and selects
it without restarting playback. Image-only downloads still need the Web player
so the server can burn them in.

Left/right is a two-speed seek, matching the Web player. A tap steps ±10 s;
holding keeps moving and accelerates through 1, 3, 10 and 30 minutes of media
per second, with a pill above the bar showing the step and the target time in
place of the current one. The picture pauses while a held seek runs and
resumes on release. This needs key-up events, which the Lua gets from mpv's
complex bindings (0.36+); an older build falls back to a fixed ±10 s per press.
Up while paused enters the same scrubber as the Web player: left/right move
the marker, A jumps there (or plays if it is already there), Down leaves it.

Steam Input can present the pad as a standard gamepad with the **Gamepad** or
**Gamepad with Joystick Trackpad** template. The bundled build includes SDL2
gamepad support. An external build that lacks it makes the app omit
`--input-gamepad=yes`, and the fallback is a Steam Input layout that maps the
pad to these keyboard keys. Stock Flatpak/system mpv builds differ here; it is
not guaranteed. The Flatpak `io.mpv.Mpv` 0.42 build in the lab has no gamepad
option, which is one reason the AppImage ships its own build.

## HDR

Flags passed to mpv:

```
--vo=gpu-next
--gpu-context=x11vk        (wayland when DISPLAY is unset; override with
                            JELLYFIN_MPV_GPU_CONTEXT)
--target-colorspace-hint=yes
--hwdec=auto-safe
--video-sync=audio
```

`target-colorspace-hint` hints the target colourspace to the compositor,
letting gamescope switch the output to HDR (HDR10 metadata on the TV). The app
does not bundle the layer; it relies on the host's Vulkan setup (SteamOS ships
it with gamescope).

A player-side "HDR"/"HLG" badge is drawn from `video-params` and only describes
the source. It is not proof of output. **The TV's own HDR indicator is the only
real proof.**

Not yet validated: Steam Deck VA-API/HDR switching, gamescope focus and input
in Game Mode, and a TV HDR acceptance run. A desktop Linux session with
XWayland is the current lab environment; it can validate IPC, direct play,
tracks, lifecycle and process/window prewarm, not Game Mode HDR.

## Prewarm modes

`JELLYFIN_MPV_PREWARM` selects how mpv is started:

| Value | Behaviour |
|---|---|
| `process` (default) | mpv runs idle with `--force-window=no` (and a minimized window); saves process start, not video-output init. |
| `window` | `--force-window=yes --window-minimized=yes`; initialises the VO but may steal focus or be ignored by gamescope. |
| `none` | Spawn on play only; no idle process. |

`JELLYFIN_MPV_WINDOW_MINIMIZED=0` stops the process-prewarm spawn from passing
`--window-minimized=yes`.

Measure cold, `process` and `window` separately. Under gamescope, minimize may
not be honoured and a mapped window may take focus, so `process` is the default
until measurements say otherwise. Prewarm only affects startup latency; it does
not change playback or HDR behaviour.

## Auth and security

- The token is removed from every URL handed to mpv. `api_key`, `apikey`,
  `token`, `access_token` and `x-emby-token` query parameters are stripped
  before `loadfile` and before external subtitle `sub-add`.
- `Authorization: MediaBrowser ...` is set once over IPC
  (`http-header-fields`) before loading, so it also covers subtitle requests.
- The token never appears in mpv argv, the IPC log, or the debug log.
- The runtime directory is created `0700`; the copied Lua script is `0600`.
- `JELLYFIN_DEBUG_NATIVE=1` logs lifecycle phases, `file-loaded`, track failures
  and exit reasons — never URLs, headers or command payloads.

## DirectPlay and the profile

Native negotiation uses `buildNativeDeviceProfile`: broad containers and
codecs, audio passthrough codecs, text subtitles External, image subtitles
Embed (never burned in), no `CodecProfiles`, and an empty
`TranscodingProfiles` list. The bitrate limit is effectively unlimited.

The engine accepts only a response with `mode: 'direct'` and
`playMethod: 'DirectPlay'`. If the server insists on transcoding (unsupported
source, policy, or a stream it will not serve statically), `start()` refuses
before spawning and the app falls back to the Web player with a short notice.
That is intentional: native exists for the original file, not for HLS.

## Progress, resume and tracks

- The start position is set as the mpv `start` property before `loadfile`;
  with direct play `time-pos` is absolute media time, so it is reported as-is.
- Progress uses the existing queue: `startPlayback` at handoff, every 10 s,
  then pause/seek/stop. `PlayMethod` is `DirectPlay`.
- On close, a stop report carries the last observed position. On a crash or
  IPC loss it is marked failed. The report does not block window return; the
  disk-backed queue retries it.
- Jellyfin's `MediaStreams[].Index` is the FFmpeg stream index, not an mpv track
  id. Audio and subtitle selection map through `track-list[].ff-index`.
- External text subtitles are added with `sub-add` only when no embedded track
  with that FFmpeg index exists, so menus do not show duplicates.
- The renderer is not mounted during native playback; main owns all reporting.

## Lifecycle and return

- `start()` claims the session before any await, so a double click cannot open
  two players. Only one native playback runs at a time.
- Load happens paused while Electron is still visible (the handoff overlay is
  up). Electron hides after `file-loaded` and track selection; then playback
  unpauses.
- Terminal paths — `end-file`, mpv exit, IPC close, start failure after hiding
  — all route through one idempotent finish, so the window is restored and the
  stop report sent exactly once.
- While a video is playing unpaused, main holds Electron's
  `powerSaveBlocker` (`prevent-display-sleep`); pausing, stopping, a crash or
  dispose releases it. mpv's own `--stop-screensaver` is not enough here: with
  `--gpu-context=x11vk` it only uses the X11 screen saver extension, which
  Wayland compositors ignore. Desktop X11 and Wayland sessions get Chromium's
  native paths (XSS, idle-inhibit, or the freedesktop ScreenSaver D-Bus API).
  Game Mode still needs a Deck check: gamescope currently exposes none of those
  inhibit APIs.
- Return does **not** bump the app's refresh key or clear Home/Detail caches.
  The previous route, scroll and focused element are kept.
- A 350 ms input grace period after return ignores a held Back/B so it cannot
  close the screen it just returned to.
- On app quit, mpv gets `quit`; it is killed if it does not exit. A crashed mpv
  is restarted on the next play, and the Web player is used if that fails.

## Troubleshooting

| Symptom | Check |
|---|---|
| Native button disabled | `mpv --version` works, `flatpak info io.mpv.Mpv` succeeds, or set `JELLYFIN_MPV_PATH`. |
| "mpv is not installed." | Same as above; restart the app after installing so detection re-runs. |
| Flatpak starts but no UI/socket | The app passes `--filesystem=xdg-run/jellyfin-tv`; confirm `flatpak run --command=mpv io.mpv.Mpv --version` works. |
| No HDR on the TV | Confirm gamescope/gamescope WSI on the host, `--gpu-context=x11vk`, and an HDR10/HLG source. Trust the TV indicator, not the badge. Desktop Mode is not the Game Mode path. |
| Focus does not return | Check `JELLYFIN_DEBUG_NATIVE=1` output for `closed` and the UI-ready ack; the 400 ms fallback should still show the window. |
| Pad does nothing in mpv | mpv build without SDL2 gamepad support; use a Steam Input keyboard layout. |
| Everything else | `JELLYFIN_DEBUG_NATIVE=1 npm run dev` (or launch the AppImage from a terminal). Logs contain no tokens. |

## Verification status

- Unit-tested: mpv discovery and argv, prewarm mode parsing, IPC framing and
  timeouts, DirectPlay-only start, idempotent close/window restore, Lua script
  copy and permission, track index mapping, token stripping, tokenless
  subtitle URLs, settings normalization, renderer focus restore and Web
  fallback.
- Lab (Linux, XWayland): pending on this branch — direct play against a test
  server, auth header, progress, process/window prewarm, 20 open/close cycles.
- Deck/TV gate: not done. HDR in Game Mode, gamepad delivery under gamescope,
  VA-API, and the latency budget all need a real Deck + HDR TV.

Nothing above claims a Deck pass. Treat native as experimental until that
checklist is signed off.

## Limitations

- Linux only; experimental; one playback at a time.
- Not at parity with the React player: no Up Next, quality picker, speed menu,
  trickplay or the Web player's focus rules.
- No mouse UI; the Lua overlay is keyboard/gamepad only.
- Stock mpv gamepad support varies by build.
- The server must direct-play; anything that needs a transcode uses Web.
- Two applications exist while mpv is alive (Electron + mpv), by design. A Flatpak mpv adds its sandbox helper processes, so the OS process count is higher than two.
- HDR output depends on the host's gamescope/Vulkan stack, which the AppImage
  does not control.
