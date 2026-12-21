import type { Point, TrackPoint } from './types'

export interface BallDetection {
  x: number
  y: number
  radius: number
  score: number
}

export interface FrameLuma {
  luma: Uint8Array
  width: number
  height: number
}

export interface DetectOptions {
  expectedRadiusPx?: number
  allowStreak?: boolean
  armed?: boolean
  baseline?: FrameLuma | null
  startBox?: { x: number; y: number; w: number; h: number }
  lastDetection?: Point | null
}

export interface PixelFrame {
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

const PROCESS_WIDTH = 240
const LAUNCH_TIMEOUT_MS = 350
const MIN_LAUNCH_FPS = 0.3
const MAX_LAUNCH_FPS = 30

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function processSize(width: number, height: number): { w: number; h: number; scale: number } {
  const scale = PROCESS_WIDTH / Math.max(1, width)
  return {
    w: PROCESS_WIDTH,
    h: Math.max(1, Math.round(height * scale)),
    scale,
  }
}

function readSourceFrame(
  source: CanvasImageSource,
  width: number,
  height: number,
  work: HTMLCanvasElement,
): PixelFrame | null {
  const { w, h } = processSize(width, height)
  work.width = w
  work.height = h
  const ctx = work.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(source, 0, 0, w, h)
  const image = ctx.getImageData(0, 0, w, h)
  return { data: image.data, width: w, height: h }
}

function frameLuma(frame: PixelFrame): Uint8Array {
  const luma = new Uint8Array(frame.width * frame.height)
  for (let i = 0, p = 0; i < frame.data.length; i += 4, p += 1) {
    luma[p] = Math.round(luminance(frame.data[i], frame.data[i + 1], frame.data[i + 2]))
  }
  return luma
}

export function captureBaselineLuma(
  source: CanvasImageSource,
  width: number,
  height: number,
  work: HTMLCanvasElement,
): FrameLuma | null {
  const frame = readSourceFrame(source, width, height, work)
  if (!frame) return null
  return { luma: frameLuma(frame), width: frame.width, height: frame.height }
}

export function detectWhiteBall(
  source: CanvasImageSource,
  width: number,
  height: number,
  work: HTMLCanvasElement,
  expectedOrOptions?: number | DetectOptions,
): BallDetection | null {
  const frame = readSourceFrame(source, width, height, work)
  if (!frame) return null
  const options: DetectOptions =
    typeof expectedOrOptions === 'number'
      ? { expectedRadiusPx: expectedOrOptions }
      : (expectedOrOptions ?? {})
  const { scale } = processSize(width, height)
  const found = detectWhiteBallFromFrame(frame, options, scale)
  if (!found) return null
  return {
    x: found.x / scale,
    y: found.y / scale,
    radius: found.radius / scale,
    score: found.score,
  }
}

export function detectWhiteBallFromFrame(
  frame: PixelFrame,
  options: DetectOptions = {},
  scale = 1,
): BallDetection | null {
  const w = frame.width
  const h = frame.height
  const data = frame.data
  const allowStreak = Boolean(options.allowStreak || options.armed)
  const baseline =
    options.baseline &&
    options.baseline.width === w &&
    options.baseline.height === h
      ? options.baseline.luma
      : null

  let sumL = 0
  const luma = new Uint8Array(w * h)
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const l = luminance(data[i], data[i + 1], data[i + 2])
    luma[p] = Math.round(l)
    if (p % 4 === 0) sumL += l
  }
  const meanL = sumL / Math.max(1, Math.ceil((w * h) / 4))
  const strictThreshold = Math.max(168, meanL + 42)
  const looseThreshold = Math.max(132, meanL + 22)

  const mask = new Uint8Array(w * h)
  const motion = new Uint8Array(w * h)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = y * w + x
      const i = p * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const l = luma[p]
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const chroma = max - min
      const moving = baseline ? Math.abs(l - baseline[p]) >= 16 : false
      if (moving) motion[p] = 1
      const strictWhite = l >= strictThreshold && chroma < 55 && r > 150 && g > 150 && b > 140
      const looseWhite =
        allowStreak &&
        l >= looseThreshold &&
        chroma < 78 &&
        r > 118 &&
        g > 118 &&
        b > 108
      if (strictWhite || (looseWhite && (moving || !baseline))) {
        mask[p] = 1
      }
    }
  }

  const expected = options.expectedRadiusPx ? options.expectedRadiusPx * scale : 0
  const minArea = expected ? Math.max(5, Math.PI * (expected * 0.28) ** 2) : 6
  const maxArea = expected
    ? Math.PI * (expected * (allowStreak ? 4.2 : 2.4)) ** 2
    : allowStreak
      ? 1800
      : 900
  const minAspect = allowStreak ? 0.12 : 0.55
  const maxAspect = allowStreak ? 8 : 1.8
  const minFill = allowStreak ? 0.2 : 0.35

  const startBox = options.startBox
    ? {
        x: options.startBox.x * scale,
        y: options.startBox.y * scale,
        w: options.startBox.w * scale,
        h: options.startBox.h * scale,
      }
    : null
  const last = options.lastDetection
    ? { x: options.lastDetection.x * scale, y: options.lastDetection.y * scale }
    : null

  const visited = new Uint8Array(w * h)
  let best: BallDetection | null = null

  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const start = y * w + x
      if (!mask[start] || visited[start]) continue
      let count = 0
      let motionCount = 0
      let sx = 0
      let sy = 0
      let sxx = 0
      let syy = 0
      let sxy = 0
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
        sxx += cx * cx
        syy += cy * cy
        sxy += cx * cy
        if (motion[idx]) motionCount += 1
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            if (ox === 0 && oy === 0) continue
            const nx = cx + ox
            const ny = cy + oy
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const n = ny * w + nx
            if (visited[n] || !mask[n]) continue
            visited[n] = 1
            stack.push(n)
          }
        }
      }
      if (count < minArea || count > maxArea) continue
      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      const aspect = bw / Math.max(1, bh)
      if (aspect < minAspect || aspect > maxAspect) continue
      const boxFill = count / Math.max(1, bw * bh)
      const mx = sx / count
      const my = sy / count
      const cxx = sxx / count - mx * mx
      const cyy = syy / count - my * my
      const cxy = sxy / count - mx * my
      const trace = cxx + cyy
      const det = cxx * cyy - cxy * cxy
      const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det))
      const axisA = Math.sqrt(Math.max(0.25, trace / 2 + disc)) * 2
      const axisB = Math.sqrt(Math.max(0.25, trace / 2 - disc)) * 2
      const orientedFill = count / Math.max(1, Math.PI * axisA * axisB)
      const fill = allowStreak ? Math.max(boxFill, orientedFill) : boxFill
      if (fill < minFill) continue

      const cx = sx / count
      const cy = sy / count
      const radius = allowStreak ? Math.sqrt(count / Math.PI) : (bw + bh) / 4
      const motionFrac = motionCount / Math.max(1, count)
      let score = count * fill * (expected ? 1 / (1 + Math.abs(radius - expected)) : 1)

      if (options.armed && startBox) {
        const inStart =
          cx >= startBox.x &&
          cx <= startBox.x + startBox.w &&
          cy >= startBox.y &&
          cy <= startBox.y + startBox.h
        const behindStart = cy > startBox.y + startBox.h * 0.72
        const putterSized = expected ? radius > expected * 1.85 : count > 220
        if ((inStart || behindStart) && putterSized && motionFrac > 0.2) continue
        if (behindStart && motionFrac > 0.15) score *= 0.08
        if (inStart && motionFrac < 0.18) score *= 1.15
        if (!inStart && cy < startBox.y + startBox.h * 0.35 && motionFrac > 0.22) {
          score *= 2.8
        }
        if (motionFrac > 0.28) score *= 1.7
      }

      if (last) {
        const dist = Math.hypot(cx - last.x, cy - last.y)
        score *= 1 / (1 + dist / 28)
        if (cy < last.y - 1) score *= 1.25
      }

      if (!best || score > best.score) {
        best = { x: cx, y: cy, radius, score }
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
  exitSamples: TrackPoint[]
  anchor: TrackPoint | null
  lastSeen: number
}

export function createTracker(): LaunchTracker {
  return {
    history: [],
    crossed1: null,
    crossed2: null,
    inStart: false,
    launched: false,
    exitSamples: [],
    anchor: null,
    lastSeen: 0,
  }
}

export function pointInBox(
  p: Point,
  box: { x: number; y: number; w: number; h: number },
): boolean {
  return p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h
}

function resetAttempt(tracker: LaunchTracker): LaunchTracker {
  return {
    ...tracker,
    crossed1: null,
    crossed2: null,
    inStart: false,
    exitSamples: [],
    anchor: null,
  }
}

function puttSamples(tracker: LaunchTracker): TrackPoint[] {
  const samples =
    tracker.exitSamples.length >= 2
      ? [...tracker.exitSamples]
      : tracker.anchor
        ? [tracker.anchor, ...tracker.exitSamples]
        : [...tracker.exitSamples]
  const unique: TrackPoint[] = []
  for (const sample of samples) {
    const prev = unique[unique.length - 1]
    if (prev && prev.t === sample.t && prev.x === sample.x && prev.y === sample.y) continue
    unique.push(sample)
  }
  return unique
}

function estimateLaunch(
  samples: TrackPoint[],
  pxPerFt: number,
): { speedFps: number; angleDeg: number } | null {
  if (samples.length < 2) return null
  const first = samples[0]
  const last = samples[samples.length - 1]
  if (last.y >= first.y - 1) return null

  const t0 = first.t
  let n = 0
  let sumT = 0
  let sumX = 0
  let sumY = 0
  let sumTT = 0
  let sumTX = 0
  let sumTY = 0
  for (const sample of samples) {
    const t = (sample.t - t0) / 1000
    n += 1
    sumT += t
    sumX += sample.x
    sumY += sample.y
    sumTT += t * t
    sumTX += t * sample.x
    sumTY += t * sample.y
  }
  const denom = n * sumTT - sumT * sumT
  let vx: number
  let vy: number
  if (Math.abs(denom) < 1e-9) {
    const dt = Math.max(0.008, (last.t - first.t) / 1000)
    vx = (last.x - first.x) / dt
    vy = (last.y - first.y) / dt
  } else {
    vx = (n * sumTX - sumT * sumX) / denom
    vy = (n * sumTY - sumT * sumY) / denom
  }
  const speedFps = Math.hypot(vx, vy) / Math.max(1, pxPerFt)
  const angleDeg = (Math.atan2(vx, Math.max(1, -vy)) * 180) / Math.PI
  if (!(speedFps >= MIN_LAUNCH_FPS && speedFps <= MAX_LAUNCH_FPS)) return null
  return {
    speedFps,
    angleDeg: Math.max(-18, Math.min(18, angleDeg)),
  }
}

function launchFromTracker(
  tracker: LaunchTracker,
  gate: GateConfig,
): { speedFps: number; angleDeg: number } | null {
  const samples = puttSamples(tracker)
  const estimated = estimateLaunch(samples, gate.pxPerFt)
  if (estimated) return estimated
  if (tracker.crossed1 && tracker.crossed2) {
    return estimateLaunch([tracker.crossed1, tracker.crossed2], gate.pxPerFt)
  }
  return null
}

function recoverOrLaunch(
  tracker: LaunchTracker,
  now: number,
  gate: GateConfig,
): { tracker: LaunchTracker; launch: { speedFps: number; angleDeg: number } | null } {
  if (tracker.launched) return { tracker, launch: null }
  const armedExit =
    tracker.inStart && (tracker.crossed1 != null || tracker.exitSamples.length > 0)
  if (!armedExit || tracker.lastSeen <= 0) return { tracker, launch: null }
  if (now - tracker.lastSeen <= LAUNCH_TIMEOUT_MS) return { tracker, launch: null }

  const samples = puttSamples(tracker)
  const upward = samples.filter((sample, index) => index === 0 || sample.y < samples[0].y)
  if (upward.length >= 2) {
    const launch = launchFromTracker(tracker, gate)
    if (launch) {
      return { tracker: { ...tracker, launched: true }, launch }
    }
  }
  return { tracker: resetAttempt(tracker), launch: null }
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
    exitSamples: tracker.exitSamples.slice(-20),
  }

  if (next.launched) {
    return { tracker: next, launch: null }
  }

  if (!detection) {
    return recoverOrLaunch(next, now, gate)
  }

  const sample: TrackPoint = {
    x: detection.x,
    y: detection.y,
    t: now,
    radius: detection.radius,
  }
  next.history.push(sample)
  next.lastSeen = now

  const inBox = pointInBox(detection, gate.startBox)
  if (inBox) {
    next.inStart = true
    next.anchor = sample
    if (next.exitSamples.length > 0 || next.crossed1 || next.crossed2) {
      next.crossed1 = null
      next.crossed2 = null
      next.exitSamples = []
    }
  }

  const prev = next.history.length > 1 ? next.history[next.history.length - 2] : next.anchor
  const leftStart = next.inStart && !inBox
  const movingUp = Boolean(prev && sample.y < prev.y - 0.6)
  if (leftStart && (movingUp || next.exitSamples.length > 0)) {
    next.exitSamples.push(sample)
  }

  if (prev && next.inStart) {
    if (!next.crossed1 && prev.y >= gate.gateY1 && sample.y < gate.gateY1) {
      next.crossed1 = interpolateCross(prev, sample, gate.gateY1)
    }
    if (!next.crossed2 && prev.y >= gate.gateY2 && sample.y < gate.gateY2) {
      next.crossed2 = interpolateCross(prev, sample, gate.gateY2)
      if (!next.crossed1 && prev.y >= gate.gateY1) {
        next.crossed1 = interpolateCross(prev, sample, gate.gateY1)
      }
    }
  }

  const crossedBoth = Boolean(next.crossed1 && next.crossed2)
  const pastFarGate = leftStart && sample.y < gate.gateY2 && puttSamples(next).length >= 2
  if ((crossedBoth || pastFarGate) && !next.launched) {
    const launch = launchFromTracker(next, gate)
    if (launch) {
      next.launched = true
      return { tracker: next, launch }
    }
  }

  return recoverOrLaunch(next, now, gate)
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

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.max(min, Math.min(max, value))
}

export function defaultGate(width: number, height: number, pxPerFt: number): GateConfig {
  const maxBoxW = Math.max(36, width * 0.46)
  const maxBoxH = Math.max(36, height * 0.22)
  const boxW = clamp(Math.max(48, pxPerFt * 0.45), 36, maxBoxW)
  const boxH = clamp(Math.max(48, pxPerFt * 0.45), 36, maxBoxH)
  const margin = Math.max(4, height * 0.02)
  let startY = height * 0.73
  startY = clamp(startY, height * 0.68, height - boxH - margin)
  if (startY + boxH > height - margin) {
    startY = Math.max(margin, height - boxH - margin)
  }
  const startBox = {
    x: clamp(width / 2 - boxW / 2, margin, Math.max(margin, width - boxW - margin)),
    y: startY,
    w: boxW,
    h: boxH,
  }

  const gateY1Min = height * 0.44
  const gateY1Max = startBox.y - 18
  const rawGateY1 = startBox.y - Math.max(16, pxPerFt * 0.2)
  const gateY1 =
    gateY1Max <= gateY1Min
      ? Math.max(height * 0.28, gateY1Max)
      : clamp(rawGateY1, gateY1Min, gateY1Max)

  const minGap = Math.max(24, height * 0.18)
  const gateY2Min = height * 0.14
  const gateY2Max = gateY1 - minGap
  const rawGateY2 = gateY1 - Math.max(18, pxPerFt * 0.5)
  let gateY2 =
    gateY2Max <= gateY2Min
      ? Math.max(height * 0.08, Math.min(gateY2Min, gateY1 - 24))
      : clamp(rawGateY2, gateY2Min, gateY2Max)
  if (gateY2 >= gateY1) gateY2 = Math.max(height * 0.08, gateY1 - 24)

  return {
    startBox,
    gateY1,
    gateY2,
    pxPerFt,
    targetX: width / 2,
  }
}
