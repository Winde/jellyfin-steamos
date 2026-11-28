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

## mpv (bundled in the Linux AppImage)

The native playback engine drives an **mpv** process. The Linux AppImage ships
a pinned mpv build, so the engine works without installing anything:

| Component | License | Project |
|---|---|---|
| mpv | GPL-2.0-or-later | https://github.com/mpv-player/mpv |
| FFmpeg (LGPL build) | LGPL-2.1-or-later | https://ffmpeg.org/ |
| libplacebo | LGPL-2.1-or-later | https://github.com/haasn/libplacebo |
| libass | ISC | https://github.com/libass/libass |
| LuaJIT | MIT | https://luajit.org/ |
| SDL2 | zlib | https://libsdl.org/ |
| libstdc++ | GPL-3.0-or-later with GCC Runtime Library Exception 3.1 | https://gcc.gnu.org/ |

[licenses/mpv-bundle.txt](licenses/mpv-bundle.txt) is the complete notice: it
also covers libunibreak, glslang, SPIRV-Tools, fast_float and libXpresent,
which are statically linked into the same executable, and it names the host
libraries that are not redistributed, including glibc, fontconfig, FreeType,
HarfBuzz, FriBidi, GnuTLS, libva, Vulkan, X11, Wayland, PulseAudio and ALSA.

The exact versions, build configuration and container image are recorded in
`resources/mpv/version.txt` inside the package and are pinned in
[packaging/mpv/versions.env](packaging/mpv/versions.env). FFmpeg is built
without `--enable-gpl`, `--enable-version3` and `--enable-nonfree`, so the mpv
payload is GPLv2-or-later. libstdc++ is statically linked under the GCC Runtime
Library Exception, which permits distributing the combined binary.

- The complete corresponding source for those exact versions is attached to
  every release that contains the AppImage: the mpv, libplacebo, libass,
  FFmpeg and fast_float tarballs, verified against the pinned SHA256, plus
  `mpv-build-recipe.zip` with the build script and container recipe.
- mpv runs as a separate program over a JSON IPC socket; this app does not link
  `libmpv` or copy its code, so the MIT-licensed application itself stays MIT.
- The full texts are in [licenses/GPL-2.0.txt](licenses/GPL-2.0.txt),
  [licenses/LGPL-2.1.txt](licenses/LGPL-2.1.txt),
  [licenses/GPL-3.0.txt](licenses/GPL-3.0.txt) and
  [licenses/GCC-exception-3.1.txt](licenses/GCC-exception-3.1.txt), with the
  permissive notices alongside them. They are readable in the app under
  **Settings → About → Licences and notices**.
- The only file this project authors for native playback is its own
  MIT-licensed Lua UI, `resources/mpv/jellyfin.lua`.
- No Deck Video Player code was copied into this repository. That project is
  GPL and was used only as behavioural and architectural reference; the native
  service and Lua UI here were written independently.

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
