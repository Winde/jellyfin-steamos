import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { licencesRoot, readLicences } from './licenses'

let root: string | null = null

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = null
})

function fixture(): string {
  root = mkdtempSync(join(tmpdir(), 'jellyfin-licences-'))
  writeFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), '# Notices\nmpv is GPLv2+.\n')
  mkdirSync(join(root, 'licenses'))
  writeFileSync(join(root, 'licenses', 'b.txt'), 'BSD text\n')
  writeFileSync(join(root, 'licenses', 'a.txt'), 'GPL text\n')
  writeFileSync(join(root, 'licenses', 'notes.md'), 'not a licence text\n')
  return root
}

describe('readLicences', () => {
  it('puts the notices first and appends every text file in order', async () => {
    const text = await readLicences(fixture())
    expect(text.indexOf('# Notices')).toBe(0)
    expect(text.indexOf('a.txt')).toBeLessThan(text.indexOf('b.txt'))
    expect(text).toContain('GPL text')
    expect(text).toContain('BSD text')
    expect(text).not.toContain('not a licence text')
  })

  it('still returns the notices when the licence directory is absent', async () => {
    root = mkdtempSync(join(tmpdir(), 'jellyfin-licences-'))
    writeFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), 'notices\n')
    await expect(readLicences(root)).resolves.toBe('notices\n')
  })
})

describe('licencesRoot', () => {
  it('reads beside resources when packaged and from the repo otherwise', () => {
    expect(licencesRoot(true, '/tmp/.mount/resources', '/tmp/.mount/resources/app.asar')).toBe(
      '/tmp/.mount'
    )
    expect(licencesRoot(false, '/repo/node_modules/electron/dist/resources', '/repo')).toBe('/repo')
  })
})
