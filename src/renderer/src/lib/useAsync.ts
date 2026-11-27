import { useEffect, useRef, useState } from 'react'

export interface AsyncState<T> {
  data: T | null
  error: string | null
  loading: boolean
  refreshing: boolean
}

interface Options<T> {
  initial?: T
  keepData?: boolean
  dropDataOnError?: (error: unknown) => boolean
}

/**
 * Load data and keep the previous value on screen while revalidating. This is
 * the pattern behind the cached first paint: a screen passes the saved copy as
 * `initial`, then revalidates behind it.
 */
export function useAsync<T>(
  load: () => Promise<T>,
  deps: unknown[],
  options: Options<T> = {}
): AsyncState<T> {
  const [data, setData] = useState<T | null>(options.initial ?? null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(options.initial === undefined)
  const [refreshing, setRefreshing] = useState(false)
  const loadRef = useRef(load)
  loadRef.current = load
  const optionsRef = useRef(options)
  optionsRef.current = options
  const dataRef = useRef<T | null>(data)
  dataRef.current = data

  useEffect(() => {
    let cancelled = false
    if (!optionsRef.current.keepData) {
      setData(optionsRef.current.initial ?? null)
      setLoading(true)
      setRefreshing(false)
    } else if (dataRef.current === null) {
      setLoading(true)
    } else {
      setRefreshing(true)
    }
    setError(null)

    void loadRef
      .current()
      .then((next) => {
        if (cancelled) return
        setData(next)
        setError(null)
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setError(
          reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'Failed'
        )
        if (optionsRef.current.dropDataOnError?.(reason)) setData(null)
      })
      .finally(() => {
        if (cancelled) return
        setLoading(false)
        setRefreshing(false)
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return { data, error, loading, refreshing }
}
