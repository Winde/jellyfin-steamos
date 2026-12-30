/**
 * Steam sets GTK_IM_MODULE=Steam for apps it starts in Game Mode. That input
 * module lets Chromium type a keydown and then commits the same character on
 * keyup, so every character typed in a field lands twice. Drop only Steam's
 * own module before GTK reads it, leaving ibus/fcitx and other platforms alone.
 */
export function dropSteamInputModule(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (platform !== 'linux' || env.GTK_IM_MODULE?.trim().toLowerCase() !== 'steam') return false
  delete env.GTK_IM_MODULE
  return true
}
