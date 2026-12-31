// Draws a 3D map model on a 2D canvas, without any library.
//
// For every frame:
//   1. Turn each solid into flat polygons ("faces") in 3D.
//   2. Rotate all points around the z axis (the angle the user has turned the model).
//   3. Skip faces that point away from the viewer.
//   4. Give each face one colour, from the angle between the face and the light.
//   5. Project the points to 2D and fill the polygons, from the back to the front, so that near
//      solids cover the ones behind them (the "painter's algorithm").
//
// Sorting whole solids by their centre is enough because the solids in models.ts are small and
// don't cut through each other. A general 3D engine would compare the depth of every pixel.

import type { MapModel, Solid } from './models'

type Vector = [x: number, y: number, z: number]
type Face = Vector[]

interface View {
  width: number
  height: number
  /** How far the model is turned, in radians. */
  yaw: number
  /** Canvas pixels per unit in the model. */
  scale: number
  /** Where the middle of the ground is on the canvas, from the top. */
  centerY: number
}

/** How far down the camera looks: 0 is from the side, PI / 2 straight from above. */
const PITCH = 0.56
const COS_PITCH = Math.cos(PITCH)
const SIN_PITCH = Math.sin(PITCH)

/** Points from the model towards the light: up, from the left and a bit from the front. */
const LIGHT: Vector = [-0.52, 0.42, 0.74]

/** How much of the red, green and blue is left in full shade. More blue gives cool shadows. */
const SHADE: Vector = [0.42, 0.34, 0.56]

export function drawModel(ctx: CanvasRenderingContext2D, model: MapModel, view: View) {
  const { width, scale, centerY } = view
  const rotate = rotation(view.yaw)

  /** 3D to 2D. Parallel projection: things far away don't get smaller. */
  function project([x, y, z]: Vector): [number, number] {
    return [width / 2 + x * scale, centerY + (y * SIN_PITCH - z * COS_PITCH) * scale]
  }

  function addToPath(face: Face) {
    face.forEach((point, i) => {
      const [x, y] = project(point)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.closePath()
  }

  function fill(face: Face, color: string) {
    ctx.beginPath()
    addToPath(face)
    ctx.fillStyle = color
    ctx.fill()
    // A thin line in the same colour hides the gaps between neighbouring faces.
    ctx.strokeStyle = color
    ctx.lineWidth = 0.7
    ctx.stroke()
  }

  function drawSolid(solid: Solid) {
    const center = rotate(centerOf(solid))
    facesOf(solid).forEach((unrotated, i) => {
      const face = unrotated.map(rotate)
      const normal = outwardNormal(face, center)
      // Leaves are flat and can be seen from both sides.
      if (solid.type !== 'leaf' && !facesViewer(normal)) return
      fill(face, shaded(solid.color, normal))
      // The first four faces of a box are its walls.
      if (solid.type === 'box' && solid.windows && i < 4) {
        windowsOn(face, solid, solid.windows, i < 2 ? solid.width : solid.depth).forEach(window =>
          fill(window, model.windowLight),
        )
      }
    })
  }

  ctx.clearRect(0, 0, width, view.height)

  // The plate the map stands on, from the bottom up.
  drawSolid(plate(7.4, -2.9, 1.1, darker(model.soil)))
  drawSolid(plate(8, -1.8, 1.4, model.soil))
  drawSolid(plate(8.2, -0.4, 0.4, model.ground))

  // Shadows: every face pushed along the light down to the ground, drawn as one single shape so
  // that overlapping shadows don't get darker. The plate's edge cuts them off.
  ctx.save()
  ctx.beginPath()
  addToPath(square(8.2).map(rotate))
  ctx.clip()
  ctx.beginPath()
  for (const solid of model.solids) {
    for (const face of facesOf(solid)) {
      addToPath(sameDirection(face.map(rotate).map(shadowOnGround)))
    }
  }
  ctx.fillStyle = 'rgba(40, 14, 48, 0.42)'
  ctx.fill()
  ctx.restore()

  // Back to front. Solids at the same place are stacked, so the lowest comes first.
  model.solids
    .map(solid => ({ solid, depth: rotate([solid.x, solid.y, 0])[1] + solid.z * 0.03 }))
    .sort((a, b) => a.depth - b.depth)
    .forEach(({ solid }) => drawSolid(solid))
}

/** Rotation around the z axis: the usual 2 × 2 rotation matrix on x and y. */
function rotation(yaw: number) {
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  return ([x, y, z]: Vector): Vector => [x * cos - y * sin, x * sin + y * cos, z]
}

// ---- Solids to faces ----

function facesOf(solid: Solid): Face[] {
  switch (solid.type) {
    case 'box':
      return boxFaces(solid)
    case 'gable':
      return gableFaces(solid)
    case 'tube':
      return tubeFaces(solid)
    case 'leaf':
      return [leafFace(solid)]
  }
}

function boxFaces({ x, y, z, width, depth, height }: Extract<Solid, { type: 'box' }>): Face[] {
  const [left, right] = [x - width / 2, x + width / 2]
  const [back, front] = [y - depth / 2, y + depth / 2]
  const top = z + height
  return [
    [[left, front, z], [right, front, z], [right, front, top], [left, front, top]],
    [[right, back, z], [left, back, z], [left, back, top], [right, back, top]],
    [[right, front, z], [right, back, z], [right, back, top], [right, front, top]],
    [[left, back, z], [left, front, z], [left, front, top], [left, back, top]],
    [[left, back, top], [left, front, top], [right, front, top], [right, back, top]],
  ]
}

function gableFaces({ x, y, z, width, depth, height }: Extract<Solid, { type: 'gable' }>): Face[] {
  const [left, right] = [x - width / 2, x + width / 2]
  const [back, front] = [y - depth / 2, y + depth / 2]
  const ridge = z + height
  return [
    [[left, front, z], [right, front, z], [right, y, ridge], [left, y, ridge]],
    [[right, back, z], [left, back, z], [left, y, ridge], [right, y, ridge]],
    [[right, front, z], [right, back, z], [right, y, ridge]],
    [[left, back, z], [left, front, z], [left, y, ridge]],
  ]
}

function tubeFaces(tube: Extract<Solid, { type: 'tube' }>): Face[] {
  const { x, y, z, height, bottomRadius, topRadius, sides } = tube
  // Half a step extra makes four-sided tubes stand parallel to the boxes.
  const offset = sides === 4 ? 0.5 : 0
  const corner = (radius: number, i: number, cornerZ: number): Vector => {
    const angle = ((i + offset) * 2 * Math.PI) / sides
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle), cornerZ]
  }
  const around = Array.from({ length: sides }, (_, i) => i)
  const walls = around.map((i): Face => [
    corner(bottomRadius, i, z),
    corner(bottomRadius, i + 1, z),
    corner(topRadius, i + 1, z + height),
    corner(topRadius, i, z + height),
  ])
  const lid: Face = around.map(i => corner(topRadius, i, z + height))
  return [...walls, lid]
}

function leafFace({ x, y, z, angle }: Extract<Solid, { type: 'leaf' }>): Face {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const point = (along: number, across: number, up: number): Vector => [
    x + cos * along - sin * across,
    y + sin * along + cos * across,
    z + up,
  ]
  return [point(0, 0, 0.1), point(0.9, 0.38, 0.35), point(1.9, 0, -0.45), point(0.9, -0.38, 0.35)]
}

function centerOf(solid: Solid): Vector {
  const height = solid.type === 'leaf' ? 0 : solid.height
  return [solid.x, solid.y, solid.z + height * 0.4]
}

function plate(half: number, z: number, height: number, color: string): Solid {
  return { type: 'box', x: 0, y: 0, z, width: half * 2, depth: half * 2, height, color }
}

function square(half: number): Face {
  return [[-half, -half, 0], [half, -half, 0], [half, half, 0], [-half, half, 0]]
}

/** Small rectangles on a wall. Each is found by walking along the wall's two edges. */
function windowsOn(
  wall: Face,
  { width, height }: Extract<Solid, { type: 'box' }>,
  count: number,
  wallWidth: number,
): Face[] {
  const isTower = width < 2.8 && height > 5
  const [columns, rows] = isTower ? [1, count] : [count, 1]
  const halfWidth = Math.min(0.5, 0.4 * wallWidth) / wallWidth / 2
  const halfHeight = 0.42 / height
  const [origin, alongEnd, , upEnd] = wall
  // across and up go from 0 to 1 over the wall.
  const pointAt = (across: number, up: number): Vector => [
    origin[0] + (alongEnd[0] - origin[0]) * across + (upEnd[0] - origin[0]) * up,
    origin[1] + (alongEnd[1] - origin[1]) * across + (upEnd[1] - origin[1]) * up,
    origin[2] + (alongEnd[2] - origin[2]) * across + (upEnd[2] - origin[2]) * up,
  ]
  const windows: Face[] = []
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const across = (column + 0.5) / columns
      const up = (row + 0.55) / rows
      windows.push([
        pointAt(across - halfWidth, up - halfHeight),
        pointAt(across + halfWidth, up - halfHeight),
        pointAt(across + halfWidth, up + halfHeight),
        pointAt(across - halfWidth, up + halfHeight),
      ])
    }
  }
  return windows
}

// ---- Vectors and light ----

function subtract(a: Vector, b: Vector): Vector {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function dot(a: Vector, b: Vector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/** The direction a face points in, with length 1: the cross product of two of its edges. */
function outwardNormal(face: Face, solidCenter: Vector): Vector {
  const u = subtract(face[1], face[0])
  const v = subtract(face[2], face[0])
  const cross: Vector = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const length = Math.hypot(...cross) || 1
  // The cross product may point into the solid. Turn it so it points away from the centre.
  const outwards = dot(cross, subtract(face[0], solidCenter)) < 0 ? -1 : 1
  return [(cross[0] / length) * outwards, (cross[1] / length) * outwards, (cross[2] / length) * outwards]
}

function facesViewer(normal: Vector): boolean {
  return dot(normal, [0, COS_PITCH, SIN_PITCH]) > 0
}

/** Lambert shading: the more a face points towards the light, the brighter it is. */
function shaded(hexColor: string, normal: Vector): string {
  const light = 0.22 + 0.78 * Math.max(0, dot(normal, LIGHT))
  const [red, green, blue] = toRgb(hexColor).map((value, i) => {
    const full = i === 0 ? 1.12 : 1.06 // slightly more red in the light, for a warm sun
    return Math.min(255, Math.round(value * (SHADE[i] + (full - SHADE[i]) * light)))
  })
  return `rgb(${red}, ${green}, ${blue})`
}

function darker(hexColor: string): string {
  return `#${toRgb(hexColor)
    .map(value => Math.round(value * 0.72).toString(16).padStart(2, '0'))
    .join('')}`
}

function toRgb(hexColor: string): number[] {
  return [1, 3, 5].map(start => parseInt(hexColor.slice(start, start + 2), 16))
}

function shadowOnGround([x, y, z]: Vector): Vector {
  return [x - (LIGHT[0] * z) / LIGHT[2], y - (LIGHT[1] * z) / LIGHT[2], 0]
}

/** All shadows must go the same way round, or canvas makes holes where they overlap. */
function sameDirection(face: Face): Face {
  const area = face.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = face[(i + 1) % face.length]
    return sum + x * nextY - nextX * y
  }, 0)
  return area < 0 ? face.toReversed() : face
}
