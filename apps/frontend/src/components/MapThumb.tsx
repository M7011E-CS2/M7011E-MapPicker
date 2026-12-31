import { mapTheme } from '../mapThemes'

const SIZES = {
  /** Next to map names in panels and the Maps table. */
  normal: 'h-11 w-18',
  /** In the long match table. */
  small: 'h-7.5 w-12',
}

interface MapThumbProps {
  mapName: string
  size?: keyof typeof SIZES
}

/**
 * The map's small picture: its silhouette on its sky colour. Decorative only (aria-hidden):
 * the map's name is always written next to it.
 */
export function MapThumb({ mapName, size = 'normal' }: MapThumbProps) {
  const theme = mapTheme(mapName)
  return (
    <svg
      // Shows the lower middle of the 400 × 520 drawing, where the landmark stands.
      viewBox="40 200 320 230"
      // Fill the box and keep the ground visible, cropping the sky if needed.
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      className={`flex-none rounded-md ${SIZES[size]}`}
      style={{ backgroundColor: theme.sky }}
    >
      <path d={theme.shapes.far} fill={theme.far} />
      {theme.shapes.near && <path d={theme.shapes.near} fill={theme.near} />}
      {theme.shapes.cut && <path d={theme.shapes.cut} fill={theme.sky} />}
    </svg>
  )
}
