import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { mapModel } from '../map3d/models'
import { drawModel } from '../map3d/render'
import { mapLabel } from '../maps'

/** The angle the model starts at: from the left corner, so two sides are visible. */
const START_YAW = -0.62
/** Radians per pixel dragged: about 700 px for a full turn. */
const DRAG_SPEED = 0.009
/** Radians per press on an arrow key. */
const KEY_STEP = 0.15

interface MapModelProps {
  /** An unknown map shows the neutral model. */
  mapName: string
  /** Must set the width; the height follows from the aspect ratio. */
  className?: string
}

/** The map as a small 3D model that can be turned by dragging or with the arrow keys. */
export function MapModel({ mapName, className = '' }: MapModelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Refs and not state: turning only redraws the canvas, React has nothing to render again.
  const yaw = useRef(START_YAW)
  const lastPointerX = useRef<number | null>(null)

  function draw() {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    // As many canvas pixels as the screen really has, so the model is sharp on phones and Macs.
    const pixelRatio = Math.min(window.devicePixelRatio, 2)
    const width = Math.round(canvas.clientWidth * pixelRatio)
    const height = Math.round(canvas.clientHeight * pixelRatio)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    // 25.5: the widest a turned plate can be, plus a little air. 0.62: room for tall towers.
    drawModel(ctx, mapModel(mapName), {
      width,
      height,
      yaw: yaw.current,
      scale: width / 25.5,
      centerY: height * 0.62,
    })
  }

  // Draws at once, and again when the canvas gets another size.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  })

  function turn(radians: number) {
    yaw.current += radians
    draw()
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    lastPointerX.current = event.clientX
    // Keep getting move events when the pointer leaves the canvas during a drag.
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (lastPointerX.current === null) return
    turn((lastPointerX.current - event.clientX) * DRAG_SPEED)
    lastPointerX.current = event.clientX
  }

  function stopDragging() {
    lastPointerX.current = null
  }

  function handleKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (event.key === 'ArrowLeft') turn(KEY_STEP)
    else if (event.key === 'ArrowRight') turn(-KEY_STEP)
    else return
    event.preventDefault()
  }

  const name = mapLabel(mapName)
  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`3D model of ${name}. Drag it, or use the left and right arrow keys, to turn it.`}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onKeyDown={handleKeyDown}
      // touch-pan-y: on a phone, swiping up and down still scrolls the page.
      className={`aspect-[34/31] cursor-grab touch-pan-y rounded-xl focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing ${className}`}
    />
  )
}
