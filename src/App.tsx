import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  BALL_RADIUS_FT,
  CLOCK_POSITIONS,
  CUSTOM_DISTANCE_DEFAULT,
  CUSTOM_DISTANCE_MAX,
  CUSTOM_DISTANCE_MIN,
  DISTANCE_PRESETS,
  DRILLS,
  LADDER_DISTANCES,
  LAG_MAX_FT,
  LAG_MIN_FT,
  REFERENCE_OBJECTS,
} from './constants'
import { coverMapping, overlayBoxToVideo, overlayToVideo, videoToOverlay } from './coords'
import {
  attachStream,
  diagnoseCameraError,
  requestCameraStream,
  stopStream,
} from './camera'
import {
  defaultHandles,
  getReference,
  loadCalibration,
  nearestHandle,
  pixelsPerFoot,
  saveCalibration,
} from './calibration'
import {
  createBall,
  isSuccess,
  launchVelocity,
  resultLabel,
  stepBall,
  suggestedSpeed,
} from './physics'
import { drawCameraOverlay, renderGreen } from './render'
import {
  captureBaselineLuma,
  createTracker,
  defaultGate,
  detectWhiteBall,
  updateTracker,
  type FrameLuma,
  type GateConfig,
  type LaunchTracker,
} from './tracking'
import type {
  BallState,
  BreakDir,
  CameraErrorInfo,
  CameraPhase,
  DrillId,
  GreenSettings,
  PlayMode,
  Point,
  SessionStats,
  SlopeDir,
  ViewMode,
} from './types'

function pointInOverlayBox(
  p: Point,
  box: { x: number; y: number; w: number; h: number },
): boolean {
  return p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h
}

function clockStart(index: number, holeY: number): Point {
  const angle = CLOCK_POSITIONS[index % CLOCK_POSITIONS.length]
  const rad = (angle * Math.PI) / 180
  return {
    x: Math.sin(rad) * 3,
    y: holeY - Math.cos(rad) * 3,
  }
}

function lagDistance(): number {
  return LAG_MIN_FT + Math.round(Math.random() * (LAG_MAX_FT - LAG_MIN_FT))
}

export default function App() {
  const [playMode, setPlayMode] = useState<PlayMode>('sim')
  const [view, setView] = useState<ViewMode>('3d')
  const [distanceMode, setDistanceMode] = useState<'preset' | 'custom'>('preset')
  const [presetFt, setPresetFt] = useState(6)
  const [customFt, setCustomFt] = useState(CUSTOM_DISTANCE_DEFAULT)
  const [green, setGreen] = useState<GreenSettings>({
    stimp: 10,
    breakDir: 'flat',
    breakPct: 2,
    slopeDir: 'flat',
    gradePct: 2,
  })
  const [drill, setDrill] = useState<DrillId>('free')
  const [clockIndex, setClockIndex] = useState(0)
  const [ladderIndex, setLadderIndex] = useState(0)
  const [lagFt, setLagFt] = useState(24)
  const [aimDeg, setAimDeg] = useState(0)
  const [power, setPower] = useState(0.55)
  const [autoReset, setAutoReset] = useState(true)
  const [status, setStatus] = useState('Sim Mode ready')
  const [stats, setStats] = useState<SessionStats>({
    attempts: 0,
    makes: 0,
    streak: 0,
    bestStreak: 0,
    lastSpeedFps: null,
    lastAngleDeg: null,
    lastResult: '—',
  })
  const [cameraPhase, setCameraPhase] = useState<CameraPhase>('idle')
  const [cameraError, setCameraError] = useState<CameraErrorInfo | null>(null)
  const [refId, setRefId] = useState('letter')
  const [handles, setHandles] = useState<Point[]>([])
  const [pxPerFt, setPxPerFt] = useState<number | null>(null)
  const [cameraLive, setCameraLive] = useState(false)

  const greenCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const workRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const ballRef = useRef<BallState>(createBall())
  const trailRef = useRef<Point[]>([])
  const trackerRef = useRef<LaunchTracker>(createTracker())
  const gateRef = useRef<GateConfig | null>(null)
  const baselineRef = useRef<FrameLuma | null>(null)
  const lastOverlayBallRef = useRef<{ x: number; y: number } | null>(null)
  const stillFramesRef = useRef(0)
  const dragRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const handleDragRef = useRef<number>(-1)
  const holeYRef = useRef(6)
  const startRef = useRef<Point>({ x: 0, y: 0 })
  const aimRef = useRef(0)
  const viewRef = useRef<ViewMode>('3d')
  const greenRef = useRef(green)
  const playModeRef = useRef<PlayMode>('sim')
  const cameraPhaseRef = useRef<CameraPhase>('idle')
  const pxPerFtRef = useRef<number | null>(null)
  const autoResetRef = useRef(true)
  const drillRef = useRef<DrillId>('free')
  const resultTimer = useRef<number | null>(null)
  const recordResultRef = useRef<(ball: BallState, sample?: { speedFps: number; angleDeg: number }) => void>(
    () => undefined,
  )

  const holeY = useMemo(() => {
    if (drill === 'clock') return 3
    if (drill === 'ladder') return LADDER_DISTANCES[ladderIndex]
    if (drill === 'lag') return lagFt
    return distanceMode === 'custom' ? customFt : presetFt
  }, [drill, ladderIndex, lagFt, distanceMode, customFt, presetFt])

  const startPos = useMemo(() => {
    if (drill === 'clock') return clockStart(clockIndex, holeY)
    return { x: 0, y: 0 }
  }, [drill, clockIndex, holeY])

  useEffect(() => {
    holeYRef.current = holeY
    startRef.current = startPos
    aimRef.current = aimDeg
    viewRef.current = view
    greenRef.current = green
    playModeRef.current = playMode
    cameraPhaseRef.current = cameraPhase
    pxPerFtRef.current = pxPerFt
    autoResetRef.current = autoReset
    drillRef.current = drill
  }, [
    holeY,
    startPos,
    aimDeg,
    view,
    green,
    playMode,
    cameraPhase,
    pxPerFt,
    autoReset,
    drill,
  ])

  const makePct =
    stats.attempts === 0 ? 0 : Math.round((stats.makes / stats.attempts) * 100)

  function resizeCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
    const rect = canvas.getBoundingClientRect()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.max(1, Math.round(rect.width * dpr))
    const h = Math.max(1, Math.round(rect.height * dpr))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return ctx
  }

  function resetBall(message?: string): void {
    ballRef.current = {
      ...createBall(),
      x: startRef.current.x,
      y: startRef.current.y,
    }
    trailRef.current = [{ x: startRef.current.x, y: startRef.current.y }]
    trackerRef.current = createTracker()
    baselineRef.current = null
    lastOverlayBallRef.current = null
    stillFramesRef.current = 0
    if (resultTimer.current) {
      window.clearTimeout(resultTimer.current)
      resultTimer.current = null
    }
    if (playModeRef.current === 'camera') {
      if (cameraPhaseRef.current === 'idle' || cameraPhaseRef.current === 'starting') {
        setStatus(message ?? 'Tap Start Camera')
      } else {
        setCameraPhase(pxPerFtRef.current ? 'tracking' : 'calibrate')
        setStatus(message ?? 'Camera reset')
      }
    } else {
      setStatus(message ?? 'Sim Mode ready')
    }
  }

  function recordResult(ball: BallState, sample?: { speedFps: number; angleDeg: number }): void {
    const lag = drillRef.current === 'lag'
    const success = isSuccess(ball, holeYRef.current, lag)
    const label = resultLabel(ball, holeYRef.current, lag)
    setStats((prev) => {
      const streak = success ? prev.streak + 1 : 0
      return {
        attempts: prev.attempts + 1,
        makes: prev.makes + (success ? 1 : 0),
        streak,
        bestStreak: Math.max(prev.bestStreak, streak),
        lastSpeedFps: sample?.speedFps ?? prev.lastSpeedFps,
        lastAngleDeg: sample?.angleDeg ?? prev.lastAngleDeg,
        lastResult: label,
      }
    })
    setStatus(label)
    if (success) {
      if (drillRef.current === 'clock') {
        setClockIndex((i) => (i + 1) % CLOCK_POSITIONS.length)
      }
      if (drillRef.current === 'ladder') {
        setLadderIndex((i) => Math.min(LADDER_DISTANCES.length - 1, i + 1))
      }
      if (drillRef.current === 'lag') {
        setLagFt(lagDistance())
      }
    }
    if (autoResetRef.current) {
      resultTimer.current = window.setTimeout(() => {
        resetBall(playModeRef.current === 'camera' ? 'Camera reset' : 'Ready')
      }, 3000)
    }
  }

  useEffect(() => {
    recordResultRef.current = recordResult
  })

  function startRoll(speedFps: number, angleDeg: number): void {
    const start = startRef.current
    const hole = { x: 0, y: holeYRef.current }
    const base = (Math.atan2(hole.x - start.x, hole.y - start.y) * 180) / Math.PI
    const vel = launchVelocity({ speedFps, angleDeg: base + angleDeg })
    ballRef.current = {
      x: start.x,
      y: start.y,
      vx: vel.vx,
      vy: vel.vy,
      phase: 'rolling',
    }
    trailRef.current = [{ x: start.x, y: start.y }]
    setStats((prev) => ({
      ...prev,
      lastSpeedFps: speedFps,
      lastAngleDeg: angleDeg,
    }))
    setStatus(`Launch ${speedFps.toFixed(1)} ft/s · ${angleDeg.toFixed(1)}°`)
  }

  function puttFromControls(): void {
    if (ballRef.current.phase === 'rolling' || ballRef.current.phase === 'lipout') return
    const speed = suggestedSpeed(holeYRef.current, green) * (0.55 + power * 0.9)
    startRoll(speed, aimDeg)
  }

  function handleStartCamera(): void {
    setCameraError(null)
    setCameraPhase('starting')
    setStatus('Starting camera…')
    requestCameraStream()
      .then(async (stream) => {
        stopStream(streamRef.current)
        streamRef.current = stream
        const video = videoRef.current
        if (!video) {
          stopStream(stream)
          throw new Error('Camera preview is not ready')
        }
        await attachStream(video, stream)
        setCameraLive(true)
        const saved = loadCalibration()
        if (saved) {
          setPxPerFt(saved.pxPerFt)
          setRefId(saved.objectId)
          setCameraPhase('place-ball')
          setStatus('Place the ball in the Start Box')
        } else {
          setCameraPhase('calibrate')
          setStatus('Align the reference object')
        }
      })
      .catch((err: unknown) => {
        setCameraLive(false)
        setCameraPhase('idle')
        setCameraError(diagnoseCameraError(err))
        setStatus('Camera unavailable')
      })
  }

  function confirmCalibration(): void {
    const overlay = overlayRef.current
    if (!overlay) return
    const object = getReference(refId)
    const value = pixelsPerFoot(object, handles)
    if (!value) {
      setStatus('Align every handle to the reference object')
      return
    }
    setPxPerFt(value)
    saveCalibration(value, refId)
    setCameraPhase('place-ball')
    setStatus('Remove the object and place the ball in the Start Box')
  }

  useEffect(() => {
    resetBall()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holeY, startPos.x, startPos.y, playMode])

  useEffect(() => {
    workRef.current = document.createElement('canvas')
    return () => {
      stopStream(streamRef.current)
      streamRef.current = null
    }
  }, [])

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const canvas = greenCanvasRef.current
      const overlay = overlayRef.current
      const video = videoRef.current

      if (ballRef.current.phase === 'rolling' || ballRef.current.phase === 'lipout') {
        let ball = ballRef.current
        const steps = Math.max(1, Math.round(dt / (1 / 120)))
        for (let i = 0; i < steps; i += 1) {
          ball = stepBall(ball, holeYRef.current, greenRef.current, 1 / 120)
        }
        ballRef.current = ball
        trailRef.current = [...trailRef.current.slice(-80), { x: ball.x, y: ball.y }]
        if (ball.phase !== 'rolling' && ball.phase !== 'lipout') {
          recordResultRef.current(ball)
        } else if (ball.phase === 'lipout' && Math.hypot(ball.vx, ball.vy) < 0.06) {
          ballRef.current = { ...ball, phase: 'stopped', vx: 0, vy: 0 }
          recordResultRef.current(ballRef.current)
        }
      }

      const showCamera =
        playModeRef.current === 'camera' &&
        cameraLive &&
        cameraPhaseRef.current !== 'result' &&
        ballRef.current.phase === 'ready'

      if (canvas) {
        canvas.style.opacity = showCamera ? '0' : '1'
        const ctx = resizeCanvas(canvas)
        if (ctx) {
          const rect = canvas.getBoundingClientRect()
          renderGreen({
            ctx,
            width: rect.width,
            height: rect.height,
            view: viewRef.current,
            ball: ballRef.current,
            holeY: holeYRef.current,
            green: greenRef.current,
            trail: trailRef.current,
            aimDeg: aimRef.current,
            time: now / 1000,
            startX: startRef.current.x,
            startY: startRef.current.y,
          })
        }
      }

      if (overlay && video && playModeRef.current === 'camera') {
        overlay.style.opacity = showCamera ? '1' : '0'
        video.style.opacity = showCamera ? '1' : '0'
        const rect = overlay.getBoundingClientRect()
        const ctx = resizeCanvas(overlay)
        if (ctx && showCamera) {
          const work = workRef.current
          let detection = null
          const videoWidth = video.videoWidth || rect.width
          const videoHeight = video.videoHeight || rect.height
          const map = coverMapping(videoWidth, videoHeight, rect.width, rect.height)
          const overlayGate = defaultGate(rect.width, rect.height, pxPerFtRef.current ?? 180)
          if (work && video.readyState >= 2) {
            const overlayRadius =
              pxPerFtRef.current != null ? pxPerFtRef.current * BALL_RADIUS_FT : undefined
            const expected =
              overlayRadius != null ? overlayRadius / Math.max(0.0001, map.scale) : undefined
            const lastVideo = lastOverlayBallRef.current
              ? overlayToVideo(lastOverlayBallRef.current.x, lastOverlayBallRef.current.y, map)
              : null
            detection = detectWhiteBall(video, videoWidth, videoHeight, work, {
              expectedRadiusPx: expected,
              allowStreak: cameraPhaseRef.current === 'tracking',
              armed: cameraPhaseRef.current === 'tracking',
              baseline: cameraPhaseRef.current === 'tracking' ? baselineRef.current : null,
              startBox: overlayBoxToVideo(overlayGate.startBox, map),
              lastDetection: lastVideo,
            })
            if (detection && video.videoWidth) {
              const mapped = videoToOverlay(detection.x, detection.y, map)
              detection = {
                ...detection,
                x: mapped.x,
                y: mapped.y,
                radius: detection.radius * map.scale,
              }
            }
          }

          if (
            cameraPhaseRef.current === 'tracking' &&
            pxPerFtRef.current &&
            ballRef.current.phase === 'ready'
          ) {
            const gate = overlayGate
            gateRef.current = gate
            const before = trackerRef.current
            const updated = updateTracker(before, detection, now, gate)
            trackerRef.current = updated.tracker
            if (updated.launch) {
              startRoll(updated.launch.speedFps, updated.launch.angleDeg)
              setCameraPhase('result')
            } else if (
              (before.exitSamples.length > 0 || before.crossed1) &&
              !updated.tracker.inStart &&
              updated.tracker.exitSamples.length === 0 &&
              !updated.tracker.crossed1
            ) {
              setStatus('Camera reset')
            }
          }

          if (detection) {
            const prev = lastOverlayBallRef.current
            const moved = prev ? Math.hypot(detection.x - prev.x, detection.y - prev.y) : 0
            lastOverlayBallRef.current = { x: detection.x, y: detection.y }
            const inStart = pointInOverlayBox(detection, overlayGate.startBox)
            if (
              inStart &&
              moved < 3.5 &&
              (cameraPhaseRef.current === 'place-ball' || cameraPhaseRef.current === 'tracking')
            ) {
              stillFramesRef.current += 1
              if (
                stillFramesRef.current >= 8 &&
                work &&
                video.readyState >= 2 &&
                (!baselineRef.current || stillFramesRef.current === 8)
              ) {
                baselineRef.current = captureBaselineLuma(video, videoWidth, videoHeight, work)
              }
            } else if (!inStart) {
              stillFramesRef.current = 0
            }
          } else {
            stillFramesRef.current = 0
          }

          const object = getReference(refId)
          drawCameraOverlay(ctx, rect.width, rect.height, {
            handles: cameraPhaseRef.current === 'calibrate' ? handles : undefined,
            kind: cameraPhaseRef.current === 'calibrate' ? object.kind : undefined,
            startBox:
              cameraPhaseRef.current === 'place-ball' || cameraPhaseRef.current === 'tracking'
                ? overlayGate.startBox
                : undefined,
            gateY1:
              cameraPhaseRef.current === 'tracking' ? overlayGate.gateY1 : undefined,
            gateY2:
              cameraPhaseRef.current === 'tracking' ? overlayGate.gateY2 : undefined,
            ball: detection,
            trail:
              cameraPhaseRef.current === 'tracking'
                ? trackerRef.current.history.map((pt) => ({ x: pt.x, y: pt.y }))
                : undefined,
            message:
              cameraPhaseRef.current === 'calibrate'
                ? 'Drag handles onto the reference object'
                : cameraPhaseRef.current === 'place-ball'
                  ? 'Remove the object, then place the ball in the Start Box'
                  : 'Putt through the Launch Gate',
          })

          if (
            cameraPhaseRef.current === 'place-ball' &&
            detection &&
            gateRef.current === null
          ) {
            gateRef.current = overlayGate
          }
          if (cameraPhaseRef.current === 'place-ball' && detection && pxPerFtRef.current) {
            if (pointInOverlayBox(detection, overlayGate.startBox)) {
              setCameraPhase('tracking')
              setStatus('Camera reset')
            }
          }
        }
      } else if (overlay && video) {
        overlay.style.opacity = '0'
        video.style.opacity = '0'
      }

      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
    // The loop reads live refs; handles/refId/cameraLive are overlay inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraLive, handles, refId])

  useEffect(() => {
    if (cameraPhase !== 'calibrate') return
    const overlay = overlayRef.current
    if (!overlay) return
    const rect = overlay.getBoundingClientRect()
    setHandles(defaultHandles(getReference(refId), rect.width, rect.height))
  }, [cameraPhase, refId])

  function overlayPoint(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function onOverlayPointerDown(event: PointerEvent<HTMLCanvasElement>): void {
    if (cameraPhase !== 'calibrate') return
    const p = overlayPoint(event)
    handleDragRef.current = nearestHandle(handles, p, 28)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onOverlayPointerMove(event: PointerEvent<HTMLCanvasElement>): void {
    if (handleDragRef.current < 0) return
    const p = overlayPoint(event)
    setHandles((prev) => prev.map((h, i) => (i === handleDragRef.current ? p : h)))
  }

  function onOverlayPointerUp(): void {
    handleDragRef.current = -1
  }

  function onGreenPointerDown(event: PointerEvent<HTMLCanvasElement>): void {
    if (playMode !== 'sim' || ballRef.current.phase !== 'ready') return
    dragRef.current = { x: event.clientX, y: event.clientY, t: performance.now() }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onGreenPointerUp(event: PointerEvent<HTMLCanvasElement>): void {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag || playMode !== 'sim' || ballRef.current.phase !== 'ready') return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    const dist = Math.hypot(dx, dy)
    if (dist < 12) return
    const dt = Math.max(16, performance.now() - drag.t)
    const flick = dist / dt
    const speed = Math.min(16, suggestedSpeed(holeY, green) * (0.45 + flick * 1.8))
    const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
    setAimDeg(angle)
    startRoll(speed, angle)
  }

  const showCameraUi = playMode === 'camera'

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>Office Green: Putting Sim</h1>
          <p>Carpet putts, launch gate tracking, and a virtual Stimpmeter green.</p>
        </div>
      </header>

      <div className="tabs">
        <button
          type="button"
          className={playMode === 'sim' ? 'active' : ''}
          onClick={() => {
            setPlayMode('sim')
            setStatus('Sim Mode ready')
          }}
        >
          Sim Mode
        </button>
        <button
          type="button"
          className={playMode === 'camera' ? 'active' : ''}
          onClick={() => setPlayMode('camera')}
        >
          Camera Mode
        </button>
        <button
          type="button"
          className={view === '2d' ? 'active' : ''}
          onClick={() => setView('2d')}
        >
          2D Top-Down
        </button>
        <button
          type="button"
          className={view === '3d' ? 'active' : ''}
          onClick={() => setView('3d')}
        >
          3D Behind-the-Ball
        </button>
      </div>

      <div className="layout">
        <div
          className={`stage${cameraLive && playMode === 'camera' ? ' camera-live' : ''}${
            cameraPhase === 'calibrate' ? ' calibrating' : ''
          }`}
        >
          <video ref={videoRef} playsInline muted autoPlay />
          <canvas
            ref={greenCanvasRef}
            className="green"
            onPointerDown={onGreenPointerDown}
            onPointerUp={onGreenPointerUp}
          />
          <canvas
            ref={overlayRef}
            className="overlay"
            onPointerDown={onOverlayPointerDown}
            onPointerMove={onOverlayPointerMove}
            onPointerUp={onOverlayPointerUp}
          />
        </div>

        <div className="panel">
          <div className="status" data-testid="status">
            {status}
          </div>

          {showCameraUi && (
            <>
              <button type="button" className="primary" onClick={handleStartCamera}>
                Start Camera
              </button>
              {cameraError && (
                <div className="error" role="alert">
                  <strong>{cameraError.title}</strong>
                  <div>{cameraError.detail}</div>
                  <div>{cameraError.hint}</div>
                </div>
              )}
              {cameraPhase === 'calibrate' && (
                <>
                  <h2>Calibration Wizard</h2>
                  <label className="field">
                    Reference object
                    <select value={refId} onChange={(e) => setRefId(e.target.value)}>
                      {REFERENCE_OBJECTS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="hint">
                    Align the overlay to the object on the carpet, then confirm. Scale is
                    stored as pixels per foot.
                  </p>
                  <button type="button" className="primary" onClick={confirmCalibration}>
                    Confirm calibration
                  </button>
                </>
              )}
              {cameraPhase === 'place-ball' && (
                <p className="hint">
                  Remove the reference object and place the white golf ball in the Start Box.
                </p>
              )}
            </>
          )}

          <h2>Distance</h2>
          <div className="chips">
            {DISTANCE_PRESETS.map((ft) => (
              <button
                key={ft}
                type="button"
                className={distanceMode === 'preset' && presetFt === ft && drill === 'free' ? 'active' : ''}
                onClick={() => {
                  setDrill('free')
                  setDistanceMode('preset')
                  setPresetFt(ft)
                }}
              >
                {ft} ft
              </button>
            ))}
            <button
              type="button"
              className={distanceMode === 'custom' && drill === 'free' ? 'active' : ''}
              onClick={() => {
                setDrill('free')
                setDistanceMode('custom')
              }}
            >
              Custom
            </button>
          </div>
          {distanceMode === 'custom' && drill === 'free' && (
            <label className="field">
              Custom distance: {customFt} ft
              <input
                type="range"
                min={CUSTOM_DISTANCE_MIN}
                max={CUSTOM_DISTANCE_MAX}
                step={1}
                value={customFt}
                onChange={(e) => setCustomFt(Number(e.target.value))}
              />
            </label>
          )}

          <h2>Green settings</h2>
          <label className="field">
            Stimp {green.stimp}
            <input
              type="range"
              min={8}
              max={13}
              step={1}
              value={green.stimp}
              onChange={(e) => setGreen((g) => ({ ...g, stimp: Number(e.target.value) }))}
            />
          </label>
          <div className="chips">
            {(
              [
                ['ltr', 'L-to-R'],
                ['flat', 'Flat'],
                ['rtl', 'R-to-L'],
              ] as [BreakDir, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={green.breakDir === id ? 'active' : ''}
                onClick={() => setGreen((g) => ({ ...g, breakDir: id }))}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="chips">
            {(
              [
                ['uphill', 'Uphill'],
                ['flat', 'Flat'],
                ['downhill', 'Downhill'],
              ] as [SlopeDir, string][]
            ).map(([id, label]) => (
              <button
                key={`slope-${id}`}
                type="button"
                className={green.slopeDir === id ? 'active' : ''}
                onClick={() => setGreen((g) => ({ ...g, slopeDir: id }))}
              >
                {label}
              </button>
            ))}
          </div>

          {playMode === 'sim' && (
            <>
              <h2>Sim putt</h2>
              <p className="hint">Drag or flick on the green, or set aim and tap Putt.</p>
              <label className="field">
                Aim {aimDeg.toFixed(1)}°
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.1}
                  value={aimDeg}
                  onChange={(e) => setAimDeg(Number(e.target.value))}
                />
              </label>
              <label className="field">
                Power {Math.round(power * 100)}%
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.01}
                  value={power}
                  onChange={(e) => setPower(Number(e.target.value))}
                />
              </label>
              <button type="button" className="primary" onClick={puttFromControls}>
                Putt
              </button>
            </>
          )}

          <div className="row">
            <button type="button" onClick={() => resetBall()}>
              Reset
            </button>
            <label className="toggle">
              <input
                type="checkbox"
                checked={autoReset}
                onChange={(e) => setAutoReset(e.target.checked)}
              />
              Auto reset 3s
            </label>
          </div>

          <h2>Practice drills</h2>
          <div className="chips">
            {DRILLS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={drill === item.id ? 'active' : ''}
                onClick={() => {
                  setDrill(item.id)
                  if (item.id === 'lag') setLagFt(lagDistance())
                  if (item.id === 'clock') setClockIndex(0)
                  if (item.id === 'ladder') setLadderIndex(0)
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="hint">{DRILLS.find((item) => item.id === drill)?.blurb}</p>

          <h2>Session stats</h2>
          <div className="stats">
            <div>
              <span>Makes</span>
              {stats.makes}
            </div>
            <div>
              <span>Make %</span>
              {makePct}%
            </div>
            <div>
              <span>Streak</span>
              {stats.streak}
            </div>
            <div>
              <span>Last speed</span>
              {stats.lastSpeedFps == null ? '—' : `${stats.lastSpeedFps.toFixed(1)} ft/s`}
            </div>
            <div>
              <span>Last line</span>
              {stats.lastAngleDeg == null ? '—' : `${stats.lastAngleDeg.toFixed(1)}°`}
            </div>
          </div>
          <p className="hint">Last result: {stats.lastResult}</p>
        </div>
      </div>
    </div>
  )
}
