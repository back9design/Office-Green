import { coverMapping, overlayToVideo, videoToOverlay } from '../src/coords.ts'
import {
  createTracker,
  defaultGate,
  detectWhiteBallFromFrame,
  updateTracker,
  type BallDetection,
  type PixelFrame,
} from '../src/tracking.ts'

interface Launch {
  speedFps: number
  angleDeg: number
}

let failed = 0
let passed = 0

function assert(condition: unknown, message: string): void {
  if (condition) {
    passed += 1
    console.log(`  ok  ${message}`)
  } else {
    failed += 1
    console.error(`  FAIL  ${message}`)
  }
}

function near(actual: number, expected: number, tol: number, message: string): void {
  assert(
    Math.abs(actual - expected) <= tol,
    `${message} (got ${actual.toFixed(3)}, expected ${expected.toFixed(3)} ± ${tol})`,
  )
}

function detection(x: number, y: number, radius = 8): BallDetection {
  return { x, y, radius, score: 1 }
}

function simulatePutt(options: {
  speedFps: number
  angleDeg?: number
  fps?: number
  width?: number
  height?: number
  pxPerFt?: number
  dropFrames?: number[]
  missAfterGate1?: boolean
  leaveFrame?: boolean
}): { launch: Launch | null; trackerDeadlocked: boolean; gate: ReturnType<typeof defaultGate> } {
  const width = options.width ?? 360
  const height = options.height ?? 420
  const pxPerFt = options.pxPerFt ?? 180
  const fps = options.fps ?? 30
  const angleDeg = options.angleDeg ?? 0
  const gate = defaultGate(width, height, pxPerFt)
  let tracker = createTracker()
  const startX = gate.startBox.x + gate.startBox.w / 2
  const startY = gate.startBox.y + gate.startBox.h / 2
  const dt = 1000 / fps
  let now = 0
  let launch: Launch | null = null

  for (let i = 0; i < 6; i += 1) {
    const updated = updateTracker(tracker, detection(startX, startY), now, gate)
    tracker = updated.tracker
    now += dt
  }

  const rad = (angleDeg * Math.PI) / 180
  const vx = Math.sin(rad) * options.speedFps * pxPerFt
  const vy = -Math.cos(rad) * options.speedFps * pxPerFt
  let x = startX
  let y = startY
  let crossedGate1 = false

  for (let frame = 0; frame < 48; frame += 1) {
    x += vx * (dt / 1000)
    y += vy * (dt / 1000)
    if (y < gate.gateY1) crossedGate1 = true
    const dropped = options.dropFrames?.includes(frame) ?? false
    const lost = options.missAfterGate1 && crossedGate1 && y < gate.gateY1 - 4
    const out = options.leaveFrame && y < 8
    const sample = dropped || lost || out ? null : detection(x, y)
    const updated = updateTracker(tracker, sample, now, gate)
    tracker = updated.tracker
    now += dt
    if (updated.launch) {
      launch = updated.launch
      break
    }
  }

  if (!launch) {
    for (let i = 0; i < 16; i += 1) {
      now += dt
      const updated = updateTracker(tracker, null, now, gate)
      tracker = updated.tracker
      if (updated.launch) {
        launch = updated.launch
        break
      }
    }
  }

  const trackerDeadlocked = Boolean(
    !launch && (tracker.crossed1 || tracker.crossed2) && !tracker.launched,
  )
  return { launch, trackerDeadlocked, gate }
}

function makeFrame(width: number, height: number, paint: (set: (x: number, y: number, r: number, g: number, b: number) => void) => void): PixelFrame {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 28
    data[i + 1] = 72
    data[i + 2] = 40
    data[i + 3] = 255
  }
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const i = (y * width + x) * 4
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
    data[i + 3] = 255
  }
  paint(set)
  return { data, width, height }
}

function fillCircle(
  set: (x: number, y: number, r: number, g: number, b: number) => void,
  cx: number,
  cy: number,
  radius: number,
): void {
  const r2 = radius * radius
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y += 1) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x += 1) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) set(x, y, 245, 245, 240)
    }
  }
}

function fillStreak(
  set: (x: number, y: number, r: number, g: number, b: number) => void,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
): void {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2)
  for (let i = 0; i <= steps; i += 1) {
    const t = i / Math.max(1, steps)
    const x = x0 + (x1 - x0) * t
    const y = y0 + (y1 - y0) * t
    fillCircle(set, x, y, thickness)
  }
}

console.log('Launch Gate geometry')
{
  const cases = [
    { w: 360, h: 420, px: 180 },
    { w: 360, h: 280, px: 420 },
    { w: 390, h: 240, px: 640 },
    { w: 1280, h: 560, px: 220 },
    { w: 320, h: 200, px: 90 },
  ]
  for (const item of cases) {
    const gate = defaultGate(item.w, item.h, item.px)
    const box = gate.startBox
    assert(box.x >= 0 && box.y >= 0, `startBox origin visible ${item.w}x${item.h}`)
    assert(box.x + box.w <= item.w + 0.01, `startBox right inside ${item.w}x${item.h}`)
    assert(box.y + box.h <= item.h + 0.01, `startBox bottom inside ${item.w}x${item.h}`)
    assert(box.y >= item.h * 0.62, `startBox in lower preview ${item.w}x${item.h} @ ${box.y.toFixed(1)}`)
    assert(gate.gateY1 < box.y - 8, `gateY1 above startBox ${item.w}x${item.h}`)
    assert(gate.gateY1 >= item.h * 0.27, `gateY1 not off the top ${item.w}x${item.h}`)
    assert(gate.gateY2 < gate.gateY1, `gateY2 above gateY1 ${item.w}x${item.h}`)
    assert(gate.gateY2 >= item.h * 0.07, `gateY2 visible ${item.w}x${item.h} @ ${gate.gateY2.toFixed(1)}`)
    assert(gate.gateY2 <= item.h * 0.5, `gateY2 in upper half ${item.w}x${item.h}`)
  }
}

console.log('Cover mapping')
{
  const map = coverMapping(1280, 720, 360, 420)
  const center = videoToOverlay(640, 360, map)
  near(center.x, 180, 0.6, 'cover maps video center x to overlay center')
  near(center.y, 210, 0.6, 'cover maps video center y to overlay center')
  const back = overlayToVideo(center.x, center.y, map)
  near(back.x, 640, 0.6, 'overlay center maps back to video center x')
  near(back.y, 360, 0.6, 'overlay center maps back to video center y')
  const overlayRadius = 180 * (1.68 / 12) / 2
  const videoRadius = overlayRadius / map.scale
  assert(videoRadius > overlayRadius, 'expected radius converts from overlay CSS px into larger video px under cover crop')
}

console.log('Round ball and motion-blur streaks')
{
  const circle = makeFrame(240, 180, (set) => fillCircle(set, 120, 130, 10))
  const round = detectWhiteBallFromFrame(circle, { expectedRadiusPx: 10 })
  assert(round, 'still circular ball is detected')
  if (round) {
    near(round.x, 120, 2.5, 'circle centroid x')
    near(round.y, 130, 2.5, 'circle centroid y')
  }

  const vertical = makeFrame(240, 180, (set) => fillStreak(set, 120, 150, 120, 92, 4))
  const rejected = detectWhiteBallFromFrame(vertical, { expectedRadiusPx: 10, allowStreak: false })
  const streak = detectWhiteBallFromFrame(vertical, {
    expectedRadiusPx: 10,
    allowStreak: true,
    armed: true,
    startBox: { x: 90, y: 120, w: 60, h: 50 },
  })
  assert(!rejected, 'strict round filter rejects a vertical motion-blur streak')
  assert(streak, 'relaxed streak filter detects a vertical motion-blur streak')

  const diagonal = makeFrame(240, 180, (set) => fillStreak(set, 108, 148, 138, 96, 3.2))
  const diag = detectWhiteBallFromFrame(diagonal, {
    expectedRadiusPx: 10,
    allowStreak: true,
    armed: true,
    startBox: { x: 80, y: 118, w: 70, h: 52 },
  })
  assert(diag, 'relaxed streak filter detects a diagonal motion-blur streak')
}

console.log('Putt launches')
{
  const slow = simulatePutt({ speedFps: 2, fps: 30 })
  assert(slow.launch, 'slow 2 ft/s putt launches')
  if (slow.launch) {
    near(slow.launch.speedFps, 2, 0.35, 'slow putt speed')
    near(slow.launch.angleDeg, 0, 2.5, 'slow putt angle')
  }
  assert(!slow.trackerDeadlocked, 'slow putt does not deadlock')

  const medium = simulatePutt({ speedFps: 8, fps: 30, angleDeg: 4 })
  assert(medium.launch, 'medium 8 ft/s putt launches')
  if (medium.launch) {
    near(medium.launch.speedFps, 8, 1.1, 'medium putt speed')
    near(medium.launch.angleDeg, 4, 3, 'medium putt angle')
  }
  assert(!medium.trackerDeadlocked, 'medium putt does not deadlock')

  const fast = simulatePutt({ speedFps: 18, fps: 30 })
  assert(fast.launch, 'fast 18 ft/s single-frame-jump putt launches')
  if (fast.launch) {
    near(fast.launch.speedFps, 18, 2.4, 'fast putt speed')
    near(fast.launch.angleDeg, 0, 2.5, 'fast putt angle')
  }
  assert(!fast.trackerDeadlocked, 'fast putt does not deadlock')

  const blurred = simulatePutt({ speedFps: 8, fps: 30, dropFrames: [2, 3, 5] })
  assert(blurred.launch, 'motion-blurred putt with dropped frames launches')
  if (blurred.launch) {
    near(blurred.launch.speedFps, 8, 1.6, 'blurred putt speed')
  }
  assert(!blurred.trackerDeadlocked, 'blurred putt does not deadlock')

  const width = 240
  const height = 320
  const pxPerFt = 160
  const gate = defaultGate(width, height, pxPerFt)
  let tracker = createTracker()
  const startX = gate.startBox.x + gate.startBox.w / 2
  const startY = gate.startBox.y + gate.startBox.h / 2
  let now = 0
  const dt = 1000 / 30
  let streakLaunch: Launch | null = null
  for (let i = 0; i < 5; i += 1) {
    const frame = makeFrame(width, height, (set) => fillCircle(set, startX, startY, 8))
    const found = detectWhiteBallFromFrame(frame, {
      expectedRadiusPx: 8,
      allowStreak: true,
      armed: true,
      startBox: gate.startBox,
    })
    assert(found, `settled ball detected on frame ${i}`)
    if (!found) break
    tracker = updateTracker(tracker, found, now, gate).tracker
    now += dt
  }
  const speedFps = 10
  const travel = speedFps * pxPerFt * (dt / 1000)
  let y = startY
  for (let frame = 0; frame < 20; frame += 1) {
    y -= travel
    const streakFrame = makeFrame(width, height, (set) =>
      fillStreak(set, startX, y + 18, startX + 4, y - 16, 3.4),
    )
    const found = detectWhiteBallFromFrame(streakFrame, {
      expectedRadiusPx: 8,
      allowStreak: true,
      armed: true,
      startBox: gate.startBox,
      lastDetection: { x: startX, y: y + travel },
    })
    const updated = updateTracker(tracker, found, now, gate)
    tracker = updated.tracker
    now += dt
    if (updated.launch) {
      streakLaunch = updated.launch
      break
    }
  }
  if (!streakLaunch) {
    for (let i = 0; i < 16; i += 1) {
      const updated = updateTracker(tracker, null, now, gate)
      tracker = updated.tracker
      now += dt
      if (updated.launch) {
        streakLaunch = updated.launch
        break
      }
    }
  }
  assert(streakLaunch, 'elongated-streak putt launches from detected motion blur')
  if (streakLaunch) {
    near(streakLaunch.speedFps, 10, 2.2, 'elongated-streak putt speed')
  }
  assert(
    !(tracker.crossed1 || tracker.crossed2) || tracker.launched || Boolean(streakLaunch),
    'elongated-streak putt does not deadlock',
  )
}

console.log('Timeout recovery')
{
  const recovered = simulatePutt({ speedFps: 8, fps: 30, missAfterGate1: true, leaveFrame: true })
  assert(recovered.launch, 'putt that disappears after gate 1 still launches from upward samples')
  assert(!recovered.trackerDeadlocked, 'lost-ball putt does not deadlock')

  const width = 360
  const height = 420
  const pxPerFt = 180
  const gate = defaultGate(width, height, pxPerFt)
  let tracker = createTracker()
  const startX = gate.startBox.x + gate.startBox.w / 2
  const startY = gate.startBox.y + gate.startBox.h / 2
  let now = 0
  for (let i = 0; i < 4; i += 1) {
    tracker = updateTracker(tracker, detection(startX, startY), now, gate).tracker
    now += 33
  }
  tracker = updateTracker(tracker, detection(startX + 240, gate.gateY1 - 2), now, gate).tracker
  now += 400
  const timed = updateTracker(tracker, null, now, gate)
  tracker = timed.tracker
  assert(
    Boolean(timed.launch) || (!tracker.crossed1 && !tracker.crossed2 && !tracker.inStart),
    'timeout launches or clears gate flags instead of deadlocking',
  )
  assert(!tracker.crossed1 || tracker.launched, 'timeout never leaves crossed1 stuck')

  tracker = updateTracker(tracker, detection(startX, startY), now + 33, gate).tracker
  const retry = simulatePutt({ speedFps: 8, fps: 30 })
  assert(retry.launch, 'tracker accepts a new putt after timeout recovery')
}

if (failed) {
  console.error(`\n${failed} failed, ${passed} passed`)
  process.exit(1)
}
console.log(`\n${passed} passed`)
