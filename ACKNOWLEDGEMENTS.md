# Acknowledgements

## beacon-linux

The spatial focus engine, the TV input model, several layout patterns and the
GitHub Releases updater in this project are derived from
[beacon-linux](https://github.com/Winde/beacon-linux), an MIT-licensed Electron
client.

```
MIT License

Copyright (c) 2026 Winde

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Jellyfin

This is an unofficial client. Jellyfin is a trademark of the Jellyfin project.
The app talks to the user's own Jellyfin server and bundles no Jellyfin media or
artwork.

## mpv

The native playback engine uses [mpv](https://mpv.io/), a GPLv2-or-later
program. The Linux AppImage ships a pinned mpv build and its libraries; the
exact sources and the build recipe are attached to every release that contains
it, and the licence texts are readable in the app under **Settings → About →
Licences and notices**. The Lua UI, `resources/mpv/jellyfin.lua`, is this
project's own MIT code.

The native player's architecture (one mpv process, a Lua OSD, gamescope WSI,
`vo=gpu-next`) was informed by publicly documented approaches such as Deck
Video Player. No Deck Video Player code was copied; its GPL code is not present
in this repository.

## Third-party libraries

- [Electron](https://www.electronjs.org/)
- [React](https://react.dev/)
- [electron-vite](https://electron-vite.org/)
- [hls.js](https://github.com/video-dev/hls.js)
- [iconoir](https://iconoir.com/)
- [ws](https://github.com/websockets/ws)
- [Vitest](https://vitest.dev/)

Each keeps its own license; see `node_modules` and the packaged notices.
