export function Spinner({ label }: { label?: string }): React.JSX.Element {
  return (
    <span className="spinner" role="status">
      <span className="spinner__ring" aria-hidden />
      {label ? <span className="spinner__label">{label}</span> : <span className="sr-only">Loading</span>}
    </span>
  )
}

export function DelayedSpinner({ label }: { label?: string }): React.JSX.Element {
  return (
    <div className="delayed-spinner">
      <Spinner label={label} />
    </div>
  )
}

export function ErrorNote({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <p className="note note--error" role="alert">
      {children}
    </p>
  )
}

export function Empty({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="empty">{children}</p>
}
