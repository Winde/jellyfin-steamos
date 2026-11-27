import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ProgressReport, StopReport } from '@shared/types'

export type ProgressEvent =
  | { kind: 'start'; report: ProgressReport; tries: number }
  | { kind: 'progress'; report: ProgressReport; tries: number }
  | { kind: 'stop'; report: StopReport; tries: number }

type NewProgressEvent =
  | { kind: 'start'; report: ProgressReport }
  | { kind: 'progress'; report: ProgressReport }
  | { kind: 'stop'; report: StopReport }

interface StoredQueue {
  version: number
  scope: string
  events: ProgressEvent[]
}

const VERSION = 1
const MAX_EVENTS = 500
const BUCKET_MS = 10_000
const RETRY_MS = 20_000

/**
 * Batches playback reports on disk. A failed send stays queued and is retried
 * while the app is running; the next launch sends it before Home reads.
 */
export class ProgressQueue {
  private events: ProgressEvent[] = []
  private scope = ''
  private flushing: Promise<void> | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly path: string,
    private readonly send: (event: ProgressEvent) => Promise<void>,
    private readonly onError: (error: unknown) => void = () => {}
  ) {}

  load(scope: string): void {
    if (this.scope === scope) return
    this.scope = scope
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as StoredQueue
      this.events =
        parsed.version === VERSION && parsed.scope === scope && Array.isArray(parsed.events)
          ? parsed.events
          : []
    } catch {
      this.events = []
    }
  }

  add(event: NewProgressEvent): void {
    if (!this.scope) return
    if (event.kind === 'progress') {
      const bucket = Math.floor(event.report.positionMs / BUCKET_MS)
      const existing = this.events.findIndex(
        (queued) =>
          queued.kind === 'progress' &&
          queued.report.itemId === event.report.itemId &&
          queued.report.playSessionId === event.report.playSessionId &&
          Math.floor(queued.report.positionMs / BUCKET_MS) === bucket
      )
      if (existing >= 0) {
        this.events[existing] = { ...event, tries: 0 }
        this.persist()
        void this.flush()
        return
      }
    }
    if (event.kind === 'stop') {
      this.events.push({ kind: 'stop', report: event.report, tries: 0 })
    } else {
      this.events.push({ kind: event.kind, report: event.report, tries: 0 })
    }
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS)
    this.persist()
    void this.flush()
  }

  async flush(): Promise<void> {
    if (this.flushing) return this.flushing
    if (!this.events.length) return
    this.flushing = this.run().finally(() => {
      this.flushing = null
    })
    return this.flushing
  }

  private async run(): Promise<void> {
    while (this.events.length) {
      const event = this.events[0]
      try {
        await this.send(event)
        this.events.shift()
        this.persist()
      } catch (error) {
        this.onError(error)
        event.tries += 1
        this.persist()
        this.scheduleRetry()
        return
      }
    }
  }

  clear(): void {
    this.events = []
    this.scope = ''
    this.persist()
  }

  private scheduleRetry(): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush()
    }, RETRY_MS)
    this.timer.unref?.()
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const data: StoredQueue = { version: VERSION, scope: this.scope, events: this.events }
      const temporary = `${this.path}.tmp`
      writeFileSync(temporary, JSON.stringify(data), { mode: 0o600 })
      renameSync(temporary, this.path)
    } catch {
      // The queue is best effort; a failed write only loses the safety net.
    }
  }
}
