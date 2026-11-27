import { useEffect, useLayoutEffect, useRef } from 'react'

export function ScreenScroll({
  children,
  resetKey
}: {
  children: React.ReactNode
  resetKey?: unknown
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    element.scrollTop = 0
    element.classList.remove('is-scrolled')
  }, [resetKey])

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const sync = (): void => {
      element.classList.toggle('is-scrolled', element.scrollTop > 2)
    }
    element.addEventListener('scroll', sync, { passive: true })
    sync()
    return () => element.removeEventListener('scroll', sync)
  }, [])

  return (
    <div className="screen__scroll" ref={ref}>
      {children}
    </div>
  )
}
