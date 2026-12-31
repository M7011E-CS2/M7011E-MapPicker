// Each map's look, in one place: its colours, its big scene and its small silhouette.
// The same colour is used everywhere the map appears (scene, picture, chart dot, bar, name),
// so a player learns to recognise a map by its colour. Colour is never the only information:
// the map's name is always written next to it.
//
// To add a map: put a 1600 × 600 scene in assets/maps/, import it below, and add a row to THEMES.

import ancientScene from './assets/maps/de_ancient.svg'
import anubisScene from './assets/maps/de_anubis.svg'
import dust2Scene from './assets/maps/de_dust2.svg'
import fallbackScene from './assets/maps/fallback.svg'
import infernoScene from './assets/maps/de_inferno.svg'
import mirageScene from './assets/maps/de_mirage.svg'
import nukeScene from './assets/maps/de_nuke.svg'
import overpassScene from './assets/maps/de_overpass.svg'

/**
 * A simple silhouette of the map's landmark, in a 400 × 520 drawing: `far` (background
 * buildings), `near` (the landmark) and `cut` (windows and doors, painted in the sky colour).
 */
export interface MapShapes {
  far: string
  near: string
  /** Empty when there is nothing to cut out. */
  cut: string
}

export interface MapTheme {
  /** The map's own colour: names, chart dots, bars. Light enough for text on the dark panels. */
  accent: string
  /** The small picture's colours, from the back to the front. */
  sky: string
  far: string
  near: string
  /** URL of the big scene (Vite turns the import into a URL). */
  scene: string
  shapes: MapShapes
}

const INFERNO_SHAPES: MapShapes = {
  far: 'M0 520V400l50-28 50 28v-24l60-34 60 34v20l60-30 60 30v-20l30-16 30 16v144z',
  near: 'M160 520V336h8v-44h64v44h8v184zM152 292l48-50 48 50z',
  cut: 'M186 332v-16a14 14 0 0 1 28 0v16zM190 392v-14a10 10 0 0 1 20 0v14z',
}

const THEMES: Record<string, MapTheme> = {
  de_inferno: {
    accent: '#ff8a6b', sky: '#b4483f', far: '#7a2c3c', near: '#3a1428',
    scene: infernoScene,
    shapes: INFERNO_SHAPES,
  },
  de_mirage: {
    accent: '#f5b971', sky: '#b97a45', far: '#8a4f3c', near: '#4a2530',
    scene: mirageScene,
    shapes: {
      far: 'M0 520V420h60v-20h60v20h160v-30h60v30h60v100z',
      near: 'M130 520V340h16a54 54 0 0 1 108 0h16v180zM197 290v-44h6v44z',
      cut: 'M176 520V414a24 24 0 0 1 48 0v106z',
    },
  },
  de_nuke: {
    accent: '#7fc8f0', sky: '#3f7f9c', far: '#28566f', near: '#12293a',
    scene: nukeScene,
    shapes: {
      far: 'M0 520V440h110V400h180v50h110v70z',
      near: 'M140 520c22-90 26-150 14-240h92c-12 90-8 150 14 240z',
      cut: 'M156 304h88v12h-88zM158 330h84v6h-84z',
    },
  },
  de_dust2: {
    accent: '#dcc67c', sky: '#a48a4b', far: '#75602f', near: '#3b3018',
    scene: dust2Scene,
    shapes: {
      far: 'M0 520V390h40v-16h40v16h240v-16h40v16h40v130z',
      near: 'M120 520V310h24v-18h24v18h20v-18h24v18h20v-18h24v18h24v210z',
      cut: 'M160 520V400a40 40 0 0 1 80 0v120h-36V380h-8v140z',
    },
  },
  de_ancient: {
    accent: '#84cf9f', sky: '#3f7d5b', far: '#28563f', near: '#11281d',
    scene: ancientScene,
    shapes: {
      far: 'M0 520V430q50-60 100 0t100 0t100 0t100 0v90z',
      near: 'M80 520v-40h24v-40h22v-40h22v-40h22v-46h60v46h22v40h22v40h22v40h24v40z',
      cut: 'M188 360v-22h24v22zM186 520V400h28v120z',
    },
  },
  de_anubis: {
    accent: '#63c9c4', sky: '#2f7f80', far: '#1f5a60', near: '#0d2a30',
    scene: anubisScene,
    shapes: {
      far: 'M0 520V420l100-70 90 70h20l90-70 100 70v100z',
      near: 'M176 520l10-240 14-24 14 24 10 240zM60 520l16-110h64l10 110zM250 520l10-110h64l16 110z',
      cut: 'M194 310h12v8h-12zM193 334h14v8h-14zM192 358h16v8h-16z',
    },
  },
  de_overpass: {
    accent: '#aeb8f5', sky: '#59649f', far: '#3b4474', near: '#1a1f3b',
    scene: overpassScene,
    shapes: {
      far: 'M0 520V410l80-20 80 20 90-30 150 30v110z',
      near: 'M60 520V350h280v170z',
      cut: 'M100 520v-70a50 50 0 0 1 100 0v70zM220 520v-70a50 50 0 0 1 100 0v70z',
    },
  },
}

/** Any map without its own theme: a neutral pink, and only a skyline in the small picture. */
const FALLBACK_THEME: MapTheme = {
  accent: '#e8a3b8', sky: '#7d3a5f', far: '#6d3350', near: '#2b1526',
  scene: fallbackScene,
  shapes: { far: INFERNO_SHAPES.far, near: '', cut: '' },
}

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
