export function cleanError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .replace(/^\s*HttpError:\s*/i, '')
    .trim()
}

export function errorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  const cleaned = cleanError(error)
  if (!cleaned) return fallback
  if (/failed to fetch|network|ENOTFOUND|ECONNREFUSED|socket hang up/i.test(cleaned)) {
    return "Can't reach the server."
  }
  if (/401|unauthori[sz]ed/i.test(cleaned)) {
    return 'The server rejected the sign-in. Check the password or Quick Connect.'
  }
  if (/404|not found/i.test(cleaned)) return 'That item is no longer in the library.'
  return cleaned
}
