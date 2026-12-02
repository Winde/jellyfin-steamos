/** Profile pictures live on the Jellyfin server and are readable without a token. */
export function userImageUrl(
  serverUrl: string,
  userId: string,
  tag: string | null | undefined,
  size = 256
): string | null {
  if (!tag) return null
  const base = serverUrl.replace(/\/+$/, '')
  const params = new URLSearchParams({
    userId,
    tag,
    maxWidth: String(size),
    maxHeight: String(size),
    quality: '90'
  })
  return `${base}/UserImage?${params.toString()}`
}

export function userInitial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?'
}
