import { useLayoutEffect, useRef } from 'react'
import type { Settings } from '@shared/types'
import { COMMON_LANGUAGES, languageLabel } from '@shared/settings'
import { setFocused } from '../../../nav/focus'
import { Disclosure, SettingGroup, SettingRow } from '../primitives'

export function LanguagesSection({
  settings,
  update
}: {
  settings: Settings
  update: (next: Partial<Settings>) => void
}): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string | null>(null)
  const audioLanguages = settings.preferredAudioLanguages
  const subtitleLanguages = settings.preferredSubtitleLanguages
  const addableAudio = COMMON_LANGUAGES.filter((language) => !audioLanguages.includes(language.code))
  const addableSubtitles = COMMON_LANGUAGES.filter(
    (language) =>
      !subtitleLanguages.some((preference) => preference.language === language.code)
  )

  useLayoutEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    pendingFocus.current = null
    const target = root.current?.querySelector<HTMLElement>(`[data-focus-id="${id}"]`)
    if (target) setFocused(target, false)
  }, [settings])

  const moveAudio = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= audioLanguages.length) return
    const next = [...audioLanguages]
    ;[next[index], next[target]] = [next[target], next[index]]
    void update({ preferredAudioLanguages: next })
  }

  const addAudio = (code: string): void => {
    pendingFocus.current = `audio-${code}`
    void update({ preferredAudioLanguages: [...audioLanguages, code] })
  }

  const removeAudio = (code: string): void => {
    const index = audioLanguages.indexOf(code)
    const remaining = audioLanguages.filter((language) => language !== code)
    const next = remaining[Math.min(index, remaining.length - 1)]
    pendingFocus.current = next ? `audio-${next}` : `add-audio-${code}`
    void update({ preferredAudioLanguages: remaining })
  }

  const moveSubtitle = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= subtitleLanguages.length) return
    const next = [...subtitleLanguages]
    ;[next[index], next[target]] = [next[target], next[index]]
    void update({ preferredSubtitleLanguages: next })
  }

  const addSubtitle = (code: string): void => {
    pendingFocus.current = `subtitle-${code}`
    void update({
      preferredSubtitleLanguages: [...subtitleLanguages, { language: code, show: true }]
    })
  }

  const removeSubtitle = (code: string): void => {
    const index = subtitleLanguages.findIndex((preference) => preference.language === code)
    const remaining = subtitleLanguages.filter((preference) => preference.language !== code)
    const next = remaining[Math.min(index, remaining.length - 1)]
    pendingFocus.current = next ? `subtitle-${next.language}` : `add-subtitle-${code}`
    void update({ preferredSubtitleLanguages: remaining })
  }

  const toggleSubtitle = (code: string): void => {
    void update({
      preferredSubtitleLanguages: subtitleLanguages.map((preference) =>
        preference.language === code ? { ...preference, show: !preference.show } : preference
      )
    })
  }

  return (
    <div ref={root}>
      <SettingGroup title="Audio">
        <p className="settings__hint">
          Tracks are tried in this order. The first language available on the item wins; if none
          match, the server&apos;s default audio track is used.
        </p>
        {audioLanguages.length ? (
          <div className="settings__order">
            {audioLanguages.map((code, index) => (
              <SettingRow key={code} label={languageLabel(code)}>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  disabled={index === 0}
                  aria-label={`Move ${languageLabel(code)} up`}
                  onClick={() => moveAudio(index, -1)}
                >
                  Up
                </button>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  disabled={index === audioLanguages.length - 1}
                  aria-label={`Move ${languageLabel(code)} down`}
                  onClick={() => moveAudio(index, 1)}
                >
                  Down
                </button>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  data-focus-id={`audio-${code}`}
                  tabIndex={-1}
                  aria-label={`Remove ${languageLabel(code)}`}
                  onClick={() => removeAudio(code)}
                >
                  Remove
                </button>
              </SettingRow>
            ))}
          </div>
        ) : (
          <p className="settings__hint">No preference set.</p>
        )}
        {addableAudio.length ? (
          <>
            <p className="settings__label settings__add-label">Add a language</p>
            <div className="tabs" data-focus-row>
              {addableAudio.map((language) => (
                <button
                  key={language.code}
                  type="button"
                  className="tab"
                  data-focus
                  data-focus-id={`add-audio-${language.code}`}
                  tabIndex={-1}
                  onClick={() => addAudio(language.code)}
                >
                  {language.label}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </SettingGroup>

      <SettingGroup title="Subtitles">
        <p className="settings__hint">
          Order is precedence. Only languages marked On turn subtitles on automatically.
        </p>
        {subtitleLanguages.length ? (
          <div className="settings__order">
            {subtitleLanguages.map((preference, index) => (
              <SettingRow
                key={preference.language}
                label={languageLabel(preference.language)}
                state={preference.show ? 'Default on' : 'Default off'}
                stateOn={preference.show}
              >
                <button
                  type="button"
                  className="tab"
                  data-focus
                  data-active={preference.show ? 'true' : undefined}
                  data-focus-id={`subtitle-${preference.language}`}
                  tabIndex={-1}
                  aria-pressed={preference.show}
                  aria-label={`${preference.show ? 'Disable' : 'Enable'} ${languageLabel(
                    preference.language
                  )} by default`}
                  onClick={() => toggleSubtitle(preference.language)}
                >
                  {preference.show ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  disabled={index === 0}
                  aria-label={`Move ${languageLabel(preference.language)} up`}
                  onClick={() => moveSubtitle(index, -1)}
                >
                  Up
                </button>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  disabled={index === subtitleLanguages.length - 1}
                  aria-label={`Move ${languageLabel(preference.language)} down`}
                  onClick={() => moveSubtitle(index, 1)}
                >
                  Down
                </button>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  aria-label={`Remove ${languageLabel(preference.language)}`}
                  onClick={() => removeSubtitle(preference.language)}
                >
                  Remove
                </button>
              </SettingRow>
            ))}
          </div>
        ) : (
          <p className="settings__hint">No preference set.</p>
        )}
        {addableSubtitles.length ? (
          <>
            <p className="settings__label settings__add-label">Add a language</p>
            <div className="tabs" data-focus-row>
              {addableSubtitles.map((language) => (
                <button
                  key={language.code}
                  type="button"
                  className="tab"
                  data-focus
                  data-focus-id={`add-subtitle-${language.code}`}
                  tabIndex={-1}
                  onClick={() => addSubtitle(language.code)}
                >
                  {language.label}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <Disclosure label="How subtitle defaults work">
          <p className="settings__hint">
            If no configured language matches, subtitles stay off. With no languages configured,
            the server&apos;s default subtitle track is used.
          </p>
        </Disclosure>
      </SettingGroup>

      <p className="settings__hint">
        The player can override these choices for the current playback.
      </p>
    </div>
  )
}
