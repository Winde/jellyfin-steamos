# Installing on SteamOS (Steam Machine, Steam Deck)

The AppImage is the only published Linux build. SteamOS is image-based: keep
everything in `/home` and do not copy files into `/usr`. What follows lives in
`/home`, so it survives system updates.

## Fast path

In Desktop Mode, with Steam running:

```sh
curl -fsSL https://github.com/Winde/jellyfin-steamos/releases/latest/download/install.sh | bash
```

Prefer to read it first:

```sh
curl -fsSLO https://github.com/Winde/jellyfin-steamos/releases/latest/download/install.sh
less install.sh
bash install.sh
```

The script downloads and verifies the AppImage, installs it to
`~/Applications/Jellyfin-TV.AppImage`, adds a Steam shortcut, and applies the
library artwork. After that the app keeps itself current (see
[Updates](#updates)); re-run the installer to repair an install. `--no-steam`
installs without the shortcut; `--version vX.Y.Z` pins a release; `--force-art`
replaces artwork you changed in Steam with the packaged set; `--uninstall`
removes the local files. It installs nothing outside `$HOME`; the only files
elsewhere are temporary ones it cleans up.

It cannot choose the controller layout (Steam owns that per-shortcut setting),
so do this once: **Jellyfin TV → Properties → Controller → Gamepad** (or
**Gamepad with Joystick Trackpad**). Use one of those two templates; the app
reads a standard gamepad.

The manual steps below remain as the fallback.

## One-time setup

1. Switch to Desktop Mode: **Steam button → Power → Switch to Desktop**.
2. Download `Jellyfin-TV-<version>-x86_64.AppImage` from the latest
   [release](https://github.com/Winde/jellyfin-steamos/releases).
3. Put it in `~/Applications` (create the folder if it is not there) and make it
   executable. In Dolphin: right-click → **Properties → Permissions → Is
   executable**. Or from a terminal:

   ```sh
   mkdir -p ~/Applications
   mv ~/Downloads/Jellyfin-TV-*.AppImage ~/Applications/Jellyfin-TV.AppImage
   chmod +x ~/Applications/Jellyfin-TV.AppImage
   ```

4. Open Steam in Desktop Mode, then **Games → Add a Non-Steam Game → Browse**
   and pick `~/Applications/Jellyfin-TV.AppImage`.
5. Open the new entry's **Properties → Controller** and choose the **Gamepad**
   template (or **Gamepad with Joystick Trackpad**), so the app receives a
   standard gamepad. Leave **Enable the Steam Overlay while in-game** on: Steam
   Input and the on-screen keyboard both depend on it.
6. Return to Game Mode (**Return to Gaming Mode** on the desktop, or Steam →
   Power) and launch Jellyfin TV from the Non-Steam section of your library.

The first launch discovers Jellyfin servers on the LAN (UDP 7359) and offers
Quick Connect or a username and password. On a Steam Machine or Deck, `STEAM` +
`X` opens the on-screen keyboard for text fields.

## Native mpv playback (optional)

The default Web player runs inside Electron and cannot present HDR in Game
Mode. Native playback hands the file to a fullscreen mpv process instead. It is
experimental and Linux-only.

1. Nothing to install: the AppImage carries its own pinned mpv build. A
   development or stripped build without it can still use a Flatpak mpv
   (`flatpak install flathub io.mpv.Mpv`) or `JELLYFIN_MPV_PATH`.
2. Open **Settings → Playback engine** and choose **Native (mpv)**. The status
   line should show the mpv version; if the button is disabled, no mpv was
   found.
3. Keep the shortcut's **Gamepad** template. The bundled build includes SDL2
   gamepad support; on an external build without it, map the pad to keyboard
   keys in Steam Input. Keyboard and pad bindings are in
   [native-player.md](native-player.md#controls).

Real HDR in Game Mode and Deck/TV acceptance are still being validated: the
TV's HDR indicator is the proof, not a badge in the app. Choose **Web** to
return to the old engine at any time.

## Updates

Jellyfin TV updates itself: **Check for updates** at the foot of the left rail
compares this build with the latest stable release, downloads the new AppImage
beside the running one, verifies it against the release's `SHA256SUMS.txt`,
swaps it in and closes. Open Jellyfin TV again from Steam to use the new
version. It is a manual check; nothing installs silently.

Re-running the installer also replaces `~/Applications/Jellyfin-TV.AppImage` in
place, so the Steam entry and its appid stay valid; so does downloading the new
AppImage over the old file at the same path. Use either when the app cannot
replace itself, for example if the AppImage lives somewhere read-only.

The installer detects the existing Steam shortcut instead of adding a second
one, and does not touch what Steam stores for it: a renamed entry, a chosen
controller layout and library artwork you replaced or removed stay as they are.
Artwork it installed itself is refreshed on update. Use `--force-art` to put the
packaged hero, portrait, header and icon back. The desktop entry is also only
written when it does not exist.

## Staying signed in

SteamOS Game Mode has no keyring, so Jellyfin TV saves the session with
Electron's `basic_text` fallback: you stay signed in across launches, but the key
is baked into Chromium, so it is obfuscation rather than real encryption. In
Desktop Mode a real keyring may be available and the session is encrypted with
it. The sign-in screen says which case you are in.

## If it will not start

- **"Cannot mount AppImage"**: FUSE is unhappy. Add
  `--appimage-extract-and-run` to the Steam entry's launch options.
- **Nothing happens**: check the file is executable (`chmod +x`), and try
  launching it once from Desktop Mode to see the error.
- **A/B do nothing**: confirm the shortcut uses **Gamepad** or **Gamepad with
  Joystick Trackpad** in **Properties → Controller**. The app reads a real
  gamepad, not key presses.
- **Controller does nothing at all**: check the same setting and make sure the
  Steam Overlay is enabled.
- **Wrong icon or name in the library**: edit the entry's properties in Desktop
  Mode; Steam remembers it.

## Library art

The installer applies the project's own artwork: hero, portrait, header and
icon. There is no separate logo image because the wordmark is part of the hero.
For community art, use the SteamGridDB Decky plugin or set it manually in
Desktop Mode; this project does not bundle or download third-party art.
