import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProgressReport, StopReport } from '@shared/types'
import { ProgressQueue, type ProgressEvent } from './progress-queue'

const dirs: string[] = []

function tempPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'jellyfin-queue-'))
  dirs.push(dir)
  return join(dir, 'queue.json')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const progress = (positionMs: number): ProgressReport => ({
  itemId: 'item',
  mediaSourceId: 'source',
  playSessionId: 'session',
  positionMs,
  paused: false,
  playMethod: 'DirectPlay'
})

const stop = (): StopReport => ({
  itemId: 'item',
  mediaSourceId: 'source',
  playSessionId: 'session',
  positionMs: 2000
})

describe('progress queue', () => {
  it('deduplicates positions in the same ten-second bucket', async () => {
    const path = tempPath()
    const sent: ProgressEvent[] = []
    const queue = new ProgressQueue(path, async (event) => {
      sent.push(event)
    })
    queue.load('scope')
    queue.add({ kind: 'progress', report: progress(1000) })
    queue.add({ kind: 'progress', report: progress(1500) })
    await queue.flush()
    expect(sent).toHaveLength(1)
    expect(sent[0].kind).toBe('progress')
  })

  it('sends start, progress and stop in order', async () => {
    const path = tempPath()
    const sent: ProgressEvent[] = []
    const queue = new ProgressQueue(path, async (event) => {
      sent.push(event)
    })
    queue.load('scope')
    queue.add({ kind: 'start', report: progress(0) })
    queue.add({ kind: 'progress', report: progress(11_000) })
    queue.add({ kind: 'stop', report: stop() })
    await queue.flush()
    expect(sent.map((event) => event.kind)).toEqual(['start', 'progress', 'stop'])
  })

  it('keeps the event on disk when a send fails', async () => {
    const path = tempPath()
    let attempts = 0
    const queue = new ProgressQueue(path, async () => {
      attempts += 1
      throw new Error('offline')
    })
    queue.load('scope')
    queue.add({ kind: 'progress', report: progress(1000) })
    await queue.flush()
    expect(attempts).toBe(1)
    const stored = JSON.parse(readFileSync(path, 'utf8')) as { events: ProgressEvent[] }
    expect(stored.events).toHaveLength(1)
    queue.clear()
  })

  it('does not load events for another account scope', async () => {
    const path = tempPath()
    const first = new ProgressQueue(path, async () => {})
    first.load('account-a')
    first.add({ kind: 'progress', report: progress(1000) })
    await first.flush()

    const second = new ProgressQueue(path, async () => {})
    second.load('account-b')
    const sent: ProgressEvent[] = []
    const secondWithCapture = new ProgressQueue(path, async (event) => {
      sent.push(event)
    })
    secondWithCapture.load('account-b')
    await secondWithCapture.flush()
    expect(sent).toHaveLength(0)
  })
})
