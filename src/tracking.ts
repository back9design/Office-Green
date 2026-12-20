import type { Point, TrackPoint } from './types'

export interface BallDetection {
  x: number
  y: number
  radius: number
  score: number
}

const PROCESS_WIDTH = 240

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function detectWhiteBall(
  source: CanvasImageSource,
  width: number,
  height: number,
  work: HTMLCanvasElement,
  expectedRadiusPx?: number,
): BallDetection | null {
  const scale = PROCESS_WIDTH / Math.max(1, width)
  const w = PROCESS_WIDTH
  const h = Math.max(1, Math.round(height * scale))
  work.width = w
  work.height = h
  const ctx = work.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(source, 0, 0, w, h)
  const image = ctx.getImageData(0, 0, w, h)
  const data = image.data

  let sumL = 0
  for (let i = 0; i < data.length; i += 16) {
    sumL += luminance(data[i], data[i + 1], data[i + 2])
  }
  const meanL = sumL / (data.length / 16)
  const threshold = Math.max(168, meanL + 42)

  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const l = luminance(r, g, b)
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const chroma = max - min
      if (l >= threshold && chroma < 55 && r > 150 && g > 150 && b > 140) {
        mask[y * w + x] = 1
      }
    }
  }

  const visited = new Uint8Array(w * h)
  let best: BallDetection | null = null
  const expected = expectedRadiusPx ? expectedRadiusPx * scale : 0
  const minArea = expected ? Math.max(6, Math.PI * (expected * 0.35) ** 2) : 8
  const maxArea = expected ? Math.PI * (expected * 2.4) ** 2 : 900

  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const start = y * w + x
      if (!mask[start] || visited[start]) continue
      let count = 0
      let sx = 0
      let sy = 0
      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      const stack = [start]
      visited[start] = 1
      while (stack.length) {
        const idx = stack.pop() as number
        const cx = idx % w
        const cy = (idx / w) | 0
        count += 1
        sx += cx
        sy += cy
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy
        const neighbors = [idx - 1, idx + 1, idx - w, idx + w]
        for (const n of neighbors) {
          if (n < 0 || n >= mask.length || visited[n] || !mask[n]) continue
          visited[n] = 1
          stack.push(n)
        }
      }
      if (count < minArea || count > maxArea) continue
      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      const aspect = bw / Math.max(1, bh)
      if (aspect < 0.55 || aspect > 1.8) continue
      const radius = (bw + bh) / 4
      const fill = count / Math.max(1, bw * bh)
      if (fill < 0.35) continue
      const score = count * fill * (expected ? 1 / (1 + Math.abs(radius - expected)) : 1)
      if (!best || score > best.score) {
        best = {
          x: (sx / count) / scale,
          y: (sy / count) / scale,
          radius: radius / scale,
          score,
        }
      }
    }
  }

  return best
}

export interface GateConfig {
  startBox: { x: number; y: number; w: number; h: number }
  gateY1: number
  gateY2: number
  pxPerFt: number
  targetX: number
}

export interface LaunchTracker {
  history: TrackPoint[]
  crossed1: TrackPoint | null
  crossed2: TrackPoint | null
  inStart: boolean
  launched: boolean
}

export function createTracker(): LaunchTracker {
  return {
    history: [],
    crossed1: null,
    crossed2: null,
    inStart: false,
    launched: false,
  }
}

export function pointInBox(
  p: Point,
  box: { x: number; y: number; w: number; h: number },
): boolean {
  return p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h
}

export function updateTracker(
  tracker: LaunchTracker,
  detection: BallDetection | null,
  now: number,
  gate: GateConfig,
): { tracker: LaunchTracker; launch: { speedFps: number; angleDeg: number } | null } {
  const next: LaunchTracker = {
    ...tracker,
    history: tracker.history.slice(-24),
  }

  if (!detection) {
    return { tracker: next, launch: null }
  }

  const sample: TrackPoint = {
    x: detection.x,
    y: detection.y,
    t: now,
    radius: detection.radius,
  }
  next.history.push(sample)

  if (pointInBox(detection, gate.startBox)) {
    next.inStart = true
  }

  const prev = next.history.length > 1 ? next.history[next.history.length - 2] : null
  if (prev && next.inStart) {
    if (!next.crossed1 && prev.y >= gate.gateY1 && sample.y < gate.gateY1) {
      next.crossed1 = interpolateCross(prev, sample, gate.gateY1)
    }
    if (next.crossed1 && !next.crossed2 && prev.y >= gate.gateY2 && sample.y < gate.gateY2) {
      next.crossed2 = interpolateCross(prev, sample, gate.gateY2)
    }
  }

  if (next.crossed1 && next.crossed2 && !next.launched) {
    const dt = Math.max(0.008, (next.crossed2.t - next.crossed1.t) / 1000)
    const dxPx = next.crossed2.x - next.crossed1.x
    const dyPx = next.crossed1.y - next.crossed2.y
    const distFt = Math.hypot(dxPx, dyPx) / Math.max(1, gate.pxPerFt)
    const speedFps = distFt / dt
    const angleDeg = (Math.atan2(dxPx, Math.max(1, dyPx)) * 180) / Math.PI
    if (speedFps > 0.4 && speedFps < 25) {
      next.launched = true
      return {
        tracker: next,
        launch: {
          speedFps,
          angleDeg: Math.max(-18, Math.min(18, angleDeg)),
        },
      }
    }
  }

  return { tracker: next, launch: null }
}

function interpolateCross(a: TrackPoint, b: TrackPoint, gateY: number): TrackPoint {
  const span = a.y - b.y
  const t = span === 0 ? 0.5 : (a.y - gateY) / span
  const u = Math.max(0, Math.min(1, t))
  return {
    x: a.x + (b.x - a.x) * u,
    y: gateY,
    t: a.t + (b.t - a.t) * u,
    radius: a.radius + (b.radius - a.radius) * u,
  }
}

export function defaultGate(width: number, height: number, pxPerFt: number): GateConfig {
  const boxW = Math.max(48, pxPerFt * 0.45)
  const boxH = Math.max(48, pxPerFt * 0.45)
  const startBox = {
    x: width / 2 - boxW / 2,
    y: height * 0.72,
    w: boxW,
    h: boxH,
  }
  const gap = Math.max(18, pxPerFt * 0.5)
  const gateY1 = startBox.y - Math.max(16, pxPerFt * 0.2)
  return {
    startBox,
    gateY1,
    gateY2: gateY1 - gap,
    pxPerFt,
    targetX: width / 2,
  }
}
