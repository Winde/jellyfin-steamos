import { useState } from 'react'

export function ScopeChip({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <span className="settings-scope">{children}</span>
}

export function SettingGroup({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="settings-group">
      <h3 className="settings-group__title">{title}</h3>
      {children}
    </section>
  )
}

export interface ChoiceOption<T extends string | number> {
  value: T
  label: string
  disabled?: boolean
}

export function ChoiceRow<T extends string | number>({
  label,
  value,
  options,
  onChange,
  hint,
  disabled
}: {
  label: string
  value: T
  options: ChoiceOption<T>[]
  onChange: (value: T) => void
  hint?: string
  disabled?: boolean
}): React.JSX.Element {
  return (
    <div className="settings-field">
      <p className="settings__label">{label}</p>
      <div className="tabs" data-focus-row>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className="tab"
            data-focus
            data-active={option.value === value ? 'true' : undefined}
            tabIndex={-1}
            aria-pressed={option.value === value}
            disabled={disabled || option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint ? <p className="settings__hint">{hint}</p> : null}
    </div>
  )
}

export function SettingRow({
  label,
  state,
  stateOn = false,
  className,
  children
}: {
  label: React.ReactNode
  state?: string
  stateOn?: boolean
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={`settings-row${className ? ` ${className}` : ''}`}>
      <span className="settings-row__label">
        {label}
        {state ? (
          <span className={`settings-row__state${stateOn ? ' is-on' : ''}`}>{state}</span>
        ) : null}
      </span>
      <div className="settings-row__actions" data-focus-row>
        {children}
      </div>
    </div>
  )
}

export function Disclosure({
  label = 'Details',
  children
}: {
  label?: string
  children: React.ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className="settings-disclosure">
      <button
        type="button"
        className="settings-disclosure__toggle"
        data-focus
        tabIndex={-1}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {label}
        <span className="settings-disclosure__mark" aria-hidden>
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open ? <div className="settings-disclosure__body">{children}</div> : null}
    </div>
  )
}
