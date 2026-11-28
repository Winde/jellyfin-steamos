export function NativeHandoff(): React.JSX.Element {
  return (
    <div className="native-handoff" role="status" aria-live="polite">
      <span className="spinner__ring native-handoff__ring" aria-hidden />
      <p className="native-handoff__title">Starting native player</p>
      <span className="native-handoff__badge">mpv</span>
    </div>
  )
}

export function NativeNotice({ message }: { message: string }): React.JSX.Element {
  return (
    <p className="native-notice" role="status" aria-live="polite">
      {message}
    </p>
  )
}
