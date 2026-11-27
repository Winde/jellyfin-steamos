/** The window size the layout was drawn against. */
const DESIGN_WIDTH = 1280
const DESIGN_HEIGHT = 800

/**
 * Zoom the page so a television keeps the layout it was designed at instead of
 * scaling a small window up with gamescope.
 */
export function pageZoom(width: number, height: number): number {
  return Math.min(width / DESIGN_WIDTH, height / DESIGN_HEIGHT)
}
