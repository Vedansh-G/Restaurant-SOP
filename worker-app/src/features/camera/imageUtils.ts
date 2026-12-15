const MAX_EDGE = 960;
const JPEG_QUALITY = 0.6;

/**
 * Grab the current video frame as a downscaled JPEG data URL.
 * Small files keep cheap phones fast and fit in offline storage.
 */
export function captureFrame(video: HTMLVideoElement): string {
  const { videoWidth: w, videoHeight: h } = video;
  if (!w || !h) throw new Error('Camera is not ready yet');
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process the photo');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}
