'use client';

import { useTranslations } from 'next-intl';
import { useState, useRef, useEffect, type CSSProperties, type ReactNode } from 'react';
import { BRANDED_FIXED_COLOURS } from '@/shared/components/hotsite/branded-fixed-colours';

interface GalleryGridProps {
  readonly children: ReactNode;
  readonly maxVisible: number;
  readonly totalImages: number;
}

const btnStyle: CSSProperties = {
  backgroundColor: 'var(--ba-btn-bg)',
  color: 'var(--ba-btn-text)',
  borderColor: 'var(--ba-btn-border)',
  borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
};

const closeBtnStyle: CSSProperties = {
  backgroundColor: BRANDED_FIXED_COLOURS.galleryCloseButtonSurface,
  borderRadius: '50%',
};

export function GalleryGrid({
  children,
  maxVisible,
  totalImages,
}: GalleryGridProps): React.JSX.Element {
  const t = useTranslations('hotsite');
  const [expanded, setExpanded] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; caption: string } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lightbox) {
      dialog.showModal();
    } else {
      dialog.close();
    }
  }, [lightbox]);

  // Native DOM listener avoids jsx-a11y warnings on the wrapper div — the <a> children are
  // natively keyboard-accessible; click/Enter events bubble up and are intercepted here.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const onInteract = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Enter') return;
      const anchor = (e.target as HTMLElement).closest<HTMLAnchorElement>('[data-gallery-url]');
      if (!anchor) return;
      e.preventDefault();
      setLightbox({
        url: anchor.dataset.galleryUrl ?? '',
        caption: anchor.dataset.galleryCaption ?? '',
      });
    };

    el.addEventListener('click', onInteract);
    el.addEventListener('keydown', onInteract);
    return () => {
      el.removeEventListener('click', onInteract);
      el.removeEventListener('keydown', onInteract);
    };
  }, []);

  const hasMore = totalImages > maxVisible;

  return (
    <>
      <div ref={wrapperRef} data-gallery-expanded={expanded}>
        {children}
      </div>

      {hasMore && !expanded && (
        <div className="mt-8 text-center">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            style={btnStyle}
            className="inline-block border-2 px-8 py-3 font-semibold transition-all motion-reduce:transition-none hover:opacity-90 hover:bg-[var(--ba-btn-hover-bg)]"
          >
            {t('gallery.showMore')}
          </button>
        </div>
      )}

      <dialog
        ref={dialogRef}
        onClose={() => setLightbox(null)}
        style={{
          width: '100vw',
          height: '100dvh',
          maxWidth: '100vw',
          maxHeight: '100dvh',
          margin: 0,
          padding: '2rem',
          background: 'transparent',
          border: 'none',
        }}
        className="open:flex items-center justify-center backdrop:bg-[oklch(0%_0_0/0.8)]"
      >
        <button
          type="button"
          aria-label={t('gallery.closeLightboxAriaLabel')}
          onClick={() => setLightbox(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'transparent',
            border: 'none',
            cursor: 'default',
          }}
        />
        {lightbox && (
          <div className="relative" style={{ position: 'relative', zIndex: 1 }}>
            <button
              type="button"
              onClick={() => setLightbox(null)}
              aria-label={t('gallery.closeAriaLabel')}
              style={closeBtnStyle}
              className="absolute -right-3 -top-3 z-10 flex h-8 w-8 items-center justify-center shadow-lg hover:bg-[oklch(100%_0_0)]"
            >
              ×
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- lightbox uses the already-resolved display URL without Next optimization */}
            <img
              src={lightbox.url}
              alt={lightbox.caption || t('gallery.photoAlt')}
              style={{
                maxWidth: 'min(85vw, 1200px)',
                maxHeight: '85dvh',
                borderRadius: 'var(--ba-radius)',
                objectFit: 'contain',
                display: 'block',
              }}
            />
            {lightbox.caption && (
              <p className="mt-2 text-center text-sm text-[oklch(100%_0_0)]">{lightbox.caption}</p>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
