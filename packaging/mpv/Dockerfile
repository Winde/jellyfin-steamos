# Build environment for the bundled mpv. The image only carries the toolchain;
# packaging/mpv/build.sh mounts the verified tarballs and runs
# packaging/mpv/container-build.sh inside it.
#
# Debian 11 is pinned deliberately: its glibc 2.31 is the floor the shipped
# binary requires. Debian 11 is EOL, so apt is pointed at archive.debian.org
# (the frozen 11.11 snapshot), not at the moving mirrors.
FROM debian:11

ARG DEBIAN_FRONTEND=noninteractive

RUN set -eux; \
    printf 'deb http://archive.debian.org/debian bullseye main\n' > /etc/apt/sources.list; \
    printf 'deb http://archive.debian.org/debian-security bullseye-security main\n' >> /etc/apt/sources.list; \
    printf 'Acquire::Check-Valid-Until "false";\nAcquire::Retries "3";\n' > /etc/apt/apt.conf.d/99archive; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        build-essential pkg-config nasm yasm \
        autoconf automake libtool make cmake patchelf \
        python3 python3-pip python3-jinja2 ninja-build \
        libvulkan-dev \
        libva-dev libdrm-dev libgbm-dev \
        libx11-dev libxext-dev libxss-dev libxrandr-dev libxpresent-dev \
        libfontconfig1-dev libfreetype-dev libharfbuzz-dev libfribidi-dev \
        libunibreak-dev libexpat1-dev \
        libgnutls28-dev zlib1g-dev \
        libpulse-dev libasound2-dev \
        libluajit-5.1-dev libsdl2-dev \
        glslang-dev; \
    apt-get clean; \
    rm -rf /var/lib/apt/lists/*

# mpv 0.42 and libplacebo 7 need meson >= 1.3; Debian 11 ships 0.56.
RUN python3 -m pip install --no-cache-dir 'meson==1.7.2'

ENV PKG_CONFIG_PATH=/opt/mpv/lib/pkgconfig
ENV PATH=/usr/local/bin:$PATH

WORKDIR /work
