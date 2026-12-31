import type { CSSProperties } from 'react'
import { mapTheme } from '../mapThemes'

/**
 * The light at the top of the page: a dark sky, with a glow in the map's colours behind the 3D
 * model. As wide as the window and 600 px high.
 * `short` (460 px) is for short pages, such as the Maps page before there is a recommendation.
 * It lies behind everything: the page's outer wrapper is `relative isolate`, so -z-10 keeps the
 * scene behind the content but in front of the page background. Decorative only.
 * `mapName` null (or an unknown map) shows the neutral pink light.
 */
export function MapScene({ mapName, short = false }: { mapName: string | null; short?: boolean }) {
  const { accent, sky } = mapTheme(mapName)
  const light: CSSProperties = {
    backgroundImage:
      `radial-gradient(ellipse 46% 62% at var(--glow-x) 50%, color-mix(in srgb, ${accent} 42%, transparent), ` +
      `color-mix(in srgb, ${sky} 20%, transparent) 45%, transparent 72%), ` +
      'linear-gradient(to bottom, #1c1220, #241524 55%, var(--color-bg))',
  }
  return (
    <div
      aria-hidden="true"
      // The glow follows the model: in the middle on narrow windows, on the right on wide ones.
      className={`pointer-events-none absolute inset-x-0 top-0 -z-10 [--glow-x:50%] lg:[--glow-x:72%] ${short ? 'h-115' : 'h-150'}`}
      style={light}
    />
  )
}
