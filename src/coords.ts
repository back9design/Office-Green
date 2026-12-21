export interface CoverMapping {
  scale: number
  offsetX: number
  offsetY: number
}

export function coverMapping(
  videoWidth: number,
  videoHeight: number,
  displayWidth: number,
  displayHeight: number,
): CoverMapping {
  const vw = Math.max(1, videoWidth)
  const vh = Math.max(1, videoHeight)
  const dw = Math.max(1, displayWidth)
  const dh = Math.max(1, displayHeight)
  const scale = Math.max(dw / vw, dh / vh)
  return {
    scale,
    offsetX: (dw - vw * scale) / 2,
    offsetY: (dh - vh * scale) / 2,
  }
}

export function videoToOverlay(
  x: number,
  y: number,
  map: CoverMapping,
): { x: number; y: number } {
  return {
    x: x * map.scale + map.offsetX,
    y: y * map.scale + map.offsetY,
  }
}

export function overlayToVideo(
  x: number,
  y: number,
  map: CoverMapping,
): { x: number; y: number } {
  return {
    x: (x - map.offsetX) / map.scale,
    y: (y - map.offsetY) / map.scale,
  }
}

export function overlayBoxToVideo(
  box: { x: number; y: number; w: number; h: number },
  map: CoverMapping,
): { x: number; y: number; w: number; h: number } {
  const topLeft = overlayToVideo(box.x, box.y, map)
  const bottomRight = overlayToVideo(box.x + box.w, box.y + box.h, map)
  return {
    x: topLeft.x,
    y: topLeft.y,
    w: bottomRight.x - topLeft.x,
    h: bottomRight.y - topLeft.y,
  }
}
