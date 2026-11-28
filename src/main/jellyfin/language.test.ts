import { describe, expect, it } from 'vitest'
import { canonicalLanguage, languageMatches, pickAudioTrack, pickSubtitleTrack } from './language'

describe('language matching', () => {
  it('maps short, 639-2/B and English names to one code', () => {
    expect(canonicalLanguage('es')).toBe('es')
    expect(canonicalLanguage('spa')).toBe('es')
    expect(canonicalLanguage('Spanish')).toBe('es')
    expect(canonicalLanguage('en')).toBe('en')
    expect(canonicalLanguage('eng')).toBe('en')
    expect(canonicalLanguage('pt-BR')).toBe('pt')
    expect(canonicalLanguage('')).toBeNull()
  })

  it('does not confuse a two-letter prefix with a different language', () => {
    expect(languageMatches('est', 'es')).toBe(false)
    expect(languageMatches('dan', 'de')).toBe(false)
    expect(languageMatches('eng', 'en')).toBe(true)
  })
})

describe('audio preference order', () => {
  const tracks = [
    { Index: 1, Language: 'eng', IsDefault: true },
    { Index: 2, Language: 'spa' },
    { Index: 3, Language: 'fra' }
  ]

  it('picks the first preferred language that exists', () => {
    expect(pickAudioTrack(tracks, ['es', 'en'])?.Index).toBe(2)
    expect(pickAudioTrack(tracks, ['fr', 'es'])?.Index).toBe(3)
  })

  it('returns null when no preference matches, so the caller can use the default', () => {
    expect(pickAudioTrack(tracks, ['ja'])).toBeNull()
    expect(pickAudioTrack(tracks, [])).toBeNull()
  })
})

describe('subtitle preferences', () => {
  const tracks = [
    { Index: 4, Language: 'eng' },
    { Index: 5, Language: 'spa' }
  ]

  it('uses the first enabled matching language', () => {
    expect(
      pickSubtitleTrack(tracks, [
        { language: 'fr', show: true },
        { language: 'es', show: true },
        { language: 'en', show: true }
      ])?.Index
    ).toBe(5)
  })

  it('skips disabled languages', () => {
    expect(
      pickSubtitleTrack(tracks, [
        { language: 'es', show: false },
        { language: 'en', show: true }
      ])?.Index
    ).toBe(4)
  })

  it('turns subtitles off when preferences exist but none is enabled or matched', () => {
    expect(pickSubtitleTrack(tracks, [{ language: 'es', show: false }])).toBeNull()
    expect(pickSubtitleTrack(tracks, [{ language: 'ja', show: true }])).toBeNull()
  })

  it('leaves the server default alone when no preference is configured', () => {
    expect(pickSubtitleTrack(tracks, [])).toBeUndefined()
  })
})
