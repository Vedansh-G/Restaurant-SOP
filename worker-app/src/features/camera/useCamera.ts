import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraError = 'PERMISSION_DENIED' | 'NO_CAMERA' | 'INSECURE_CONTEXT' | 'UNSUPPORTED' | 'UNKNOWN';

export const CAMERA_ERROR_TEXT: Record<CameraError, { title: string; help: string }> = {
  PERMISSION_DENIED: {
    title: 'Camera permission is blocked',
    help: 'Tap the lock or camera icon next to the website address, allow Camera, then tap Try Again.',
  },
  NO_CAMERA: {
    title: 'No camera found',
    help: 'This phone’s camera could not be found. Please use a phone with a working camera.',
  },
  INSECURE_CONTEXT: {
    title: 'Camera needs a secure connection',
    help: 'Open the app using its https:// address. Ask your manager for the correct link.',
  },
  UNSUPPORTED: {
    title: 'Camera not supported',
    help: 'This browser cannot open the camera. Please use the latest Google Chrome.',
  },
  UNKNOWN: {
    title: 'Camera could not start',
    help: 'Close other apps using the camera, then tap Try Again.',
  },
};

/**
 * Browser camera via getUserMedia. Deliberately has NO file/gallery fallback: proof photos
 * must be taken live. React Native replaces this hook with expo-camera / vision-camera.
 */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<'starting' | 'ready' | 'error'>('starting');
  const [error, setError] = useState<CameraError | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(async () => {
    stop();
    setStatus('starting');
    setError(null);

    if (!window.isSecureContext) {
      setError('INSECURE_CONTEXT');
      setStatus('error');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('UNSUPPORTED');
      setStatus('error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setStatus('ready');
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setError(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'PERMISSION_DENIED'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'NO_CAMERA'
            : 'UNKNOWN',
      );
      setStatus('error');
    }
  }, [stop]);

  useEffect(() => {
    void start();
    return stop;
  }, [start, stop]);

  return { videoRef, status, error, start, stop };
}
