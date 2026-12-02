import { useEffect, useRef, useState } from 'react'
import type { Settings } from '@shared/types'
import { errorMessage } from '../../lib/errors'
import { useAsync } from '../../lib/useAsync'

export type SettingsSaveStatus = 'idle' | 'saving' | 'saved' | 'error'

export interface SettingsEditor {
  settings: Settings | null
  loading: boolean
  loadError: string | null
  saveError: string | null
  status: SettingsSaveStatus
  update: (next: Partial<Settings>) => Promise<boolean>
  /** Re-read settings after an external change, such as a backup import. */
  reload: () => Promise<void>
}

/**
 * One settings read, optimistic writes, and a serialized save queue. Writing in
 * order matters: a slow earlier response must not overwrite a later change.
 */
export function useSettingsEditor(onSaved?: (settings: Settings) => void): SettingsEditor {
  const async = useAsync(() => window.jellyfin.settings.get(), [])
  const [local, setLocal] = useState<Settings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [status, setStatus] = useState<SettingsSaveStatus>('idle')
  const confirmed = useRef<Settings | null>(null)
  const latest = useRef<Settings | null>(null)
  const sequence = useRef(0)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const savedTimer = useRef<number | undefined>(undefined)
  const mounted = useRef(true)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  useEffect(() => {
    if (!async.data || confirmed.current) return
    confirmed.current = async.data
    latest.current = async.data
    setLocal(async.data)
  }, [async.data])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (savedTimer.current) window.clearTimeout(savedTimer.current)
    }
  }, [])

  const update = (next: Partial<Settings>): Promise<boolean> => {
    const current = latest.current ?? confirmed.current ?? async.data
    if (!current) return Promise.resolve(false)
    if (!confirmed.current) confirmed.current = current

    const id = ++sequence.current
    const optimistic = { ...current, ...next }
    latest.current = optimistic
    setLocal(optimistic)
    setSaveError(null)
    setStatus('saving')
    if (savedTimer.current) {
      window.clearTimeout(savedTimer.current)
      savedTimer.current = undefined
    }

    let succeeded = true
    queue.current = queue.current.then(async () => {
      try {
        const saved = await window.jellyfin.settings.set(next)
        confirmed.current = saved
        onSavedRef.current?.(saved)
        if (id !== sequence.current) return
        latest.current = saved
        if (!mounted.current) return
        setLocal(saved)
        setSaveError(null)
        setStatus('saved')
        savedTimer.current = window.setTimeout(() => {
          if (mounted.current) setStatus('idle')
        }, 2000)
      } catch (reason) {
        succeeded = false
        if (id !== sequence.current) return
        const fallback = confirmed.current
        latest.current = fallback
        if (!mounted.current) return
        setLocal(fallback)
        setStatus('error')
        setSaveError(errorMessage(reason, 'Could not save settings.'))
      }
    })

    return queue.current.then(() => succeeded)
  }

  const reload = async (): Promise<void> => {
    await queue.current
    try {
      const next = await window.jellyfin.settings.get()
      confirmed.current = next
      latest.current = next
      if (!mounted.current) return
      setLocal(next)
      setSaveError(null)
      setStatus('idle')
      onSavedRef.current?.(next)
    } catch (reason) {
      if (!mounted.current) return
      setStatus('error')
      setSaveError(errorMessage(reason, 'Could not reload settings.'))
    }
  }

  return {
    settings: local ?? async.data,
    loading: async.loading,
    loadError: async.error,
    saveError,
    status,
    update,
    reload
  }
}
