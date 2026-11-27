export function RefreshNote({
  refreshing,
  error,
  hasData
}: {
  refreshing: boolean
  error: string | null
  hasData: boolean
}): React.JSX.Element | null {
  if (!hasData) return null
  if (error) return <p className="refresh-note is-error">Reconnecting…</p>
  if (!refreshing) return null
  return <p className="refresh-note">Updating…</p>
}
