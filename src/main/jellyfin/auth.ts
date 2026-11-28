export const CLIENT_VERSION = '0.4.0'

export function authHeader(deviceId: string, token?: string | null): string {
  const parts = [
    'Client="Jellyfin TV"',
    'Device="Living Room"',
    `DeviceId="${deviceId}"`,
    `Version="${CLIENT_VERSION}"`
  ]
  if (token) parts.push(`Token="${token}"`)
  return `MediaBrowser ${parts.join(', ')}`
}
