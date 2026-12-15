/**
 * Tiny SVG placeholder used for seeded (pre-existing) submissions, so the demo has
 * something to show without bundling stock photos. Real captures are JPEGs from the camera.
 */
export function mockPhotoDataUri(label: string, tone = '#94a3b8'): string {
  const safe = label.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
<rect width="320" height="240" fill="#e2e8f0"/>
<rect x="20" y="150" width="280" height="70" fill="${tone}" opacity=".35"/>
<rect x="40" y="60" width="90" height="90" rx="6" fill="${tone}" opacity=".5"/>
<rect x="160" y="40" width="120" height="110" rx="6" fill="${tone}" opacity=".4"/>
<text x="160" y="200" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#334155">${safe}</text>
<text x="160" y="222" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#64748b">Mock photo</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
