// Downloads the pinned LGPL FFmpeg build the audio sidecar runs beside the app.
//
// The binary is not committed: it is ~100 MB per platform. `npm run
// fetch:ffmpeg` places it in build/ffmpeg/<platform>/, which is what the dev
// sidecar resolves and what electron-builder copies into resources/ffmpeg/.
//
// The URL, version and SHA-256 are deliberately pinned. A new FFmpeg means a
// review of the licence, the build configuration and the pinned digest.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync
} from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

const PIN = 'autobuild-2026-11-27-12-42'
const FFMPEG_VERSION = 'N-129333-g7fdb4c2341'
const BASE = `https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/${PIN}`

const BUILDS = {
  win32: {
    url: `${BASE}/ffmpeg-${FFMPEG_VERSION}-win64-lgpl.zip`,
    sha256: '7e877174f747a217d005f47cfad0295bc082c220af401a8e98edadc8d1f2e705',
    archive: 'zip',
    directory: 'win',
    binary: 'ffmpeg.exe'
  },
  linux: {
    url: `${BASE}/ffmpeg-${FFMPEG_VERSION}-linux64-lgpl.tar.xz`,
    sha256: 'b4e89471fe749b19164203c98a4f4481a5cc809abe1a4c714aab38ceebba451d',
    archive: 'tar.xz',
    directory: 'linux',
    binary: 'ffmpeg'
  }
}

function requestedPlatform() {
  const flag = process.argv.find((argument) => argument.startsWith('--platform='))
  const value = flag ? flag.slice('--platform='.length) : process.platform
  if (value === 'win32' || value === 'win') return 'win32'
  if (value === 'linux') return 'linux'
  throw new Error(`Unsupported FFmpeg platform: ${value}`)
}

async function download(url, target, expectedSha) {
  const response = await fetch(url, { redirect: 'follow' })
  if (!response.ok || !response.body) {
    throw new Error(`FFmpeg download failed: ${response.status} ${response.statusText}`)
  }
  const hash = createHash('sha256')
  const output = createWriteStream(target)
  for await (const chunk of response.body) {
    hash.update(chunk)
    if (!output.write(chunk)) await once(output, 'drain')
  }
  output.end()
  await once(output, 'finish')
  const actual = hash.digest('hex')
  if (actual !== expectedSha) {
    throw new Error(`FFmpeg SHA-256 mismatch.\n  expected ${expectedSha}\n  actual   ${actual}`)
  }
}

function extract(archive, kind, destination) {
  mkdirSync(destination, { recursive: true })
  if (kind === 'zip') {
    const quote = (value) => `'${value.replace(/'/g, "''")}'`
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath ${quote(archive)} -DestinationPath ${quote(destination)} -Force`
      ],
      { stdio: 'inherit' }
    )
    return
  }
  execFileSync('tar', ['-xJf', archive, '-C', destination], { stdio: 'inherit' })
}

function findBinary(directory, name) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      const nested = findBinary(path, name)
      if (nested) return nested
    } else if (entry.name === name) {
      return path
    }
  }
  return null
}

function verifyLicense(binary, canRun) {
  if (!canRun) {
    console.log('Skipping the build-configuration check: this platform cannot run the target binary.')
    return
  }
  const result = execFileSync(binary, ['-hide_banner', '-buildconf'], {
    encoding: 'utf8',
    windowsHide: true
  })
  const configuration = result.toLowerCase()
  for (const forbidden of ['--enable-gpl', '--enable-nonfree']) {
    if (configuration.includes(forbidden)) {
      throw new Error(`The FFmpeg build is not LGPL-clean: it contains ${forbidden}.`)
    }
  }
}

async function main() {
  const platform = requestedPlatform()
  const build = BUILDS[platform]
  if (!build) throw new Error(`No pinned FFmpeg build for ${platform}.`)

  const root = resolve('build', 'ffmpeg')
  const targetDir = join(root, build.directory)
  const target = join(targetDir, build.binary)
  const force = process.argv.includes('--force')
  if (!force && existsSync(target)) {
    console.log(`FFmpeg is already at ${target} (use --force to replace it).`)
    return
  }

  console.log(`Fetching FFmpeg ${FFMPEG_VERSION} for ${platform}…`)
  console.log(`  ${build.url}`)
  const temporary = mkdtempSync(join(tmpdir(), 'jellyfin-ffmpeg-'))
  try {
    const archive = join(temporary, basename(new URL(build.url).pathname))
    await download(build.url, archive, build.sha256)
    const unpacked = join(temporary, 'unpacked')
    extract(archive, build.archive, unpacked)
    const binary = findBinary(unpacked, build.binary)
    if (!binary) throw new Error(`The archive did not contain ${build.binary}.`)
    verifyLicense(binary, platform === process.platform)
    mkdirSync(targetDir, { recursive: true })
    copyFileSync(binary, target)
    if (platform === 'linux') chmodSync(target, 0o755)
    const size = (statSync(target).size / 1_000_000).toFixed(1)
    console.log(`FFmpeg ready: ${target} (${size} MB, SHA-256 verified).`)
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
