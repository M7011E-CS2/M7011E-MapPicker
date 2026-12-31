import { mapTheme } from '../mapThemes'

// The negative margins let the picture be taller than its line of text without making table
// rows taller: the top and bottom of the picture are mostly empty.
const SIZES = {
  /** Next to map names in panels and the Maps table. */
  normal: '-my-3 h-19 w-24',
  /** In the long match table. */
  small: '-my-2.5 h-12 w-15',
}

interface MapThumbProps {
  mapName: string
  size?: keyof typeof SIZES
}

/**
 * The map's small picture: a still of its 3D model. A file and not a canvas, because the match
 * table can show hundreds of them. Decorative only (alt=""): the map's name is always next to it.
 */
export function MapThumb({ mapName, size = 'normal' }: MapThumbProps) {
  return <img src={mapTheme(mapName).picture} alt="" className={`flex-none object-contain ${SIZES[size]}`} />
}
