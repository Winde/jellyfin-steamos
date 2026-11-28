# Changelog

## 0.4.0

- Added the optional **FFmpeg** playback engine in Settings. It runs the bundled
  LGPL FFmpeg as a separate local process and remuxes AC3/EAC3/DTS/TrueHD audio
  to AAC while copying the video, so the server can use DirectPlay instead of an
  audio transcode. Video still renders in Chromium; Web remains the default.
- Seeks in the FFmpeg engine restart the local stream at the target position,
  and progress, resume and duration use the item's absolute timeline.
- The player labels local-audio playback **Direct play · local audio**, and a
  failed sidecar stream falls back to the server/Web path.
- Added pinned FFmpeg downloads with SHA-256 and LGPL-clean checks, plus bundled
  licence notices.
- Linux AppImage and Windows installer/portable release builds now include the
  platform FFmpeg binary; the release workflow builds both.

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
