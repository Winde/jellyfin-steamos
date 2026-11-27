interface OnScreenKeyboardProps {
  onChar: (char: string) => void
  onBackspace: () => void
  onClear: () => void
  onSubmit: () => void
}

const ROWS = [
  'ABCDEF',
  'GHIJKL',
  'MNOPQR',
  'STUVWX',
  'YZ0123',
  '456789'
]

export function OnScreenKeyboard({
  onChar,
  onBackspace,
  onClear,
  onSubmit
}: OnScreenKeyboardProps): React.JSX.Element {
  return (
    <div className="keyboard">
      {ROWS.map((row) => (
        <div className="keyboard__row" data-focus-row key={row}>
          {row.split('').map((char) => (
            <button
              key={char}
              type="button"
              className="key"
              data-focus
              tabIndex={-1}
              onClick={() => onChar(char)}
            >
              {char}
            </button>
          ))}
        </div>
      ))}
      <div className="keyboard__actions" data-focus-row>
        <button type="button" className="key key--wide" data-focus tabIndex={-1} onClick={onClear}>
          Clear
        </button>
        <button type="button" className="key key--wide" data-focus tabIndex={-1} onClick={onBackspace}>
          Delete
        </button>
        <button type="button" className="key key--primary" data-focus tabIndex={-1} onClick={onSubmit}>
          Search
        </button>
      </div>
    </div>
  )
}
