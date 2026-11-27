export function SkeletonBlock({ className = '' }: { className?: string }): React.JSX.Element {
  return <span className={`skeleton ${className}`.trim()} aria-hidden />
}

export function SkeletonRows({ rows = 3, tiles = 6 }: { rows?: number; tiles?: number }): React.JSX.Element {
  return (
    <div className="rows">
      {Array.from({ length: rows }).map((_, row) => (
        <section className="row" key={row}>
          <div className="row__head">
            <SkeletonBlock className="skeleton--title" />
          </div>
          <div className="row__track">
            {Array.from({ length: tiles }).map((__, tile) => (
              <SkeletonBlock className="skeleton--tile" key={tile} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function SkeletonTiles({ count = 12 }: { count?: number }): React.JSX.Element {
  return (
    <div className="grid">
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonBlock className="skeleton--poster" key={index} />
      ))}
    </div>
  )
}

export function SkeletonStatus({ label }: { label: string }): React.JSX.Element {
  return (
    <span className="skeleton-status" role="status">
      {label}
    </span>
  )
}
