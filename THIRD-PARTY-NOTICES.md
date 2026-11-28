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
| ws | MIT | https://github.com/websockets/ws |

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
