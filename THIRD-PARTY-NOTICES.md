# Third-party notices

This repository contains no third-party media, artwork, logos or fonts. The app
icon and the demo fixture artwork are original project assets.

## beacon-linux

Parts of the focus/navigation engine, the input model and several TV layout
patterns (rail, rows, tiles, screen scrolling) are derived from
[beacon-linux](https://github.com/Winde/beacon-linux), which is MIT-licensed.
The full MIT notice and copyright line are in
[ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md).

The GitHub Releases updater in `src/main/updates.ts` is adapted from the same
project's updater, under the same MIT licence.

## Runtime dependencies

| Package | License | Project |
|---|---|---|
| Electron | MIT | https://www.electronjs.org/ |
| React / React DOM | MIT | https://react.dev/ |
| hls.js | Apache-2.0 | https://github.com/video-dev/hls.js |
| iconoir-react / iconoir | MIT | https://iconoir.com/ |

## FFmpeg audio sidecar

Windows and Linux releases bundle an FFmpeg executable under
`resources/ffmpeg/`. It runs as a separate process and is not linked into this
application. The app uses it only to remux unsupported audio (AC3, EAC3, DTS,
TrueHD) to AAC while the video is copied; Chromium still renders the video.

The binary is an unmodified **LGPL v3** build from
[BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds):

- Build tag: `autobuild-2026-11-27-12-42`
- FFmpeg version: `N-129333-g7fdb4c2341`
- Windows: `ffmpeg-N-129333-g7fdb4c2341-win64-lgpl.zip`
  (SHA-256 `7e877174f747a217d005f47cfad0295bc082c220af401a8e98edadc8d1f2e705`)
- Linux: `ffmpeg-N-129333-g7fdb4c2341-linux64-lgpl.tar.xz`
  (SHA-256 `b4e89471fe749b19164203c98a4f4481a5cc809abe1a4c714aab38ceebba451d`)
- Source and build scripts: the tag above at
  <https://github.com/BtbN/FFmpeg-Builds/releases/tag/autobuild-2026-11-27-12-42>
  and <https://github.com/FFmpeg/FFmpeg>. The upstream commit is encoded in the
  FFmpeg version string.
- License text: [licenses/ffmpeg-lgpl-3.0.txt](licenses/ffmpeg-lgpl-3.0.txt).

The pinned download and SHA-256 are in `scripts/fetch-ffmpeg.mjs`. The build is
checked for `--enable-gpl` and `--enable-nonfree` before it is packaged. This
project makes no changes to FFmpeg.

The application icon (`build/icon.svg` / `build/icon.png`) is the **Iconoir
"Tv" glyph**, rendered on a plain rounded background. It is not an AI-generated
asset. The Steam library artwork in `packaging/steam-art/` is composed from that
icon, a flat gradient and typography; no Jellyfin artwork or logo is bundled.

## Build and test dependencies

| Package | License | Project |
|---|---|---|
| electron-vite | MIT | https://electron-vite.org/ |
| electron-builder | MIT | https://www.electron.build/ |
| Vite | MIT | https://vite.dev/ |
| Vitest | MIT | https://vitest.dev/ |
| TypeScript | Apache-2.0 | https://www.typescriptlang.org/ |
| jsdom | MIT | https://github.com/jsdom/jsdom |
| Testing Library | MIT | https://testing-library.com/ |

The full license text for every installed package is kept in that package's
directory under `node_modules`. The runtime dependency licenses are also copied
into [licenses/](licenses) and shipped beside the packaged application. Packaged
Electron applications also include Electron's and Chromium's license files from
electron-builder.

## Jellyfin

This is an unofficial client. Jellyfin is a trademark of the Jellyfin project.
The application talks to the user's own Jellyfin server at runtime and does not
bundle Jellyfin media, artwork or logos.
