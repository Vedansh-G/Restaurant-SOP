'use client';

import { ImageOff, Maximize2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/** Photo with click-to-enlarge. Shows a clear placeholder when no photo exists. */
export function PhotoPreview({ src, alt, className = '' }: { src?: string; alt: string; className?: string }) {
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [full]);

  if (!src) {
    return (
      <div className={`flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-xl bg-line-soft text-ink-muted ${className}`}>
        <ImageOff className="h-6 w-6" />
        <span className="text-sm">No photo — task did not require one</span>
      </div>
    );
  }

  return (
    <>
      <button onClick={() => setFull(true)} className={`group relative block w-full overflow-hidden rounded-xl border border-line ${className}`} aria-label={`Enlarge ${alt}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- data URLs; next/image adds nothing here */}
        <img src={src} alt={alt} className="aspect-[4/3] w-full object-cover" />
        <span className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Maximize2 className="h-4 w-4" />
        </span>
      </button>
      {full &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4" onClick={() => setFull(false)}>
            <button className="absolute top-4 right-4 rounded-lg p-2 text-white hover:bg-white/10" aria-label="Close photo">
              <X className="h-6 w-6" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={alt} className="max-h-full max-w-full rounded-lg" />
          </div>,
          document.body,
        )}
    </>
  );
}
