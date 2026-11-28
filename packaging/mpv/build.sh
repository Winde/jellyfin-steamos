#!/usr/bin/env bash
# Host entry point for the bundled mpv. Builds in a Debian 11 container and
# installs the result to resources/mpv/.
#
#   packaging/mpv/build.sh                 # build unless already up to date
#   packaging/mpv/build.sh --force         # rebuild
#   packaging/mpv/build.sh --output DIR    # install elsewhere
#
# podman is preferred, docker is the fallback (MPV_CONTAINER_ENGINE overrides).
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
cd "$REPO_ROOT"

set -a
# shellcheck disable=SC1091
. "$SCRIPT_DIR/versions.env"
set +a

OUT_DIR="$REPO_ROOT/resources/mpv"
FORCE=0
while [ $# -gt 0 ]; do
    case "$1" in
        --force) FORCE=1 ;;
        --output) OUT_DIR=${2:?--output needs a directory}; shift ;;
        -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "unknown argument: $1" >&2; exit 2 ;;
    esac
    shift
done

CONFIG_SUMMARY="static ffmpeg/libass/libplacebo/luajit/sdl2; vo=gpu-next vulkan; vaapi; x11; lua; gnutls; pulse+alsa; lgpl ffmpeg; no internally-synchronized queues"

version_txt() { # $1 = build date
    cat <<EOF
mpv=$MPV_VERSION
ffmpeg=$FFMPEG_VERSION
libplacebo=$LIBPLACEBO_VERSION
libass=$LIBASS_VERSION
image=$BUILD_IMAGE
built=$1
config=$CONFIG_SUMMARY
EOF
}

same_pins() {
    [ -f "$OUT_DIR/version.txt" ] || return 1
    local expected
    expected=$(version_txt BUILT | sed '/^built=/d')
    [ "$(sed '/^built=/d' "$OUT_DIR/version.txt")" = "$expected" ]
}

if [ "$FORCE" -eq 0 ] && same_pins && [ -x "$OUT_DIR/mpv" ] \
        && env -u LD_LIBRARY_PATH "$OUT_DIR/mpv" --version >/dev/null 2>&1; then
    echo "mpv $MPV_VERSION already built in $OUT_DIR (use --force to rebuild)"
    exit 0
fi

LOG_DIR=${MPV_BUILD_LOG_DIR:-/tmp/opencode/mpv-build}
CACHE_DIR=${MPV_BUILD_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/jellyfin-tv-mpv}
mkdir -p "$LOG_DIR" "$CACHE_DIR/src"

if [ -n "${MPV_CONTAINER_ENGINE:-}" ]; then
    ENGINE=$MPV_CONTAINER_ENGINE
elif command -v podman >/dev/null 2>&1; then
    ENGINE=podman
elif command -v docker >/dev/null 2>&1; then
    ENGINE=docker
else
    echo "podman or docker is required" >&2
    exit 1
fi

fetch() { # url sha256
    local url=$1 sha=$2 file=${1##*/} dest="$CACHE_DIR/src/${1##*/}"
    if [ -f "$dest" ]; then
        if printf '%s  %s\n' "$sha" "$dest" | sha256sum -c --status; then
            return 0
        fi
        echo "hash mismatch for cached $file, downloading again" >&2
        rm -f "$dest"
    fi
    echo "downloading $url"
    curl -fsSL --retry 3 --retry-delay 2 -o "$dest.part" "$url"
    if ! printf '%s  %s\n' "$sha" "$dest.part" | sha256sum -c --status; then
        rm -f "$dest.part"
        echo "SHA256 mismatch for $file" >&2
        exit 1
    fi
    mv "$dest.part" "$dest"
}

fetch "$MPV_URL" "$MPV_SHA256"
fetch "$LIBPLACEBO_URL" "$LIBPLACEBO_SHA256"
fetch "$LIBASS_URL" "$LIBASS_SHA256"
fetch "$FFMPEG_URL" "$FFMPEG_SHA256"
fetch "$VULKAN_HEADERS_URL" "$VULKAN_HEADERS_SHA256"
fetch "$FAST_FLOAT_URL" "$FAST_FLOAT_SHA256"
fetch "$LIBUNIBREAK_URL" "$LIBUNIBREAK_SHA256"

TAG="jellyfin-tv-mpv-builder:$(cat "$SCRIPT_DIR/Dockerfile" "$SCRIPT_DIR/versions.env" | sha256sum | cut -c1-12)"
echo "building $TAG with $ENGINE"
"$ENGINE" build -f "$SCRIPT_DIR/Dockerfile" -t "$TAG" "$SCRIPT_DIR" \
    > "$LOG_DIR/image-build.log" 2>&1

STAGING=$(mktemp -d "$REPO_ROOT/.mpv-staging.XXXXXX")
trap 'rm -rf "$STAGING"' EXIT

LOG="$LOG_DIR/build-$(date +%Y%m%d-%H%M%S).log"
echo "build log: $LOG"
set +e
"$ENGINE" run --rm \
    -v "$CACHE_DIR/src:/sources:ro,z" \
    -v "$STAGING:/out:Z" \
    -v "$LOG_DIR:/logs:z" \
    -v "$SCRIPT_DIR/container-build.sh:/build.sh:ro,z" \
    -e JOBS="$(nproc)" \
    -e MPV_VERSION -e LIBPLACEBO_VERSION -e LIBASS_VERSION -e FFMPEG_VERSION \
    -e VULKAN_HEADERS_VERSION -e FAST_FLOAT_VERSION -e LIBUNIBREAK_VERSION \
    -e MPV_URL -e LIBPLACEBO_URL -e LIBASS_URL -e FFMPEG_URL \
    -e VULKAN_HEADERS_URL -e FAST_FLOAT_URL -e LIBUNIBREAK_URL \
    "$TAG" bash /build.sh 2>&1 | tee "$LOG"
status=${PIPESTATUS[0]}
set -e
if [ "$status" -ne 0 ]; then
    echo "build failed; see $LOG and $LOG_DIR/image-build.log" >&2
    exit "$status"
fi

test -x "$STAGING/mpv"
if ! env -u LD_LIBRARY_PATH "$STAGING/mpv" --version >/dev/null 2>&1; then
    echo "warning: built mpv does not run on this host (missing runtime libs?)" >&2
fi

mkdir -p "$OUT_DIR"
mv -f "$STAGING/mpv" "$OUT_DIR/mpv"
version_txt "$(date +%F)" > "$STAGING/version.txt"
mv -f "$STAGING/version.txt" "$OUT_DIR/version.txt"

echo "installed:"
env -u LD_LIBRARY_PATH "$OUT_DIR/mpv" --version | head -n 2 || true
du -sh "$OUT_DIR"
