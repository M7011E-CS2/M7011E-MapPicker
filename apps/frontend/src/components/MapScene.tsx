import type { CSSProperties } from 'react'
import { mapTheme } from '../mapThemes'

/**
 * Two gradients on top of the scene, so text on it stays readable:
 * 1. down to the page background, so the scene fades into the page below it;
 * 2. dark on the left, behind the text. 50% - 560px is the left edge of the 1120 px content
 *    column, so the dark part follows the text on wide screens too.
 */
const SHADE: CSSProperties = {
  backgroundImage:
    'linear-gradient(to bottom, transparent 63%, var(--color-bg)), ' +
    'linear-gradient(to right, rgb(11 13 18 / 0.9) calc(50% - 560px), transparent calc(50% + 160px))',
}

/**
 * The map's big scene at the top of the page, as wide as the window and 600 px high.
 * `short` (460 px) is for short pages, such as the Maps page before there is a recommendation:
 * there the scene ends behind the panel, so the text below the panel is on the plain page.
 * It lies behind everything: the page's outer wrapper is `relative isolate`, so -z-10 keeps the
 * scene behind the content but in front of the page background. Decorative only.
 * `mapName` null (or an unknown map) shows the fallback scene.
 */
export function MapScene({ mapName, short = false }: { mapName: string | null; short?: boolean }) {
  const { scene } = mapTheme(mapName)
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 -z-10 overflow-hidden ${short ? 'h-115' : 'h-150'}`}>
      {/* Below sm the text covers more of the scene, so the scene is darker there. */}
      <img src={scene} alt="" className="block h-full w-full object-cover object-right brightness-40 sm:brightness-100" />
      <div className="absolute inset-0" style={SHADE} />
    </div>
  )
}
