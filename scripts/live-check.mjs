// Read-only smoke check against a real Jellyfin server.
// Credentials come from the environment; this script prints no token.
//
//   JELLYFIN_URL=... JELLYFIN_USERNAME=... JELLYFIN_PASSWORD=... npm run test:live
// or
//   JELLYFIN_URL=... JELLYFIN_TOKEN=... npm run test:live

import { readFileSync } from 'node:fs'

const base = (process.env.JELLYFIN_URL ?? '').replace(/\/+$/, '')
const username = process.env.JELLYFIN_USERNAME
const password = process.env.JELLYFIN_PASSWORD
let token = process.env.JELLYFIN_TOKEN ?? ''
const version = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
).version

if (!base) {
  console.error('Set JELLYFIN_URL to the server address.')
  process.exit(2)
}

const client = {
  Client: 'Jellyfin TV live check',
  Device: 'Planner',
  DeviceId: 'jellyfin-tv-live-check',
  Version: version
}

function authHeader(withToken = Boolean(token)) {
  const parts = Object.entries(client).map(([key, value]) => `${key}="${value}"`)
  if (withToken) parts.push(`Token="${token}"`)
  return `MediaBrowser ${parts.join(', ')}`
}

async function call(path, init = {}) {
  const response = await fetch(base + path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: authHeader(),
      ...(init.headers ?? {})
    }
  })
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}`)
  if (response.status === 204) return null
  return response.json()
}

function fail(message) {
  console.error(`FAIL ${message}`)
  process.exitCode = 1
}

console.log(`server ${base}`)
const publicInfo = await (await fetch(`${base}/System/Info/Public`)).json()
console.log(`public ${publicInfo.ServerName ?? '?'} ${publicInfo.Version ?? ''}`)

if (!token) {
  if (!username || !password) {
    console.error('Set JELLYFIN_TOKEN, or JELLYFIN_USERNAME and JELLYFIN_PASSWORD.')
    process.exit(2)
  }
  const result = await call('/Users/AuthenticateByName', {
    method: 'POST',
    body: JSON.stringify({ Username: username, Pw: password })
  })
  token = result.AccessToken
  if (!token) {
    console.error('Authentication returned no token.')
    process.exit(1)
  }
}

const me = await call('/Users/Me')
console.log(`user ${me.Name ?? '?'} (${me.Id ?? '?'})`)

const views = await call('/UserViews?includeHidden=false')
const libraries = (views.Items ?? []).filter((item) => item.CollectionType === 'movies' || item.CollectionType === 'tvshows')
if (!libraries.length) fail('no movie or TV library')
for (const library of libraries) console.log(`library ${library.Name} ${library.CollectionType}`)

const resume = await call('/UserItems/Resume?limit=3&mediaTypes=Video')
console.log(`resume ${resume.Items?.length ?? 0}`)
const nextUp = await call('/Shows/NextUp?limit=3')
console.log(`nextup ${nextUp.Items?.length ?? 0}`)

const movies = libraries.find((item) => item.CollectionType === 'movies')
if (movies) {
  const latest = await call(
    `/Items/Latest?parentId=${movies.Id}&limit=3&includeItemTypes=Movie&enableUserData=true`
  )
  console.log(`latest-movies ${Array.isArray(latest) ? latest.length : 0}`)
  const first = Array.isArray(latest) ? latest[0] : null
  if (first) {
    const info = await call(`/Items/${first.Id}/PlaybackInfo`, {
      method: 'POST',
      body: JSON.stringify({
        EnableDirectPlay: true,
        EnableDirectStream: true,
        EnableTranscoding: true
      })
    })
    const source = info.MediaSources?.[0]
    console.log(
      `playback ${source?.Container ?? '?'} directPlay=${Boolean(source?.SupportsDirectPlay)} transcode=${Boolean(source?.TranscodingUrl)}`
    )
  }
}

const series = libraries.find((item) => item.CollectionType === 'tvshows')
if (series) {
  const shows = await call(
    `/Items?parentId=${series.Id}&recursive=true&includeItemTypes=Series&limit=1&enableUserData=true`
  )
  const show = shows.Items?.[0]
  if (show) {
    const seasons = await call(`/Shows/${show.Id}/Seasons`)
    console.log(`series ${show.Name} seasons=${seasons.Items?.length ?? 0}`)
  }
}

if (!process.exitCode) console.log('OK read-only smoke check complete')
