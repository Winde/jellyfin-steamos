import { useLayoutEffect, useRef } from 'react'
import { focusWithin } from '../nav/focus'

export interface DialogAction {
  label: string
  onSelect: () => void
  variant?: 'primary' | 'danger' | 'ghost'
}

export function ConfirmDialog({
  title,
  message,
  actions,
  onCancel
}: {
  title: string
  message: string
  actions: DialogAction[]
  onCancel: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (ref.current) focusWithin(ref.current)
  }, [])

  return (
    <div className="dialog-backdrop" onClick={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="dialog__title">{title}</h2>
        <p className="dialog__message">{message}</p>
        <div className="dialog__actions" data-focus-row>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={`button button--${action.variant ?? 'ghost'}`}
              data-focus
              tabIndex={-1}
              onClick={action.onSelect}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
