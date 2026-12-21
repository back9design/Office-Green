import { BALL_RADIUS_FT, HOLE_RADIUS_FT } from './constants'
import type { BallState, GreenSettings, ViewMode } from './types'

export interface RenderInput {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  view: ViewMode
  ball: BallState
  holeY: number
  green: GreenSettings
  trail: { x: number; y: number }[]
  aimDeg: number
  time: number
  startX: number
  startY: number
}

function greenColors(stripe: boolean): string {
  return stripe ? '#2f8a4c' : '#267a42'
}

function drawSky(ctx: CanvasRenderingContext2D, w: number, horizon: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizon)
  sky.addColorStop(0, '#8eb7d4')
  sky.addColorStop(1, '#d7e6c8')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, horizon)
}

export function renderGreen(input: RenderInput): void {
  if (input.view === '2d') {
    renderTopDown(input)
  } else {
    renderBehind(input)
  }
}

function worldBounds(holeY: number, startY: number) {
  const minY = Math.min(-1.2, startY - 1.4)
  const maxY = holeY + 3.2
  const spanY = maxY - minY
  const spanX = Math.max(6, holeY * 0.45)
  return { minY, maxY, spanY, spanX }
}

function renderTopDown(input: RenderInput): void {
  const { ctx, width: w, height: h, ball, holeY, green, trail, aimDeg, time, startX, startY } =
    input
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#143322'
  ctx.fillRect(0, 0, w, h)

  const { minY, spanY, spanX } = worldBounds(holeY, startY)
  const scale = Math.min(w / (spanX * 2), h / spanY) * 0.92
  const originX = w / 2
  const originY = h * 0.92

  const toScreen = (x: number, y: number) => ({
    x: originX + x * scale,
    y: originY - (y - minY) * scale,
  })

  const stripeH = Math.max(10, scale * 1.4)
  for (let y = 0; y < h; y += stripeH) {
    ctx.fillStyle = greenColors(Math.floor(y / stripeH) % 2 === 0)
    ctx.fillRect(0, y, w, stripeH)
  }

  ctx.save()
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'
  ctx.lineWidth = 1
  for (let ft = 0; ft <= Math.ceil(holeY); ft += 1) {
    const p = toScreen(0, ft)
    ctx.beginPath()
    ctx.moveTo(originX - spanX * scale, p.y)
    ctx.lineTo(originX + spanX * scale, p.y)
    ctx.stroke()
  }
  ctx.restore()

  drawBreakBeads2d(ctx, toScreen, holeY, green, time, spanX)

  if (trail.length > 1) {
    ctx.strokeStyle = 'rgba(244,239,228,0.7)'
    ctx.lineWidth = 2
    ctx.beginPath()
    trail.forEach((pt, i) => {
      const s = toScreen(pt.x, pt.y)
      if (i === 0) ctx.moveTo(s.x, s.y)
      else ctx.lineTo(s.x, s.y)
    })
    ctx.stroke()
  }

  const hole = toScreen(0, holeY)
  ctx.fillStyle = '#0b1a10'
  ctx.beginPath()
  ctx.arc(hole.x, hole.y, Math.max(10, HOLE_RADIUS_FT * scale * 1.5), 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#d4b46a'
  ctx.lineWidth = 2
  ctx.stroke()

  drawFlag(ctx, hole.x, hole.y - 4, Math.max(36, scale * 1.8), time, 1)

  const start = toScreen(startX, startY)
  const aimRad = (aimDeg * Math.PI) / 180
  ctx.strokeStyle = 'rgba(244,239,228,0.55)'
  ctx.setLineDash([6, 6])
  ctx.beginPath()
  ctx.moveTo(start.x, start.y)
  ctx.lineTo(start.x + Math.sin(aimRad) * scale * 4, start.y - Math.cos(aimRad) * scale * 4)
  ctx.stroke()
  ctx.setLineDash([])

  const bp = toScreen(ball.x, ball.y)
  drawBall(ctx, bp.x, bp.y, Math.max(9, BALL_RADIUS_FT * scale * 2.1))
}

function renderBehind(input: RenderInput): void {
  const { ctx, width: w, height: h, ball, holeY, green, trail, aimDeg, time, startX, startY } =
    input
  ctx.clearRect(0, 0, w, h)

  const short = holeY <= 4
  const horizon = h * (short ? 0.2 : 0.26)
  drawSky(ctx, w, horizon)

  const camBack = short ? 0.72 : 1.28
  const camHeight = short ? 0.38 : 0.58
  const fov = short ? h * 1.42 : h * 1.08
  const camY = startY - camBack

  const project = (x: number, y: number, z = 0) => {
    const depth = Math.max(0.18, y - camY)
    const scale = fov / depth
    return {
      x: w / 2 + (x - startX * 0.15) * scale,
      y: horizon + (camHeight - z) * scale,
      scale,
    }
  }

  const farY = holeY + 8
  const nearY = camY + 0.25
  const leftNear = project(-7, nearY)
  const rightNear = project(7, nearY)
  const leftFar = project(-7, farY)
  const rightFar = project(7, farY)

  ctx.fillStyle = '#1d5c34'
  ctx.beginPath()
  ctx.moveTo(leftNear.x, leftNear.y)
  ctx.lineTo(rightNear.x, rightNear.y)
  ctx.lineTo(rightFar.x, Math.max(horizon, rightFar.y))
  ctx.lineTo(leftFar.x, Math.max(horizon, leftFar.y))
  ctx.closePath()
  ctx.fill()

  const stripes = 18
  for (let i = 0; i < stripes; i += 1) {
    const y0 = nearY + ((farY - nearY) * i) / stripes
    const y1 = nearY + ((farY - nearY) * (i + 1)) / stripes
    const a = project(-7, y0)
    const b = project(7, y0)
    const c = project(7, y1)
    const d = project(-7, y1)
    ctx.fillStyle = greenColors(i % 2 === 0)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.lineTo(c.x, c.y)
    ctx.lineTo(d.x, d.y)
    ctx.closePath()
    ctx.fill()
  }

  drawBreakBeads3d(ctx, project, holeY, green, time)

  if (trail.length > 1) {
    ctx.strokeStyle = 'rgba(244,239,228,0.65)'
    ctx.lineWidth = 2
    ctx.beginPath()
    trail.forEach((pt, i) => {
      const s = project(pt.x, pt.y)
      if (i === 0) ctx.moveTo(s.x, s.y)
      else ctx.lineTo(s.x, s.y)
    })
    ctx.stroke()
  }

  const hole = project(0, holeY)
  ctx.fillStyle = '#0b1a10'
  ctx.beginPath()
  ctx.ellipse(
    hole.x,
    hole.y,
    Math.max(4, HOLE_RADIUS_FT * hole.scale),
    Math.max(2, HOLE_RADIUS_FT * hole.scale * 0.38),
    0,
    0,
    Math.PI * 2,
  )
  ctx.fill()

  drawFlag(ctx, hole.x, hole.y, Math.max(52, hole.scale * 2.6), time, Math.max(0.7, hole.scale / 70))

  const start = project(startX, startY)
  const aimRad = (aimDeg * Math.PI) / 180
  const aimEnd = project(startX + Math.sin(aimRad) * 3.2, startY + Math.cos(aimRad) * 3.2)
  ctx.strokeStyle = 'rgba(244,239,228,0.5)'
  ctx.setLineDash([5, 5])
  ctx.beginPath()
  ctx.moveTo(start.x, start.y)
  ctx.lineTo(aimEnd.x, aimEnd.y)
  ctx.stroke()
  ctx.setLineDash([])

  const bp = project(ball.x, ball.y, ball.phase === 'holed' ? -0.04 : 0)
  const radius = Math.max(4, BALL_RADIUS_FT * bp.scale)
  ctx.fillStyle = 'rgba(0,0,0,0.25)'
  ctx.beginPath()
  ctx.ellipse(bp.x, bp.y + radius * 0.35, radius * 1.1, radius * 0.4, 0, 0, Math.PI * 2)
  ctx.fill()
  drawBall(ctx, bp.x, bp.y, radius)
}

function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(1, '#d9d3c4')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(40,40,40,0.25)'
  ctx.stroke()
}

function drawFlag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number,
  time: number,
  scale: number,
): void {
  ctx.strokeStyle = '#f4efe4'
  ctx.lineWidth = Math.max(1.5, 2 * scale)
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x, y - height)
  ctx.stroke()
  const wave = Math.sin(time * 4) * 4 * Math.max(0.6, scale)
  ctx.fillStyle = '#d4b46a'
  ctx.beginPath()
  ctx.moveTo(x, y - height)
  ctx.quadraticCurveTo(x + 12 * scale + wave, y - height + 6, x + 18 * scale, y - height + 10)
  ctx.lineTo(x, y - height + 16)
  ctx.closePath()
  ctx.fill()
}

function drawBreakBeads2d(
  ctx: CanvasRenderingContext2D,
  toScreen: (x: number, y: number) => { x: number; y: number },
  holeY: number,
  green: GreenSettings,
  time: number,
  spanX: number,
): void {
  const dir = green.breakDir === 'ltr' ? 1 : green.breakDir === 'rtl' ? -1 : 0
  const grade = green.slopeDir === 'downhill' ? 1 : green.slopeDir === 'uphill' ? -1 : 0
  ctx.fillStyle = 'rgba(244,239,228,0.55)'
  for (let i = 0; i < 14; i += 1) {
    const t = (time * 0.25 + i / 14) % 1
    const x = dir === 0 ? ((i % 5) - 2) * (spanX / 6) : -dir * spanX * 0.4 + dir * t * spanX * 0.8
    const y = grade === 0 ? t * holeY : (grade > 0 ? t : 1 - t) * holeY
    const p = toScreen(x, y)
    ctx.beginPath()
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawBreakBeads3d(
  ctx: CanvasRenderingContext2D,
  project: (x: number, y: number, z?: number) => { x: number; y: number; scale: number },
  holeY: number,
  green: GreenSettings,
  time: number,
): void {
  const dir = green.breakDir === 'ltr' ? 1 : green.breakDir === 'rtl' ? -1 : 0
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  for (let i = 0; i < 16; i += 1) {
    const t = (time * 0.22 + i / 16) % 1
    const y = t * (holeY + 1)
    const x = dir === 0 ? Math.sin(i) * 0.8 : -dir * 1.6 + dir * t * 3.2
    const p = project(x, y, 0.01)
    ctx.beginPath()
    ctx.arc(p.x, p.y, Math.max(1.4, p.scale * 0.03), 0, Math.PI * 2)
    ctx.fill()
  }
}

export function drawCameraOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: {
    handles?: { x: number; y: number }[]
    kind?: 'rect' | 'circle' | 'line'
    startBox?: { x: number; y: number; w: number; h: number }
    gateY1?: number
    gateY2?: number
    ball?: { x: number; y: number; radius: number } | null
    trail?: { x: number; y: number }[]
    message?: string
  },
): void {
  ctx.clearRect(0, 0, width, height)
  if (options.handles && options.kind) {
    ctx.strokeStyle = '#d4b46a'
    ctx.fillStyle = '#d4b46a'
    ctx.lineWidth = 2
    const hs = options.handles
    if (options.kind === 'rect' && hs.length >= 4) {
      ctx.beginPath()
      ctx.moveTo(hs[0].x, hs[0].y)
      for (let i = 1; i < 4; i += 1) ctx.lineTo(hs[i].x, hs[i].y)
      ctx.closePath()
      ctx.stroke()
    } else if (options.kind === 'circle' && hs.length >= 2) {
      const r = Math.hypot(hs[1].x - hs[0].x, hs[1].y - hs[0].y)
      ctx.beginPath()
      ctx.arc(hs[0].x, hs[0].y, r, 0, Math.PI * 2)
      ctx.stroke()
    } else if (options.kind === 'line' && hs.length >= 2) {
      ctx.beginPath()
      ctx.moveTo(hs[0].x, hs[0].y)
      ctx.lineTo(hs[1].x, hs[1].y)
      ctx.stroke()
    }
    hs.forEach((h) => {
      ctx.beginPath()
      ctx.arc(h.x, h.y, 10, 0, Math.PI * 2)
      ctx.fill()
    })
  }

  if (options.startBox) {
    const b = options.startBox
    ctx.strokeStyle = '#f4efe4'
    ctx.lineWidth = 2
    ctx.strokeRect(b.x, b.y, b.w, b.h)
    ctx.fillStyle = 'rgba(244,239,228,0.9)'
    ctx.font = '600 13px sans-serif'
    ctx.fillText('Start Box', b.x, b.y - 8)
  }

  if (options.gateY1 != null && options.gateY2 != null) {
    ctx.strokeStyle = '#7CFFB2'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(16, options.gateY1)
    ctx.lineTo(width - 16, options.gateY1)
    ctx.moveTo(16, options.gateY2)
    ctx.lineTo(width - 16, options.gateY2)
    ctx.stroke()
    ctx.fillStyle = '#7CFFB2'
    ctx.font = '600 13px sans-serif'
    ctx.fillText('Launch Gate', 20, options.gateY2 - 8)
  }

  if (options.trail && options.trail.length > 1) {
    ctx.strokeStyle = 'rgba(124,255,178,0.9)'
    ctx.lineWidth = 2
    ctx.beginPath()
    options.trail.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y)
      else ctx.lineTo(pt.x, pt.y)
    })
    ctx.stroke()
    ctx.fillStyle = 'rgba(124,255,178,0.85)'
    options.trail.forEach((pt) => {
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, 2.4, 0, Math.PI * 2)
      ctx.fill()
    })
  }

  if (options.ball) {
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(options.ball.x, options.ball.y, options.ball.radius + 4, 0, Math.PI * 2)
    ctx.stroke()
  }

  if (options.message) {
    ctx.fillStyle = 'rgba(11,31,20,0.72)'
    ctx.fillRect(12, 12, width - 24, 36)
    ctx.fillStyle = '#f4efe4'
    ctx.font = '600 14px sans-serif'
    ctx.fillText(options.message, 22, 35)
  }
}
