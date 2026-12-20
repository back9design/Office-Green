import {
  BALL_RADIUS_FT,
  GRAVITY,
  HOLE_RADIUS_FT,
  STIMP_RELEASE_FPS,
} from './constants'
import type { BallState, GreenSettings, LaunchSample } from './types'

export function stimpDecel(stimp: number): number {
  const s = Math.min(13, Math.max(8, stimp))
  return (STIMP_RELEASE_FPS * STIMP_RELEASE_FPS) / (2 * s)
}

export function slopeAccel(green: GreenSettings): { ax: number; ay: number } {
  const breakSign = green.breakDir === 'ltr' ? 1 : green.breakDir === 'rtl' ? -1 : 0
  const gradeSign = green.slopeDir === 'downhill' ? 1 : green.slopeDir === 'uphill' ? -1 : 0
  return {
    ax: GRAVITY * (green.breakPct / 100) * breakSign,
    ay: GRAVITY * (green.gradePct / 100) * gradeSign,
  }
}

export function suggestedSpeed(distanceFt: number, green: GreenSettings): number {
  const a = stimpDecel(green.stimp)
  const { ay } = slopeAccel(green)
  const arrive = 1.6
  const effective = Math.max(0.35, a - ay)
  return Math.sqrt(arrive * arrive + 2 * effective * distanceFt)
}

export function launchVelocity(sample: LaunchSample): { vx: number; vy: number } {
  const rad = (sample.angleDeg * Math.PI) / 180
  return {
    vx: sample.speedFps * Math.sin(rad),
    vy: sample.speedFps * Math.cos(rad),
  }
}

export function createBall(): BallState {
  return { x: 0, y: 0, vx: 0, vy: 0, phase: 'ready' }
}

function speedOf(ball: BallState): number {
  return Math.hypot(ball.vx, ball.vy)
}

function holeDistance(ball: BallState, holeY: number): number {
  return Math.hypot(ball.x, ball.y - holeY)
}

export function stepBall(
  ball: BallState,
  holeY: number,
  green: GreenSettings,
  dt: number,
): BallState {
  if (ball.phase !== 'rolling' && ball.phase !== 'lipout') {
    return ball
  }

  const next: BallState = { ...ball }
  const { ax, ay } = slopeAccel(green)
  const decel = stimpDecel(green.stimp)
  let speed = speedOf(next)

  next.vx += ax * dt
  next.vy += ay * dt
  speed = speedOf(next)

  if (speed > 0.02) {
    const fx = (-decel * next.vx) / speed
    const fy = (-decel * next.vy) / speed
    next.vx += fx * dt
    next.vy += fy * dt
  }

  if (speedOf(next) < 0.08) {
    const slopeMag = Math.hypot(ax, ay)
    if (slopeMag <= decel + 0.05) {
      next.vx = 0
      next.vy = 0
    }
  }

  next.x += next.vx * dt
  next.y += next.vy * dt

  const dist = holeDistance(next, holeY)
  const spd = speedOf(next)
  const captureR = HOLE_RADIUS_FT - BALL_RADIUS_FT * 0.15
  const lipR = HOLE_RADIUS_FT + BALL_RADIUS_FT * 0.55

  if (dist <= captureR) {
    const centered = dist < HOLE_RADIUS_FT * 0.45
    const maxDrop = centered ? 5.4 : 3.6
    if (spd <= maxDrop) {
      next.vx = 0
      next.vy = 0
      next.x = 0
      next.y = holeY
      next.phase = 'holed'
      return next
    }
    const nx = dist > 0.0001 ? next.x / dist : 0
    const ny = dist > 0.0001 ? (next.y - holeY) / dist : 1
    next.x = nx * (HOLE_RADIUS_FT + BALL_RADIUS_FT)
    next.y = holeY + ny * (HOLE_RADIUS_FT + BALL_RADIUS_FT)
    next.vx = nx * Math.max(1.4, spd * 0.35) + next.vx * 0.15
    next.vy = ny * Math.max(1.4, spd * 0.35) + next.vy * 0.15
    next.phase = 'lipout'
    return next
  }

  if (dist <= lipR && spd > 0.4) {
    const nx = dist > 0.0001 ? next.x / dist : 0
    const ny = dist > 0.0001 ? (next.y - holeY) / dist : 1
    const closing = next.vx * nx + next.vy * ny
    if (closing < 0 && dist < HOLE_RADIUS_FT + BALL_RADIUS_FT * 0.2) {
      next.vx -= 1.6 * closing * nx
      next.vy -= 1.6 * closing * ny
      next.phase = 'lipout'
    }
  }

  if (spd < 0.06 && Math.hypot(ax, ay) <= decel + 0.05) {
    next.vx = 0
    next.vy = 0
    next.phase = ball.phase === 'lipout' ? 'lipout' : 'stopped'
  }

  return next
}

export function resultLabel(ball: BallState, holeY: number, drillLag: boolean): string {
  if (ball.phase === 'holed') return 'Holed'
  const dist = holeDistance(ball, holeY)
  if (drillLag && dist <= 3) return `Lag zone · ${dist.toFixed(1)} ft`
  if (ball.phase === 'lipout') return `Lip out · ${dist.toFixed(1)} ft`
  if (dist < 0.4) return `Tap-in · ${dist.toFixed(1)} ft`
  return `Miss · ${dist.toFixed(1)} ft`
}

export function isSuccess(ball: BallState, holeY: number, drillLag: boolean): boolean {
  if (ball.phase === 'holed') return true
  if (drillLag && holeDistance(ball, holeY) <= 3) return true
  return false
}
