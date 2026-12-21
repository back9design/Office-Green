import type { DrillId, ReferenceObject } from './types'

export const GRAVITY = 32.174
export const BALL_DIAMETER_FT = 1.68 / 12
export const BALL_RADIUS_FT = BALL_DIAMETER_FT / 2
export const HOLE_DIAMETER_FT = 4.25 / 12
export const HOLE_RADIUS_FT = HOLE_DIAMETER_FT / 2
export const STIMP_RELEASE_FPS = 6

export const DISTANCE_PRESETS = [3, 6, 10, 15, 20] as const
export const CUSTOM_DISTANCE_DEFAULT = 12
export const CUSTOM_DISTANCE_MIN = 1
export const CUSTOM_DISTANCE_MAX = 30

export const CLOCK_POSITIONS = [0, 90, 180, 270] as const
export const LADDER_DISTANCES = [3, 6, 10, 15, 20] as const
export const LAG_MIN_FT = 20
export const LAG_MAX_FT = 30
export const LAG_ZONE_FT = 3

export const DRILLS: { id: DrillId; label: string; blurb: string }[] = [
  { id: 'free', label: 'Free Putt', blurb: 'Any distance you choose.' },
  { id: 'clock', label: 'Clock Drill', blurb: 'Make 3 ft putts from 12, 3, 6, and 9.' },
  { id: 'ladder', label: 'Ladder Drill', blurb: 'Climb 3, 6, 10, 15, then 20 ft.' },
  { id: 'lag', label: 'Lag Zone', blurb: 'Finish long putts inside 3 ft.' },
]

export const REFERENCE_OBJECTS: ReferenceObject[] = [
  {
    id: 'letter',
    label: 'US Letter Paper (8.5 × 11 in)',
    kind: 'rect',
    widthIn: 8.5,
    heightIn: 11,
  },
  {
    id: 'card',
    label: 'Credit Card (85.6 × 53.98 mm)',
    kind: 'rect',
    widthIn: 85.6 / 25.4,
    heightIn: 53.98 / 25.4,
  },
  {
    id: 'dollar',
    label: 'US Dollar Bill',
    kind: 'rect',
    widthIn: 6.14,
    heightIn: 2.61,
  },
  {
    id: 'ball',
    label: 'Golf Ball (42.67 mm)',
    kind: 'circle',
    widthIn: 42.67 / 25.4,
    heightIn: 42.67 / 25.4,
  },
  {
    id: 'quarter',
    label: 'US Quarter',
    kind: 'circle',
    widthIn: 0.955,
    heightIn: 0.955,
  },
  {
    id: 'pen',
    label: 'Office Pen',
    kind: 'line',
    widthIn: 5.5,
    heightIn: 0.3,
  },
]

export const PREFERRED_CAMERA: MediaStreamConstraints = {
  video: {
    facingMode: { ideal: 'environment' },
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 60 },
  },
  audio: false,
}

export const FALLBACK_CAMERA: MediaStreamConstraints = {
  video: true,
  audio: false,
}

export const CALIBRATION_STORAGE_KEY = 'office-green-calibration'
