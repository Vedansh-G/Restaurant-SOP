import { Camera, CameraOff, Check, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { locationService } from '../../services/locationService';
import type { CaptureResult, Outlet } from '../../types/domain';
import { CAMERA_ERROR_TEXT, useCamera } from './useCamera';
import { captureFrame } from './imageUtils';
import { CaptureMetaSummary } from './CaptureMetaSummary';

interface Props {
  taskTitle: string;
  outlet: Outlet;
  onSubmit(result: CaptureResult): Promise<void>;
  onClose(): void;
}

/**
 * Full-screen in-app camera: live preview → capture → review → Retake / Submit.
 * There is intentionally no gallery or file upload option anywhere in this flow.
 */
export function CameraCapture({ taskTitle, outlet, onSubmit, onClose }: Props) {
  const { videoRef, status, error, start, stop } = useCamera();
  const [captured, setCaptured] = useState<CaptureResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Prevent background scroll while the overlay is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  async function handleCapture() {
    const video = videoRef.current;
    if (!video) return;
    setBusy(true);
    try {
      const photoUri = captureFrame(video);
      const capturedAt = new Date().toISOString();
      const location = await locationService.getCaptureLocation(outlet);
      setCaptured({ photoUri, capturedAt, location });
      stop();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Could not take the photo');
    } finally {
      setBusy(false);
    }
  }

  function handleRetake() {
    setCaptured(null);
    setSubmitError(null);
    void start();
  }

  async function handleSubmit() {
    if (!captured) return;
    setBusy(true);
    setSubmitError(null);
    try {
      await onSubmit(captured);
      onClose();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Could not save the photo. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal aria-label={`Take photo: ${taskTitle}`}>
      <header className="flex items-center gap-3 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3">
        <button
          onClick={onClose}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 active:bg-white/20"
          aria-label="Close camera"
        >
          <X className="h-6 w-6" />
        </button>
        <div className="min-w-0">
          <p className="text-sm text-white/70">{captured ? 'Check your photo' : 'Take a photo'}</p>
          <p className="truncate text-base font-semibold">{taskTitle}</p>
        </div>
      </header>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        {/* The video stays mounted so Retake can re-attach the stream immediately. */}
        <video ref={videoRef} playsInline muted className={`h-full w-full object-cover ${captured ? 'hidden' : ''}`} />
        {captured && <img src={captured.photoUri} alt="Captured" className="max-h-full max-w-full object-contain" />}

        {!captured && status === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black">
            <Spinner className="h-8 w-8" />
            <p>Opening camera…</p>
          </div>
        )}

        {!captured && status === 'error' && error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black px-8 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-danger/20 text-red-300">
              <CameraOff className="h-8 w-8" />
            </div>
            <p className="text-xl font-semibold">{CAMERA_ERROR_TEXT[error].title}</p>
            <p className="text-base text-white/75">{CAMERA_ERROR_TEXT[error].help}</p>
            <p className="text-sm text-white/50">Photos can only be taken with the camera. Gallery upload is not allowed.</p>
            <Button onClick={() => void start()} size="lg">
              Try Again
            </Button>
          </div>
        )}
      </div>

      <footer className="space-y-3 bg-black px-4 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">
        {submitError && <p className="rounded-lg bg-danger/25 px-3 py-2 text-center text-sm text-red-100">{submitError}</p>}

        {captured ? (
          <>
            <CaptureMetaSummary result={captured} />
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" icon={<RotateCcw className="h-5 w-5" />} onClick={handleRetake} disabled={busy}>
                Retake
              </Button>
              <Button size="lg" icon={<Check className="h-5 w-5" />} onClick={handleSubmit} loading={busy}>
                Submit
              </Button>
            </div>
          </>
        ) : (
          <div className="flex justify-center py-2">
            <button
              onClick={handleCapture}
              disabled={status !== 'ready' || busy}
              className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-white/20 active:bg-white/40 disabled:opacity-40"
              aria-label="Capture photo"
            >
              {busy ? <Spinner className="h-8 w-8" /> : <Camera className="h-8 w-8" />}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
