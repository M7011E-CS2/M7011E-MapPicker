// The 3D map models, described as lists of simple solids. Only data and small helpers: the maths
// is in render.ts.
//
// Coordinates: x goes right, y towards the viewer and z up. The ground is z = 0 and every model
// stands on a square plate from -8 to 8. A solid's x and y are its centre, z is its bottom.

interface BoxSolid {
  type: 'box'
  x: number
  y: number
  z: number
  width: number
  depth: number
  height: number
  color: string
  /** Lit windows on each side: this many next to each other, or above each other on towers. */
  windows?: number
}

/** A roof with a ridge along x. */
interface GableSolid {
  type: 'gable'
  x: number
  y: number
  z: number
  width: number
  depth: number
  height: number
  color: string
}

/** A round (or many-sided) shape that goes from one radius at the bottom to another at the top. */
interface TubeSolid {
  type: 'tube'
  x: number
  y: number
  z: number
  height: number
  bottomRadius: number
  topRadius: number
  sides: number
  color: string
}

/** One flat palm leaf, pointing in the direction `angle` (radians). */
interface LeafSolid {
  type: 'leaf'
  x: number
  y: number
  z: number
  angle: number
  color: string
}

export type Solid = BoxSolid | GableSolid | TubeSolid | LeafSolid

export interface MapModel {
  ground: string
  soil: string
  windowLight: string
  solids: Solid[]
}

// ---- Building blocks ----

function box(
  x: number,
  y: number,
  width: number,
  depth: number,
  height: number,
  color: string,
  z = 0,
  windows?: number,
): Solid {
  return { type: 'box', x, y, z, width, depth, height, color, windows }
}

function tube(
  x: number,
  y: number,
  z: number,
  height: number,
  bottomRadius: number,
  topRadius: number,
  color: string,
  sides = 18,
): Solid {
  return { type: 'tube', x, y, z, height, bottomRadius, topRadius, sides, color }
}

function house(
  x: number,
  y: number,
  width: number,
  depth: number,
  height: number,
  wall: string,
  roof: string,
  windows: number,
): Solid[] {
  return [
    box(x, y, width, depth, height, wall, 0, windows),
    { type: 'gable', x, y, z: height, width: width + 0.5, depth: depth + 0.5, height: 1.3, color: roof },
  ]
}

/** Half a ball, built from five rings. */
function dome(x: number, y: number, z: number, radius: number, color: string): Solid[] {
  const step = Math.PI / 10
  return [0, 1, 2, 3, 4].map(ring => {
    const bottom = Math.sin(ring * step)
    const top = Math.sin((ring + 1) * step)
    return tube(
      x,
      y,
      z + radius * bottom,
      radius * (top - bottom),
      radius * Math.cos(ring * step),
      Math.max(0.02, radius * Math.cos((ring + 1) * step)),
      color,
      20,
    )
  })
}

function coolingTower(x: number, y: number, size: number): Solid[] {
  // Height and radius of the curve, from the ground up.
  const profile = [
    [0, 2.9],
    [1.6, 2.45],
    [3.2, 2.1],
    [4.8, 1.9],
    [6.2, 1.9],
    [7.8, 2.1],
  ]
  const rings = profile.slice(0, -1).map(([z, radius], i) => {
    const [nextZ, nextRadius] = profile[i + 1]
    const color = i === 4 ? '#e88a78' : '#c9dadd'
    return tube(x, y, z * size, (nextZ - z) * size, radius * size, nextRadius * size, color, 22)
  })
  return [...rings, tube(x, y, 7.8 * size, 0.02, 1.7 * size, 1.7 * size, '#35525c', 22)]
}

/** The teeth along the front and back of a castle wall. */
function battlements(x: number, y: number, width: number, depth: number, z: number): Solid[] {
  const count = Math.round(width / 1.1)
  return Array.from({ length: count }, (_, i) => x - width / 2 + ((i + 0.5) * width) / count).flatMap(
    toothX =>
      [-1, 1].map(side => box(toothX, y + side * (depth / 2 - 0.2), 0.5, 0.4, 0.5, '#c79d55', z)),
  )
}

function minaret(x: number, y: number): Solid[] {
  return [
    tube(x, y, 0, 6.2, 0.75, 0.62, '#eec08e', 14),
    tube(x, y, 6.2, 0.35, 0.95, 0.95, '#c98b60', 14),
    tube(x, y, 6.55, 0.8, 0.55, 0.55, '#eec08e', 14),
    tube(x, y, 7.35, 1.1, 0.6, 0.03, '#c9695a', 14),
  ]
}

function gatePylon(x: number, y: number): Solid[] {
  return [
    tube(x, y, 0, 5.8, 3.42, 2.71, '#5fb0ab', 4),
    tube(x, y, 5.8, 0.5, 3.07, 3.07, '#e0c06a', 4),
  ]
}

function obelisk(x: number, y: number): Solid[] {
  return [tube(x, y, 0, 5, 0.65, 0.45, '#5fb0ab', 4), tube(x, y, 5, 0.8, 0.45, 0.02, '#e0c06a', 4)]
}

function streetLamp(x: number, y: number, z: number): Solid[] {
  return [tube(x, y, z, 1.9, 0.07, 0.07, '#3a3f78', 6), box(x, y, 0.36, 0.36, 0.3, '#ffe0a0', z + 1.9)]
}

function crate(x: number, y: number, size: number, z = 0): Solid {
  return box(x, y, size, size, size, '#a97b45', z)
}

function cypress(x: number, y: number, height: number): Solid[] {
  return [
    tube(x, y, 0, 0.5, 0.12, 0.12, '#4a2f2a', 6),
    tube(x, y, 0.4, height * 0.35, 0.25, 0.55, '#3f6b4a', 9),
    tube(x, y, 0.4 + height * 0.35, height * 0.65, 0.55, 0.03, '#3f6b4a', 9),
  ]
}

function pine(x: number, y: number, size: number): Solid[] {
  return [
    tube(x, y, 0, 0.6, 0.15, 0.15, '#4a3a30', 6),
    tube(x, y, 0.5, 1.5 * size, 0.9 * size, 0.1, '#2f6b66', 8),
    tube(x, y, 0.5 + size, 1.4 * size, 0.65 * size, 0.03, '#3a7d76', 8),
  ]
}

function palm(x: number, y: number, height: number): Solid[] {
  const leaves = Array.from(
    { length: 6 },
    (_, i): Solid => ({ type: 'leaf', x, y, z: height, angle: (i * Math.PI) / 3, color: '#5b8f52' }),
  )
  return [tube(x, y, 0, height, 0.16, 0.1, '#8a6242', 6), ...leaves]
}

function bush(x: number, y: number, radius: number, z = 0, dark = '#3f8a5c', light = '#4f9d6b'): Solid[] {
  return [
    tube(x, y, z, radius * 0.6, radius * 0.7, radius, dark, 9),
    tube(x, y, z + radius * 0.6, radius * 0.7, radius, radius * 0.25, light, 9),
  ]
}

function tree(x: number, y: number, size: number, dark: string, light: string): Solid[] {
  return [
    tube(x, y, 0, 1.1 * size, 0.16, 0.14, '#4a3a4a', 6),
    ...bush(x, y, 1.1 * size, size, dark, light),
  ]
}

// ---- The models ----

const inferno: MapModel = {
  ground: '#c98a6a',
  soil: '#6e3340',
  windowLight: '#ffd08a',
  solids: [
    // Bell tower
    box(0, -1.5, 2.6, 2.6, 7.6, '#e0a184', 0, 3),
    box(0, -1.5, 3.1, 3.1, 0.4, '#b9745f', 7.6),
    box(0, -1.5, 2.2, 2.2, 2.2, '#e0a184', 8, 1),
    tube(0, -1.5, 10.2, 2.4, 1.9, 0.03, '#b8443f', 4),
    ...house(-5, -4.2, 4, 3.4, 3.2, '#eab795', '#c25745', 2),
    ...house(5, -4.4, 4.2, 3.4, 3.8, '#dc9d80', '#b94c40', 2),
    ...house(-5.4, 1.6, 3.2, 4, 2.6, '#e3a88a', '#c25745', 2),
    ...house(5.2, 1.4, 3.4, 4, 3, '#eab795', '#b94c40', 2),
    ...house(-3.2, 6, 3.4, 2.4, 2.2, '#dc9d80', '#c25745', 1),
    // Fountain
    tube(1.2, 4, 0, 0.5, 1.3, 1.3, '#d8b8a6', 14),
    tube(1.2, 4, 0.5, 0.12, 1.05, 1.05, '#6fc3cf', 14),
    tube(1.2, 4, 0.62, 0.8, 0.2, 0.2, '#d8b8a6', 8),
    tube(1.2, 4, 1.42, 0.2, 0.55, 0.55, '#d8b8a6', 10),
    ...cypress(5.6, 5.6, 3.4),
    ...cypress(7, 4.6, 2.6),
    ...cypress(-7.2, 5, 3),
    ...cypress(-2.6, -6.8, 3.6),
    crate(4, 6.6, 0.9),
  ],
}

const mirage: MapModel = {
  ground: '#dcae78',
  soil: '#7d4a3c',
  windowLight: '#ffe0a0',
  solids: [
    // Palace
    box(0, -1.5, 8, 6, 3.4, '#eec08e', 0, 4),
    box(0, -1.5, 8.5, 6.5, 0.35, '#c98b60', 3.4),
    tube(0, -1.5, 3.75, 0.9, 2.6, 2.6, '#eec08e', 20),
    ...dome(0, -1.5, 4.65, 2.6, '#c9695a'),
    tube(0, -1.5, 7.2, 1.1, 0.1, 0.02, '#f3cf82', 6),
    ...minaret(-6.2, 2.6),
    ...minaret(6.2, 2.6),
    // Market stall
    box(-3.4, 5.6, 3, 2, 1.5, '#e2ab78', 0, 1),
    box(-3.4, 5.6, 3.3, 2.3, 0.15, '#6fa8a0', 1.5),
    crate(3.2, 5.4, 1),
    crate(4.4, 6, 0.8),
    ...palm(6.6, 6.4, 3.6),
    ...palm(-6.8, -5.6, 4),
    ...palm(6.6, -5.8, 3.4),
  ],
}

const nuke: MapModel = {
  ground: '#7fa0a6',
  soil: '#2f5160',
  windowLight: '#e3f5b8',
  solids: [
    ...coolingTower(-3.2, -2.8, 1),
    ...coolingTower(4, -3.6, 0.82),
    // Reactor
    tube(-4.6, 4, 0, 1.4, 1.9, 1.9, '#b7cdd2', 20),
    ...dome(-4.6, 4, 1.4, 1.9, '#dbe8ea'),
    // Halls and chimney
    box(1, 3.6, 5, 3, 2.4, '#5f93a5', 0, 3),
    box(1.8, 3.6, 2, 2, 1, '#4b7c8e', 2.4),
    box(6, 3, 2.6, 4.4, 1.7, '#86b3bf', 0, 2),
    tube(-1.2, 5.9, 0, 4.4, 0.3, 0.25, '#e88a78', 10),
    box(-2.1, 4, 1.2, 0.5, 0.5, '#e6c35c', 0.7),
    box(2, 6.7, 1.6, 0.9, 0.9, '#e6c35c'),
    box(4, 6.7, 1.6, 0.9, 0.9, '#d9705f'),
    ...pine(-7, -5.6, 1.3),
    ...pine(-7.2, -0.4, 1),
    ...pine(7.2, 6.6, 1.1),
    ...pine(0.6, -7, 1.2),
  ],
}

const dust2: MapModel = {
  ground: '#dfc184',
  soil: '#7a5b34',
  windowLight: '#5a4322',
  solids: [
    // Wall and tower
    box(1.55, -2.4, 9.9, 3, 4.4, '#d9b36c'),
    ...battlements(1.55, -2.4, 9.9, 3, 4.4),
    box(-5, -2.6, 3.2, 3.4, 7.2, '#e0bd79', 0, 1),
    ...battlements(-5, -2.6, 3.2, 3.4, 7.2),
    // Double doors
    box(2, -0.75, 3.4, 0.3, 3.5, '#b98f4b'),
    box(1.25, -0.5, 1.3, 0.2, 2.9, '#4f9691'),
    box(2.75, -0.5, 1.3, 0.2, 2.9, '#4f9691'),
    box(-6, 4, 2.6, 4, 2.4, '#e0bd79', 0, 2),
    crate(4.8, 2.6, 1.5),
    crate(6.4, 2.6, 1.3),
    crate(4.8, 2.6, 1.2, 1.5),
    crate(-1.4, 4.6, 1.2),
    tube(1.6, 5.6, 0, 1.1, 0.45, 0.45, '#c2643f', 12),
    tube(2.7, 6, 0, 1.1, 0.45, 0.45, '#4f9691', 12),
    ...palm(6.8, 6.2, 3.8),
    ...palm(-6.8, -6.2, 4.6),
    ...palm(6.4, -6, 4),
  ],
}

const ancient: MapModel = {
  ground: '#6fa36c',
  soil: '#4b4a35',
  windowLight: '#e8ffa8',
  solids: [
    // Step pyramid with a temple on top
    ...[0, 1, 2, 3, 4].map(step =>
      box(0, -1.4, 10 - step * 1.9, 9 - step * 1.7, 1.25, step % 2 ? '#a9b795' : '#bcc8a6', step * 1.25),
    ),
    box(0, -1.4, 2, 1.9, 1.7, '#a9b795', 6.25, 1),
    box(0, -1.4, 2.5, 2.4, 0.35, '#8ea07e', 7.95),
    // Stairs
    ...Array.from({ length: 10 }, (_, step) =>
      box(0, 3.35 - step * 0.43, 2, 0.5, 0.62 * (step + 1), '#d3dcbc'),
    ),
    box(-3, 5.4, 0.9, 0.9, 1.7, '#9aa988'),
    box(3, 5.2, 0.9, 0.9, 1.7, '#9aa988'),
    ...bush(-6.4, 5, 1.3),
    ...bush(6.2, 5.6, 1.5),
    ...bush(-6.8, -5.8, 1.6),
    ...bush(6.9, -5.4, 1.4),
    ...bush(4.4, 6.9, 0.9),
    ...palm(-4.6, 6.4, 3),
    ...palm(7, 0.6, 3.8),
  ],
}

const anubis: MapModel = {
  ground: '#dcc48e',
  soil: '#2b6468',
  windowLight: '#134048',
  solids: [
    ...gatePylon(-3.6, -2),
    ...gatePylon(3.6, -2),
    box(0, -2, 3.6, 2, 4, '#4f9c99'),
    box(0, -2, 4, 2.4, 0.5, '#e0c06a', 4),
    box(0, -0.95, 1.6, 0.15, 2.8, '#134048'),
    ...obelisk(-2.6, 3.4),
    ...obelisk(2.6, 3.4),
    // River and bridge
    box(0, 6.4, 15.9, 3, 0.06, '#4fb3c4'),
    box(0, 6.4, 2, 3.1, 0.3, '#cbb078'),
    ...palm(-6.6, 3.4, 3.8),
    ...palm(6.7, 3, 3.4),
    ...palm(-6.8, -6, 4.2),
    tube(6.2, -6, 0, 2.6, 2.36, 0.03, '#e6cf98', 4),
  ],
}

const overpass: MapModel = {
  ground: '#8488bd',
  soil: '#343868',
  windowLight: '#ffe0a0',
  solids: [
    // Canal below the bridge
    box(0, 0.8, 5, 15.9, 0.06, '#5fb0d8'),
    // Apartment blocks
    box(-5.6, -5.4, 3.6, 3.6, 7, '#a7abdf', 0, 3),
    box(-5.6, -5.4, 3.9, 3.9, 0.3, '#6e73b5', 7),
    box(5.6, -5.6, 3.8, 3.2, 4.8, '#b9bce8', 0, 3),
    box(5.6, -5.6, 4.1, 3.5, 0.3, '#6e73b5', 4.8),
    // Bridge: pillars, road and railings
    ...[-6.6, -3, 3, 6.6].map(x => box(x, 0.4, 1, 2.6, 2.6, '#9a9ed6')),
    box(0, 0.4, 15.8, 3.2, 0.6, '#c3c5ee', 2.6),
    box(0, -1.1, 15.8, 0.16, 0.5, '#7479bd', 3.2),
    box(0, 1.9, 15.8, 0.16, 0.5, '#7479bd', 3.2),
    ...streetLamp(-4.8, 0.4, 3.2),
    ...streetLamp(0, 0.4, 3.2),
    ...streetLamp(4.8, 0.4, 3.2),
    ...tree(-5.6, 5.4, 1.2, '#4d6fa0', '#6288b8'),
    ...tree(5, 6, 1.4, '#4d6fa0', '#6288b8'),
    ...tree(7, 3.8, 0.9, '#4d6fa0', '#6288b8'),
    box(-4, 3.4, 1.6, 0.5, 0.4, '#c98f6a'),
  ],
}

/** Used for every map without a model of its own. */
const FALLBACK_MODEL: MapModel = {
  ground: '#b98aa0',
  soil: '#4f2a40',
  windowLight: '#ffd3a0',
  solids: [
    box(-4.4, -4, 4, 4, 5, '#d9a9bb', 0, 3),
    box(-4.4, -4, 4.3, 4.3, 0.3, '#8f5a74', 5),
    box(1.4, -4.6, 3.4, 3.4, 3.4, '#e6bccb', 0, 2),
    box(1.4, -4.6, 3.7, 3.7, 0.3, '#8f5a74', 3.4),
    ...house(-4.6, 2.6, 3.8, 3.4, 2.6, '#e6bccb', '#a4466a', 2),
    ...house(3.4, 4.6, 4, 3, 2.4, '#d9a9bb', '#a4466a', 2),
    // Radio mast
    tube(5.8, -2, 0, 0.5, 1.2, 1.2, '#8f5a74', 8),
    tube(5.8, -2, 0.5, 7.6, 0.4, 0.08, '#f0dbe3', 8),
    tube(5.8, -2, 5.4, 0.3, 0.8, 0.8, '#d6547f', 12),
    tube(5.8, -2, 8.1, 0.4, 0.2, 0.2, '#ff7fa3', 8),
    ...tree(-1, 5.8, 1, '#7d5f8a', '#977aa6'),
    ...tree(6.8, 1.6, 0.9, '#7d5f8a', '#977aa6'),
    crate(0.2, 1.2, 1.1),
    crate(1.5, 1.6, 0.9),
  ],
}

const MODELS: Record<string, MapModel> = {
  de_inferno: inferno,
  de_mirage: mirage,
  de_nuke: nuke,
  de_dust2: dust2,
  de_ancient: ancient,
  de_anubis: anubis,
  de_overpass: overpass,
}

/** The model for a map name, or the fallback. Object.hasOwn: see mapTheme() in mapThemes.ts. */
export function mapModel(mapName: string): MapModel {
  if (Object.hasOwn(MODELS, mapName)) {
    return MODELS[mapName]
  }
  return FALLBACK_MODEL
}
