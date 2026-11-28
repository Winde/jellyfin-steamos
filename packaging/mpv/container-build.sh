#!/usr/bin/env bash
# Runs inside the build container. Everything here is pinned by ../versions.env
# (exported by build.sh); nothing reads the network or the host filesystem.
set -euo pipefail

PREFIX=/opt/mpv
SRC=/sources
WORK=/work
OUT=/out
LOGS=/logs
mkdir -p "$LOGS"
STEP=setup
trap 'echo "FAILED at $STEP"; tail -60 "$LOGS/$STEP.log" 2>/dev/null || true' ERR
JOBS=${JOBS:-$(nproc)}
export PKG_CONFIG_PATH="$PREFIX/lib/pkgconfig"
export PATH="$PREFIX/bin:/usr/local/bin:$PATH"

log() { printf '\n>>> %s\n' "$*"; }

extract() { # tarball dirname
    rm -rf "$WORK/src/$2"
    mkdir -p "$WORK/src"
    tar -xf "$SRC/$1" -C "$WORK/src"
    test -d "$WORK/src/$2"
}

log "Vulkan headers $VULKAN_HEADERS_VERSION"
extract "${VULKAN_HEADERS_URL##*/}" "Vulkan-Headers-$VULKAN_HEADERS_VERSION"
mkdir -p "$PREFIX/include" "$PREFIX/lib/pkgconfig" "$PREFIX/share/vulkan/registry"
cp -a "$WORK/src/Vulkan-Headers-$VULKAN_HEADERS_VERSION/include/." "$PREFIX/include/"
cp "$WORK/src/Vulkan-Headers-$VULKAN_HEADERS_VERSION/registry/vk.xml" \
   "$PREFIX/share/vulkan/registry/vk.xml"
# Headers are build-only; the loader (-lvulkan) is the host's. Pin the pc
# version to the headers so FFmpeg >= 1.3.277 and mpv >= 1.4.309 accept them.
cat > "$PREFIX/lib/pkgconfig/vulkan.pc" <<EOF
prefix=$PREFIX
includedir=\${prefix}/include
Name: Vulkan-Headers
Description: Vulkan header files (loader from the host)
Version: $VULKAN_HEADERS_VERSION
Cflags: -I\${includedir}
Libs: -lvulkan
EOF

# Static copies of the small system libs that must end up inside the binary.
cp /usr/lib/x86_64-linux-gnu/libz.a "$PREFIX/lib/"
cp /usr/lib/x86_64-linux-gnu/libluajit-5.1.a "$PREFIX/lib/"
cp /usr/lib/x86_64-linux-gnu/libSDL2.a "$PREFIX/lib/"
cp /usr/lib/x86_64-linux-gnu/libXpresent.a "$PREFIX/lib/"
# Hide the shared symlinks so the linker resolves -lSDL2/-lluajit-5.1 to the
# static archives in $PREFIX/lib. Headers stay installed.
rm -f /usr/lib/x86_64-linux-gnu/libSDL2.so \
      /usr/lib/x86_64-linux-gnu/libluajit-5.1.so

log "FFmpeg $FFMPEG_VERSION (LGPL, static)"
STEP=ffmpeg-configure
extract "${FFMPEG_URL##*/}" "ffmpeg-$FFMPEG_VERSION"
mkdir -p "$WORK/ffmpeg"
cd "$WORK/ffmpeg"
"$WORK/src/ffmpeg-$FFMPEG_VERSION/configure" \
    --prefix="$PREFIX" \
    --disable-shared --enable-static --enable-pic \
    --disable-programs --disable-doc --disable-debug \
    --disable-autodetect \
    --disable-gpl --disable-version3 --disable-nonfree \
    --disable-avdevice \
    --enable-vaapi --enable-vulkan --enable-gnutls --enable-zlib \
    --extra-cflags="-ffile-prefix-map=$WORK=/usr/src" \
    > "$LOGS/ffmpeg-configure.log" 2>&1
grep -q '^#define CONFIG_GPL 0$' config.h
grep -q '^#define CONFIG_VERSION3 0$' config.h
grep -q '^#define CONFIG_NONFREE 0$' config.h
grep -q '^#define CONFIG_LIBX264 0$' config.h
grep -q '^#define CONFIG_LIBX265 0$' config.h
grep -q '^#define CONFIG_LIBFDK_AAC 0$' config.h
grep -q '^#define CONFIG_VAAPI 1$' config.h
grep -q '^#define CONFIG_VULKAN 1$' config.h
grep -q '^#define CONFIG_GNUTLS 1$' config.h
make -j"$JOBS" > "$LOGS/ffmpeg-make.log" 2>&1
make install > "$LOGS/ffmpeg-install.log" 2>&1

log "libunibreak $LIBUNIBREAK_VERSION (static)"
STEP=libunibreak
extract "${LIBUNIBREAK_URL##*/}" "libunibreak-$LIBUNIBREAK_VERSION"
mkdir -p "$WORK/libunibreak"
cd "$WORK/libunibreak"
CFLAGS="-O2 -fPIC -ffile-prefix-map=$WORK=/usr/src" "$WORK/src/libunibreak-$LIBUNIBREAK_VERSION/configure" \
    --prefix="$PREFIX" --disable-shared --enable-static \
    > "$LOGS/libunibreak-configure.log" 2>&1
make -j"$JOBS" > "$LOGS/libunibreak-make.log" 2>&1
make install > "$LOGS/libunibreak-install.log" 2>&1

log "libass $LIBASS_VERSION (static)"
STEP=libass-configure
export CFLAGS="-O2 -ffile-prefix-map=$WORK=/usr/src"
extract "${LIBASS_URL##*/}" "libass-$LIBASS_VERSION"
mkdir -p "$WORK/libass"
(cd "$WORK/src/libass-$LIBASS_VERSION" && ./autogen.sh) \
    > "$LOGS/libass-autogen.log" 2>&1
cd "$WORK/libass"
"$WORK/src/libass-$LIBASS_VERSION/configure" \
    --prefix="$PREFIX" \
    --disable-shared --enable-static --enable-asm \
    > "$LOGS/libass-configure.log" 2>&1
make -j"$JOBS" > "$LOGS/libass-make.log" 2>&1
make install > "$LOGS/libass-install.log" 2>&1

log "libplacebo $LIBPLACEBO_VERSION (static, Vulkan + glslang)"
STEP=placebo-setup
extract "${LIBPLACEBO_URL##*/}" "libplacebo-$LIBPLACEBO_VERSION"
extract "${FAST_FLOAT_URL##*/}" "fast_float-$FAST_FLOAT_VERSION"
rm -rf "$WORK/src/libplacebo-$LIBPLACEBO_VERSION/3rdparty/fast_float"
cp -a "$WORK/src/fast_float-$FAST_FLOAT_VERSION" \
      "$WORK/src/libplacebo-$LIBPLACEBO_VERSION/3rdparty/fast_float"
meson setup "$WORK/placebo" "$WORK/src/libplacebo-$LIBPLACEBO_VERSION" \
    --prefix="$PREFIX" --libdir=lib --buildtype=release \
    --default-library=static \
    -Ddemos=false -Dtests=false -Dbench=false \
    -Dvulkan=enabled -Dopengl=disabled -Dd3d11=disabled \
    -Dvulkan-registry="$PREFIX/share/vulkan/registry/vk.xml" \
    -Dglslang=enabled -Dshaderc=disabled \
    -Dlcms=disabled -Ddovi=disabled -Dlibdovi=disabled \
    -Dunwind=disabled -Dxxhash=disabled -Dprefer_static=true \
    -Dc_args="-ffile-prefix-map=$WORK=/usr/src" \
    -Dcpp_args="-ffile-prefix-map=$WORK=/usr/src" \
    > "$LOGS/placebo-setup.log" 2>&1
ninja -C "$WORK/placebo" > "$LOGS/placebo-build.log" 2>&1
ninja -C "$WORK/placebo" install > "$LOGS/placebo-install.log" 2>&1

log "mpv $MPV_VERSION (static deps, X11 + Vulkan + VAAPI + SDL2 gamepad + LuaJIT)"
STEP=mpv-setup
extract "${MPV_URL##*/}" "mpv-$MPV_VERSION"
# Gamescope's WSI layer on SteamOS 3.8.x aborts when a client creates queues
# with VK_KHR_internally_synchronized_queues: its vendored vkroots retrieves
# them with vkGetDeviceQueue, gets VK_NULL_HANDLE and hits assert(obj). mpv 0.42
# opts into the extension whenever its headers and libplacebo allow it, so drop
# both requests and keep mpv's own queue locks. Upstream:
# ValveSoftware/gamescope#2261, misyltoad/vkroots#17.
STEP=mpv-patch
python3 - "$WORK/src/mpv-$MPV_VERSION" > "$LOGS/mpv-patch.log" 2>&1 <<'PY'
import pathlib
import sys

root = pathlib.Path(sys.argv[1], 'video/out/vulkan/context.c')
source = root.read_text()

extension = r'''#if defined(VK_KHR_internally_synchronized_queues) && PL_API_VER >= 365 && \
    LIBAVUTIL_VERSION_INT >= AV_VERSION_INT(60, 32, 100)
        VK_KHR_INTERNALLY_SYNCHRONIZED_QUEUES_EXTENSION_NAME,
#endif
'''

feature = r'''#if defined(VK_KHR_internally_synchronized_queues) && PL_API_VER >= 365 && \
    LIBAVUTIL_VERSION_INT >= AV_VERSION_INT(60, 32, 100)
    /*
     * libplacebo creates every queue with
     * VK_DEVICE_QUEUE_CREATE_INTERNALLY_SYNCHRONIZED_BIT_KHR when this is
     * requested, and hwdec_vulkan passes the flag on through
     * AVVulkanDeviceContext.queue_flags. Older lavu retrieves queues with
     * flags 0 and gets VK_NULL_HANDLE, so only request it from lavu that
     * knows the flags, and from libplacebo that will use it too.
     */
    VkPhysicalDeviceInternallySynchronizedQueuesFeaturesKHR synchronized_queues_feature = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_INTERNALLY_SYNCHRONIZED_QUEUES_FEATURES_KHR,
        .pNext = features.pNext,
        .internallySynchronizedQueues = true,
    };
    features.pNext = &synchronized_queues_feature;
#endif
'''

for block in (extension, feature):
    if block not in source:
        raise SystemExit('queue-flags patch: expected block missing')
    source = source.replace(block, '', 1)
root.write_text(source)
PY
# libunibreak's and Xpresent's host sonames are not the ones Debian 11 links
# against; the archives are in $PREFIX/lib, so drop the dev symlinks.
rm -f /usr/lib/libunibreak.so /usr/lib/x86_64-linux-gnu/libXpresent.so
mkdir -p "$WORK/pkg-config-static"
cat > "$WORK/pkg-config-static/pkg-config" <<'EOF'
#!/bin/sh
exec /usr/bin/pkg-config --static "$@"
EOF
chmod +x "$WORK/pkg-config-static/pkg-config"
# --static makes Meson collect Libs.private (glslang, ffmpeg, fontconfig...)
# when resolving our static-only installs.
PATH="$WORK/pkg-config-static:$PATH" meson setup "$WORK/mpv" "$WORK/src/mpv-$MPV_VERSION" \
    --prefix="$PREFIX" --buildtype=release \
    -Dcplayer=true -Dlibmpv=false -Dgpl=true -Dbuild-date=false \
    -Dmanpage-build=disabled -Dhtml-build=disabled -Dpdf-build=disabled \
    -Dtests=false \
    -Dlua=luajit \
    -Dsdl2-gamepad=enabled \
    -Dvulkan=enabled -Dvaapi=enabled -Dvaapi-drm=disabled -Dvaapi-x11=enabled \
    -Dvaapi-wayland=disabled \
    -Dx11=enabled -Dx11-clipboard=disabled \
    -Dwayland=disabled -Ddmabuf-wayland=disabled \
    -Dgl=disabled -Degl=disabled -Dplain-gl=disabled -Dgl-x11=disabled \
    -Ddrm=disabled -Dgbm=disabled -Dxv=disabled -Dsdl2-video=disabled \
    -Dcaca=disabled -Dsixel=disabled \
    -Dalsa=enabled -Dpulse=enabled \
    -Djack=disabled -Dopenal=disabled -Doss-audio=disabled -Dpipewire=disabled \
    -Dsndio=disabled -Dsdl2-audio=disabled \
    -Dcdda=disabled -Ddvbin=disabled -Ddvda=disabled -Ddvdnav=disabled \
    -Djavascript=disabled -Djpeg=disabled -Dlcms2=disabled \
    -Dlibarchive=disabled -Dlibavdevice=disabled -Dlibbluray=disabled \
    -Dlibcurl=disabled -Drubberband=disabled -Dsubrandr=disabled \
    -Duchardet=disabled -Dvapoursynth=disabled -Dzimg=disabled \
    -Dcplugins=disabled \
    -Dc_args="-ffile-prefix-map=$WORK=/usr/src" \
    -Dc_link_args="-L$PREFIX/lib -Wl,-Bstatic -lstdc++ -Wl,-Bdynamic -no-pie" \
    > "$LOGS/mpv-setup.log" 2>&1
PATH="$WORK/pkg-config-static:$PATH" ninja -C "$WORK/mpv" > "$LOGS/mpv-build.log" 2>&1

log "install"
STEP=install
install -Dm755 "$WORK/mpv/mpv" "$OUT/mpv"
strip --strip-unneeded "$OUT/mpv"
patchelf --remove-rpath "$OUT/mpv"

log "verify"
set -x
"$OUT/mpv" --version
"$OUT/mpv" --list-options > "$WORK/options.txt"
grep -qx -- ' *--input-gamepad.*' "$WORK/options.txt"
grep -qx -- ' *--input-ipc-server.*' "$WORK/options.txt"
if ldd "$OUT/mpv" | grep -q "$WORK"; then
    echo "ERROR: binary references the build tree" >&2
    exit 1
fi
