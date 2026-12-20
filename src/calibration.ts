import { CALIBRATION_STORAGE_KEY, REFERENCE_OBJECTS } from './constants'
import type { Point, ReferenceObject } from './types'

export interface CalibrationState {
  objectId: string
  handles: Point[]
  pxPerFt: number | null
}

export function getReference(id: string): ReferenceObject {
  return REFERENCE_OBJECTS.find((item) => item.id === id) ?? REFERENCE_OBJECTS[0]
}

export function defaultHandles(
  object: ReferenceObject,
  width: number,
  height: number,
): Point[] {
  const cx = width / 2
  const cy = height / 2
  if (object.kind === 'rect') {
    const aspect = object.widthIn / object.heightIn
    const h = Math.min(height * 0.42, width * 0.42 / aspect)
    const w = h * aspect
    return [
      { x: cx - w / 2, y: cy - h / 2 },
      { x: cx + w / 2, y: cy - h / 2 },
      { x: cx + w / 2, y: cy + h / 2 },
      { x: cx - w / 2, y: cy + h / 2 },
    ]
  }
  if (object.kind === 'circle') {
    const r = Math.min(width, height) * 0.12
    return [
      { x: cx, y: cy },
      { x: cx + r, y: cy },
    ]
  }
  const len = Math.min(width, height) * 0.38
  return [
    { x: cx - len / 2, y: cy },
    { x: cx + len / 2, y: cy },
  ]
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function pixelsPerFoot(object: ReferenceObject, handles: Point[]): number | null {
  if (object.kind === 'rect' && handles.length >= 4) {
    const widthPx = (dist(handles[0], handles[1]) + dist(handles[3], handles[2])) / 2
    const heightPx = (dist(handles[0], handles[3]) + dist(handles[1], handles[2])) / 2
    const pxPerIn = (widthPx / object.widthIn + heightPx / object.heightIn) / 2
    return pxPerIn * 12
  }
  if (object.kind === 'circle' && handles.length >= 2) {
    const diameterPx = dist(handles[0], handles[1]) * 2
    return (diameterPx / object.widthIn) * 12
  }
  if (object.kind === 'line' && handles.length >= 2) {
    const lengthPx = dist(handles[0], handles[1])
    return (lengthPx / object.widthIn) * 12
  }
  return null
}

export function loadCalibration(): { pxPerFt: number; objectId: string } | null {
  try {
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { pxPerFt?: number; objectId?: string }
    if (!parsed.pxPerFt || parsed.pxPerFt < 20) return null
    return { pxPerFt: parsed.pxPerFt, objectId: parsed.objectId ?? 'letter' }
  } catch {
    return null
  }
}

export function saveCalibration(pxPerFt: number, objectId: string): void {
  localStorage.setItem(
    CALIBRATION_STORAGE_KEY,
    JSON.stringify({ pxPerFt, objectId }),
  )
}

export function nearestHandle(handles: Point[], p: Point, maxDist: number): number {
  let best = -1
  let bestD = maxDist
  handles.forEach((handle, index) => {
    const d = dist(handle, p)
    if (d < bestD) {
      bestD = d
      best = index
    }
  })
  return best
}
