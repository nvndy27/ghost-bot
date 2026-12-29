import { useEffect, useRef } from 'react'
import { columnOf, type GridMode } from './dots.ts'

const FRAME_MS = 50
const still = () => document.documentElement.dataset.reducedMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches

/** One side of the face. Drawn 20 times a second from the real loudness; it stands still with reduced motion. */
export function DotGrid({ mode, level, side, columns = 17, rows = 7, pitch = 10 }: { mode: GridMode; level: () => number; side: 'left' | 'right'; columns?: number; rows?: number; pitch?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const at = canvas.current!, pen = at.getContext('2d')
    if (!pen) return
    const heard: number[] = []
    let step = 0
    const draw = () => {
      const scale = window.devicePixelRatio || 1
      const quiet = still()
      if (at.width !== columns * pitch * scale) { at.width = columns * pitch * scale; at.height = rows * pitch * scale }
      step += 1
      // Standing still it shows a shape and not an empty grid.
      heard.unshift(quiet ? 0.5 * Math.abs(Math.cos(heard.length)) : level())
      heard.length = Math.min(heard.length, columns)
      pen.setTransform(scale, 0, 0, scale, 0, 0)
      pen.clearRect(0, 0, columns * pitch, rows * pitch)
      pen.fillStyle = getComputedStyle(at).color
      for (let away = 0; away < columns; away += 1) {
        const x = ((side === 'left' ? columns - 1 - away : away) + 0.5) * pitch
        columnOf(mode, away, columns, rows, heard, quiet ? 12 : step).forEach((light, row) => {
          pen.globalAlpha = light
          pen.beginPath()
          pen.arc(x, (row + 0.5) * pitch, pitch * 0.27, 0, Math.PI * 2)
          pen.fill()
        })
      }
      if (quiet && heard.length < columns) draw()
    }
    draw()
    const timer = setInterval(() => { if (!still()) draw() }, FRAME_MS)
    return () => clearInterval(timer)
  }, [mode, level, side, columns, rows, pitch])
  return <canvas ref={canvas} className="gb-call-dots" data-mode={mode} style={{ width: columns * pitch, height: rows * pitch }} aria-hidden="true" />
}
