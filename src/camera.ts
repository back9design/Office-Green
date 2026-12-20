import { FALLBACK_CAMERA, PREFERRED_CAMERA } from './constants'
import type { CameraErrorInfo } from './types'

export function diagnoseCameraError(err: unknown): CameraErrorInfo {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name: string }).name)
      : ''
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown error')

  if (!window.isSecureContext) {
    return {
      title: 'Camera needs a secure page',
      detail: 'Chrome only allows camera access on HTTPS pages.',
      hint: 'Open https://back9design.github.io/Office-Green/ in Android Chrome and try again.',
    }
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      title: 'Camera API unavailable',
      detail: 'This browser does not expose navigator.mediaDevices.getUserMedia.',
      hint: 'Use the latest Chrome on Android. In-app browsers and some WebViews block camera access.',
    }
  }

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      title: 'Camera permission denied',
      detail: message || 'Chrome blocked camera access for this site.',
      hint: 'Tap the lock icon in the address bar → Permissions → Camera → Allow, then tap Start Camera again.',
    }
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      title: 'No camera found',
      detail: message || 'Chrome could not find a usable camera.',
      hint: 'Confirm the rear camera is not disabled and that another app is not hiding camera devices.',
    }
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      title: 'Camera is busy or unreadable',
      detail: message || 'The camera could not be started.',
      hint: 'Close other apps using the camera, then tap Start Camera again.',
    }
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      title: 'Camera constraints not supported',
      detail: message || 'The rear camera did not accept the requested resolution.',
      hint: 'The app will retry with a simpler camera request. If this persists, reload the page.',
    }
  }

  if (name === 'SecurityError') {
    return {
      title: 'Camera blocked by browser security',
      detail: message || 'A security policy prevented camera access.',
      hint: 'Open the GitHub Pages HTTPS URL directly in Chrome, not inside another app.',
    }
  }

  if (name === 'AbortError') {
    return {
      title: 'Camera start was interrupted',
      detail: message || 'The camera request was aborted.',
      hint: 'Tap Start Camera again and keep the Chrome tab in the foreground.',
    }
  }

  return {
    title: 'Camera unavailable',
    detail: `${name ? `${name}: ` : ''}${message}`,
    hint: 'Reload the page in Android Chrome, allow camera permission, and tap Start Camera.',
  }
}

function isPermissionError(err: unknown): boolean {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name: string }).name)
      : ''
  return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError'
}

export function requestCameraStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new DOMException('getUserMedia is not available', 'NotSupportedError'))
  }

  return navigator.mediaDevices.getUserMedia(PREFERRED_CAMERA).catch((err: unknown) => {
    if (isPermissionError(err)) {
      throw err
    }
    return navigator.mediaDevices.getUserMedia(FALLBACK_CAMERA)
  })
}

export async function attachStream(
  video: HTMLVideoElement,
  stream: MediaStream,
): Promise<void> {
  video.setAttribute('playsinline', 'true')
  video.setAttribute('webkit-playsinline', 'true')
  video.muted = true
  video.autoplay = true
  video.playsInline = true
  video.srcObject = stream
  await video.play()
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop())
}
