# Bundled mpv

Builds the mpv that ships inside the AppImage. The binary is produced in a
Debian 11 container so the AppImage's glibc floor stays at 2.31, then installed
to `resources/mpv/`.

## Build locally

```sh
packaging/mpv/build.sh            # no-op when the pinned version is installed
packaging/mpv/build.sh --force    # rebuild
packaging/mpv/build.sh --output /tmp/mpv-out
```

podman is preferred; docker is the fallback. `MPV_CONTAINER_ENGINE`,
`MPV_BUILD_CACHE` and `MPV_BUILD_LOG_DIR` override the engine, the tarball
cache (`~/.cache/jellyfin-tv-mpv`) and the log directory
(`/tmp/opencode/mpv-build`).

`versions.env` holds the pins. Every tarball is checked against its SHA256
before the container starts; a mismatch aborts the build. Besides the four
source pins it carries build-only pins that Debian 11 cannot satisfy:
Vulkan-Headers (FFmpeg 9.1 needs >= 1.3.277, mpv >= 1.4.309, bullseye has
1.2), fast_float (libplacebo's submodule is empty in the GitHub tarball) and
libunibreak (bullseye ships no static archive and Bazzite's soname differs).
Build logs are kept outside the repository so a failure can be diagnosed
without a rebuild.

The container is `debian:11` (see `BUILD_IMAGE`). Debian 11 is EOL, so the
Dockerfile points apt at `archive.debian.org` (the frozen 11.11 snapshot).
meson and ninja come from pip/apt because the distro meson (0.56) is older
than the 1.3 that mpv 0.42 requires.

## How CI calls it

The release job runs `packaging/mpv/build.sh` once before
`npx electron-builder --linux AppImage`. It needs docker (present on
`ubuntu-latest`) and network access for the pinned tarballs. With the pins
unchanged the script exits immediately if `resources/mpv/mpv` and a matching
`version.txt` are already present, so a cached workspace does not rebuild.

## Artifact

- `resources/mpv/mpv` — one executable, mpv 0.42.0.
- `resources/mpv/version.txt` — provenance, written only after the binary ran
  in the build container: `mpv=`, `ffmpeg=`, `libplacebo=`, `libass=`,
  `image=`, `built=`, `config=`.
- `resources/mpv/jellyfin.lua` — owned by the app, not by this directory.
- No `lib/` directory: FFmpeg 9.1 (LGPL), libass, libplacebo (Vulkan +
  glslang/SPIRV), LuaJIT, SDL2, libunibreak, libXpresent and libstdc++ are
  linked statically into the binary.

## Patches

`container-build.sh` removes mpv 0.42's opt-in to
`VK_KHR_internally_synchronized_queues`. Mesa 26.1 advertises the extension,
mpv and libplacebo request it, and gamescope's WSI layer on SteamOS 3.8.x then
aborts (`vkroots.h:129: assert(obj)`) because its vendored vkroots retrieves
those queues with the legacy `vkGetDeviceQueue` and gets `VK_NULL_HANDLE`
(`ValveSoftware/gamescope#2261`). Without the opt-in mpv creates queues with
flags 0 and keeps its own queue locks; HDR and `vo=gpu-next` are unaffected.
The patch fails the build if the expected blocks are missing, so a version
bump cannot silently skip it.

Host libraries are deliberately not bundled: glibc, libgcc_s, zlib, the Vulkan
loader, VAAPI/DRM, X11/Wayland, fontconfig/freetype/harfbuzz, GnuTLS,
PulseAudio/ALSA. Those are the
system's GPU, font and audio stack and are present on any Debian 11+ desktop
and on Bazzite. A bare debian:11 container (no GPU, font or audio packages)
cannot run the binary by design; install the desktop stack or test on a
desktop system. The Debian 11 runtime set used for the smoke test is:
`libfontconfig1 libharfbuzz0b libfribidi0 libfreetype6 libva2 libva-drm2
libva-x11-2 libgnutls30 libvulkan1 libasound2 libpulse0 libx11-6 libxext6
libxcursor1 libxinerama1 libxi6 libxrandr2 libxss1 libxxf86vm1 libdrm2
libgbm1 libwayland-egl1 libwayland-client0 libwayland-cursor0 libxkbcommon0
zlib1g`.

mpv is built for X11/XWayland (`--gpu-context=x11vk`, which is what the app
selects whenever `DISPLAY` is set, including under gamescope). Native Wayland
output is not compiled because mpv 0.42 requires libwayland >= 1.23 and
wayland-protocols >= 1.38, while Debian 11 has 1.18/1.20. Supporting Wayland
would either raise the glibc floor or require bundling the Wayland client
libraries, which this build avoids on purpose.

The build uses `--vo=gpu-next` (Vulkan), VAAPI (`--hwdec=vaapi`), SDL2 gamepad
(`--input-gamepad`), LuaJIT (for `--script=jellyfin.lua`) and
`--input-ipc-server`.

## glibc floor

Debian 11's glibc 2.31. The binary runs on Debian 11+ and current Bazzite;
its highest referenced glibc symbol is GLIBC_2.29. The AppImage keeps that
floor as long as this build stays on Debian 11.

## Licence

mpv is GPLv2+, and the bundled mpv makes the AppImage's mpv payload GPLv2+.
FFmpeg is built without `--enable-gpl`, `--enable-version3` or
`--enable-nonfree`, so it is LGPL 2.1+; x264, x265 and fdk-aac are not built
or shipped. libass, libplacebo, LuaJIT, SDL2 and libunibreak are permissively
licensed or LGPL-compatible. Source URLs and hashes are in `versions.env`; the
mpv source is offered by the same repository that ships the AppImage.
