# Steam library artwork

Deterministic, not generative: every asset is the app icon plus a flat gradient
and typography. The icon is Iconoir's `Tv` glyph (MIT; see
`THIRD-PARTY-NOTICES.md` and `licenses/iconoir.txt` at the repository root) on
the app's blue accent; no Jellyfin artwork is included.

| File | Size | Steam name |
|---|---|---|
| `hero.png` | 1920×620 | `<appid>_hero.png` |
| `portrait.png` | 600×900 | `<appid>p.png` |
| `header.png` | 460×215 | `<appid>.png` |
| `icon.png` | 256×256, transparent corners | `<appid>_icon.png` |

There is no `logo.png`: the wordmark is already part of the hero, so a separate
logo would repeat it.

`generate/` holds the reference script used to produce the PNGs. It is
Windows-only (`System.Drawing`) and is not part of the release archive; the
committed PNGs are the source of truth. The app icon it composes comes from
`build/icon.png`, rendered from `build/icon.svg` by
`scripts/render-icon.cjs`.

From the repository root:

```powershell
./node_modules/.bin/electron scripts/render-icon.cjs
powershell -ExecutionPolicy Bypass -File packaging/steam-art/generate/generate.ps1
```

The release workflow zips the four PNGs and `NOTICE.txt` into `steam-art.zip`.
The installer reads the shortcut appid from Steam's `shortcuts.vdf` and copies
the images into `userdata/<id>/config/grid/`.
