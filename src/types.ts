export type ViewMode = '2d' | '3d'
export type PlayMode = 'sim' | 'camera'
export type BreakDir = 'ltr' | 'flat' | 'rtl'
export type SlopeDir = 'uphill' | 'flat' | 'downhill'
export type DrillId = 'free' | 'clock' | 'ladder' | 'lag'
export type PuttPhase = 'ready' | 'rolling' | 'holed' | 'stopped' | 'lipout'
export type CameraPhase =
  | 'idle'
  | 'starting'
  | 'calibrate'
  | 'place-ball'
  | 'tracking'
  | 'result'

export interface GreenSettings {
  stimp: number
  breakDir: BreakDir
  breakPct: number
  slopeDir: SlopeDir
  gradePct: number
}

export interface BallState {
  x: number
  y: number
  vx: number
  vy: number
  phase: PuttPhase
}

export interface LaunchSample {
  speedFps: number
  angleDeg: number
}

export interface SessionStats {
  attempts: number
  makes: number
  streak: number
  bestStreak: number
  lastSpeedFps: number | null
  lastAngleDeg: number | null
  lastResult: string
}

export interface CameraErrorInfo {
  title: string
  detail: string
  hint: string
}

export interface Point {
  x: number
  y: number
}

export interface TrackPoint extends Point {
  t: number
  radius: number
}

export type RefKind = 'rect' | 'circle' | 'line'

export interface ReferenceObject {
  id: string
  label: string
  kind: RefKind
  widthIn: number
  heightIn: number
}
