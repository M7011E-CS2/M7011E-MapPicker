// Each map's look, in one place: its colours and the small still picture of its 3D model.
// The same colour is used everywhere the map appears (the light behind the model, chart dot, bar,
// name), so a player learns to recognise a map by its colour. Colour is never the only
// information: the map's name is always written next to it.
//
// To add a map:
// 1. add its model in map3d/models.ts (and to MODELS there),
// 2. save a 288 × 228 still picture of the model in assets/map-models/,
// 3. import that picture below and add a row to THEMES.

import ancientPicture from './assets/map-models/de_ancient.webp'
import anubisPicture from './assets/map-models/de_anubis.webp'
import dust2Picture from './assets/map-models/de_dust2.webp'
import fallbackPicture from './assets/map-models/fallback.webp'
import infernoPicture from './assets/map-models/de_inferno.webp'
import miragePicture from './assets/map-models/de_mirage.webp'
import nukePicture from './assets/map-models/de_nuke.webp'
import overpassPicture from './assets/map-models/de_overpass.webp'

export interface MapTheme {
  /** The map's own colour: names, chart dots, bars. Light enough for text on the dark panels. */
  accent: string
  /** A darker colour of the map, mixed into the light behind the 3D model. */
  sky: string
  /** URL of the small still picture of the 3D model (Vite turns the import into a URL). */
  picture: string
}

const THEMES: Record<string, MapTheme> = {
  de_inferno: { accent: '#ff8a6b', sky: '#b4483f', picture: infernoPicture },
  de_mirage: { accent: '#f5b971', sky: '#b97a45', picture: miragePicture },
  de_nuke: { accent: '#7fc8f0', sky: '#3f7f9c', picture: nukePicture },
  de_dust2: { accent: '#dcc67c', sky: '#a48a4b', picture: dust2Picture },
  de_ancient: { accent: '#84cf9f', sky: '#3f7d5b', picture: ancientPicture },
  de_anubis: { accent: '#63c9c4', sky: '#2f7f80', picture: anubisPicture },
  de_overpass: { accent: '#aeb8f5', sky: '#59649f', picture: overpassPicture },
}

/** Any map without its own theme: a neutral pink, and the neutral model's picture. */
const FALLBACK_THEME: MapTheme = { accent: '#e8a3b8', sky: '#7d3a5f', picture: fallbackPicture }

/**
 * The theme for a map name, or the fallback for any other name.
 * Object.hasOwn: the name can come from the URL, and a name like "constructor" must not
 * find something on Object.prototype.
 */
export function mapTheme(mapName: string | null): MapTheme {
  if (mapName !== null && Object.hasOwn(THEMES, mapName)) {
    return THEMES[mapName]
  }
  return FALLBACK_THEME
}
