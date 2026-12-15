const TONES = ['#94a3b8', '#a8a29e', '#9ca3af', '#a1a1aa', '#93c5fd', '#86efac'];

/**
 * Generated SVG standing in for a worker's photo. Contains a burned-in timestamp like a
 * real camera overlay would. Replaced by object-storage URLs once the backend exists.
 */
export function mockPhotoUri(label: string, capturedAt: string, variant: number): string {
  const tone = TONES[variant % TONES.length];
  const safe = label.replace(/[<>&"]/g, '');
  const stamp = new Date(capturedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const x = 30 + (variant % 5) * 12;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">
<rect width="640" height="480" fill="#e2e8f0"/>
<rect y="300" width="640" height="180" fill="${tone}" opacity=".45"/>
<rect x="${x}" y="110" width="200" height="190" rx="8" fill="${tone}" opacity=".6"/>
<rect x="${x + 250}" y="70" width="260" height="230" rx="8" fill="${tone}" opacity=".45"/>
<circle cx="560" cy="60" r="26" fill="#fff" opacity=".7"/>
<text x="320" y="390" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#1e293b">${safe}</text>
<text x="320" y="425" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#475569">Mock photo</text>
<rect x="0" y="0" width="230" height="34" fill="#000" opacity=".45"/>
<text x="12" y="23" font-family="monospace" font-size="16" fill="#fff">${stamp}</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * The v2 mock data stores `mock-photo:N` instead of a picture. Turn it into a displayable image.
 * A real backend returns a signed storage URL here instead; other URIs pass through unchanged.
 */
export function resolvePhotoUri(uri: string | undefined, label: string, capturedAt: string): string | undefined {
  if (!uri) return undefined;
  const m = /^mock-photo:(\d+)$/.exec(uri);
  return m ? mockPhotoUri(label, capturedAt, Number(m[1])) : uri;
}
