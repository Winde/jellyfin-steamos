#!/usr/bin/env node
// Keeps the bundled mpv in step with upstream.
//
//   node packaging/mpv/versions.mjs check     report drift, exit 1 when stale
//   node packaging/mpv/versions.mjs update    bump the pins and refresh hashes
//   node packaging/mpv/versions.mjs update --build
//
// The build itself never looks at upstream: it uses packaging/mpv/versions.env
// so a release can be rebuilt from the same sources. This script is the only
// thing that moves those pins. No dependencies beyond Node 20+.

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const ENV_PATH = join(ROOT, 'packaging', 'mpv', 'versions.env')

const components = [
  {
    key: 'MPV',
    name: 'mpv',
    repo: 'mpv-player/mpv',
    prefix: 'v',
    url: (version) => `https://github.com/mpv-player/mpv/archive/refs/tags/v${version}.tar.gz`
  },
  {
    key: 'LIBPLACEBO',
    name: 'libplacebo',
    repo: 'haasn/libplacebo',
    prefix: 'v',
    url: (version) => `https://github.com/haasn/libplacebo/archive/refs/tags/v${version}.tar.gz`
  },
  {
    key: 'LIBASS',
    name: 'libass',
    repo: 'libass/libass',
    prefix: '',
    url: (version) => `https://github.com/libass/libass/archive/refs/tags/${version}.tar.gz`
  },
  {
    key: 'FFMPEG',
    name: 'ffmpeg',
    url: (version) => `https://ffmpeg.org/releases/ffmpeg-${version}.tar.xz`
  }
]

function numbers(version) {
  return version
    .replace(/^[vVnN]/, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)
}

function newer(candidate, pinned) {
  const a = numbers(candidate)
  const b = numbers(pinned)
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = a[index] ?? 0
    const right = b[index] ?? 0
    if (left !== right) return left > right
  }
  return false
}

async function text(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'jellyfin-tv-mpv-pin' },
    signal: AbortSignal.timeout(30_000)
  })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response.text()
}

/** GitHub redirects /releases/latest to the tag; no API quota involved. */
async function latestTag(repo) {
  const response = await fetch(`https://github.com/${repo}/releases/latest`, {
    redirect: 'manual',
    headers: { 'user-agent': 'jellyfin-tv-mpv-pin' },
    signal: AbortSignal.timeout(30_000)
  })
  const location = response.headers.get('location')
  const match = location?.match(/\/releases\/tag\/(.+)$/)
  if (match) return decodeURIComponent(match[1])
  // Some networks strip the redirect; the API answers the same question.
  const body = JSON.parse(await text(`https://api.github.com/repos/${repo}/releases/latest`))
  if (!body.tag_name) throw new Error(`${repo}: no release tag in ${location ?? response.status}`)
  return body.tag_name
}

/** ffmpeg.org publishes the release tarballs under the plain version number. */
async function latestFfmpeg() {
  const listing = await text('https://ffmpeg.org/releases/')
  const versions = [...listing.matchAll(/ffmpeg-(\d+\.\d+(?:\.\d+)?)\.tar\.xz/g)].map(
    (match) => match[1]
  )
  if (!versions.length) throw new Error('ffmpeg.org/releases: no release tarballs found')
  return versions.reduce((best, version) => (newer(version, best) ? version : best))
}

async function upstream() {
  const found = new Map()
  for (const component of components) {
    if (component.repo) {
      const tag = await latestTag(component.repo)
      found.set(component.key, component.prefix && tag.startsWith(component.prefix) ? tag.slice(1) : tag)
    } else {
      found.set(component.key, await latestFfmpeg())
    }
  }
  return found
}

function pins(source) {
  const values = new Map()
  for (const line of source.split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (match) values.set(match[1], match[2].trim())
  }
  return values
}

function setPin(source, key, value) {
  const pattern = new RegExp(`^${key}=.*$`, 'm')
  if (!pattern.test(source)) throw new Error(`packaging/mpv/versions.env has no ${key} line`)
  return source.replace(pattern, `${key}=${value}`)
}

function hash(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

async function download(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'jellyfin-tv-mpv-pin' },
    signal: AbortSignal.timeout(120_000)
  })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const buffer = Buffer.from(await response.arrayBuffer())
  const magic = buffer.subarray(0, 6).toString('hex')
  if (!magic.startsWith('1f8b') && !magic.startsWith('fd377a585a00')) {
    throw new Error(`${url}: not a gzip or xz tarball (${buffer.length} bytes)`)
  }
  return buffer
}

async function main() {
  const command = process.argv[2] ?? 'check'
  const wantsBuild = process.argv.includes('--build')
  const source = await readFile(ENV_PATH, 'utf8').catch(() => {
    throw new Error('packaging/mpv/versions.env is missing; restore it from git')
  })
  const pinned = pins(source)

  let current
  try {
    current = await upstream()
  } catch (error) {
    console.error(`Cannot reach upstream: ${error.message}`)
    process.exit(2)
  }

  const stale = components.filter((component) => {
    const pin = pinned.get(`${component.key}_VERSION`)
    if (!pin) throw new Error(`packaging/mpv/versions.env has no ${component.key}_VERSION`)
    return newer(current.get(component.key), pin)
  })

  console.log('component     pinned      upstream')
  for (const component of components) {
    const pin = pinned.get(`${component.key}_VERSION`)
    const mark = stale.includes(component) ? 'stale' : 'ok'
    console.log(`${component.name.padEnd(12)} ${pin.padEnd(11)} ${String(current.get(component.key)).padEnd(10)} ${mark}`)
  }

  if (command === 'check') {
    for (const component of stale) {
      console.log(
        `::warning file=packaging/mpv/versions.env::${component.name} ${pinned.get(`${component.key}_VERSION`)} is pinned but ${current.get(component.key)} is out; run npm run mpv:update.`
      )
    }
    process.exit(stale.length ? 1 : 0)
  }

  if (command !== 'update') {
    console.error(`Unknown command ${command}. Use check or update.`)
    process.exit(2)
  }

  if (!stale.length) {
    console.log('Pins already match upstream.')
    return
  }

  let next = source
  for (const component of stale) {
    const version = current.get(component.key)
    const url = component.url(version)
    console.log(`Downloading ${url} for its sha256...`)
    const archive = await download(url)
    next = setPin(next, `${component.key}_VERSION`, version)
    next = setPin(next, `${component.key}_URL`, url)
    next = setPin(next, `${component.key}_SHA256`, hash(archive))
    console.log(`  ${component.name} -> ${version} (${archive.length} bytes)`)
  }
  await writeFile(ENV_PATH, next)
  console.log(`Updated packaging/mpv/versions.env. Rebuild with npm run mpv:build -- --force.`)

  if (wantsBuild) {
    execFileSync('bash', [join(ROOT, 'packaging', 'mpv', 'build.sh'), '--force'], {
      stdio: 'inherit'
    })
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exit(2)
})
