import { readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * The notices and licence texts are `extraFiles` in electron-builder, so a
 * packaged Linux build has them beside the resources directory (next to the
 * executable, inside the AppImage); in development they sit at the repo root.
 */
export function licencesRoot(
  isPackaged: boolean,
  resourcesPath: string,
  appPath: string
): string {
  return isPackaged ? dirname(resourcesPath) : appPath
}

/**
 * One scrollable document for the in-app viewer: the notices first, then every
 * licence text, because GPLv2 asks that recipients be shown the terms.
 * Missing files are a build problem, not a reason to hide the dialog.
 */
export async function readLicences(root: string): Promise<string> {
  const parts: string[] = []
  try {
    parts.push(await readFile(join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8'))
  } catch {
    parts.push('THIRD-PARTY-NOTICES.md is missing from this build.')
  }

  const directory = join(root, 'licenses')
  let names: string[] = []
  try {
    names = (await readdir(directory)).filter((name) => name.endsWith('.txt')).sort()
  } catch {
    names = []
  }
  for (const name of names) {
    const text = await readFile(join(directory, name), 'utf8').catch(() => null)
    if (text) parts.push(`===== licenses/${name} =====\n\n${text.trim()}`)
  }
  return parts.join('\n\n\n')
}
