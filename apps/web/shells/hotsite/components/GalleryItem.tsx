import { useTranslations } from 'next-intl';
import Image from 'next/image';
import type { GalleryImage } from '@ikaro/types';
import { BRANDED_FIXED_COLOURS } from '@/shared/components/hotsite/branded-fixed-colours';

interface GalleryItemProps {
  readonly image: GalleryImage;
  readonly layout: 'grid' | 'masonry' | 'featured' | 'portfolio';
  readonly priority?: boolean;
  /** Only meaningful when layout === 'featured' — this is the images[0] "big" tile, not one of
   * the 4 small ones. Drives `sizes` only; GalleryModule's CSS grid handles the actual box shape. */
  readonly isFeaturedPrimary?: boolean;
}

const badgeStyle = {
  backgroundColor: 'var(--ba-primary)',
  color: BRANDED_FIXED_COLOURS.galleryBadgeText,
  borderRadius: 'var(--ba-radius)',
};

// Extracted rather than a nested ternary (Sonar S3358) — see the sizing-strategy comment below
// for why each layout gets its own box.
function galleryItemWrapperClassName(
  layout: GalleryItemProps['layout'],
  useNaturalAspectRatio: boolean,
): string {
  if (useNaturalAspectRatio) return 'relative w-full overflow-hidden';
  if (layout === 'featured' || layout === 'portfolio') {
    return 'relative h-full w-full overflow-hidden';
  }
  return 'relative aspect-square w-full overflow-hidden';
}

// The featured big tile renders roughly 50vw on desktop / 100vw on mobile; its 4 small siblings
// render roughly 25vw / 50vw (see .gallery-featured-grid in globals.css) — noticeably different
// from each other and from grid/masonry's own 33vw/50vw/100vw split, so each needs its own value
// rather than sharing one generic guess (Codex review, PR #329: the previous single value
// under-fetched the big tile and over-fetched the small ones).
function galleryItemSizes(layout: GalleryItemProps['layout'], isFeaturedPrimary: boolean): string {
  // Portfolio tiles span 7 or 5 of 12 columns on desktop and the full row (or half) on mobile.
  if (layout === 'portfolio') return '(min-width: 768px) 60vw, 100vw';
  if (layout !== 'featured') {
    return '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw';
  }
  return isFeaturedPrimary ? '(min-width: 640px) 50vw, 100vw' : '(min-width: 640px) 25vw, 50vw';
}

export function GalleryItem({
  image,
  layout,
  priority = false,
  isFeaturedPrimary = false,
}: GalleryItemProps): React.JSX.Element {
  const t = useTranslations('hotsite');
  const photoTypeLabels: Record<'before' | 'after', string> = {
    before: t('gallery.beforeLabel'),
    after: t('gallery.afterLabel'),
  };

  // Three distinct sizing strategies, one per layout:
  // - masonry, with width/height captured (M18-S06): the tile's own natural aspect ratio — this
  //   is what produces the staggered look at all. The parent <a> (GalleryModule) controls the
  //   tile's *width* via a flex-basis class; this div just fills that at 100% and lets its own
  //   aspect-ratio drive height — no break-inside-avoid needed, that was for the earlier CSS
  //   `columns` technique, which flex-wrap (M18-S06/S07 follow-up) replaced.
  // - featured (M18-S07): no self-imposed box at all — GalleryModule places this tile into an
  //   explicit CSS Grid cell (grid-row/grid-column), and imposing a fixed aspect-ratio here would
  //   fight that placement instead of filling it.
  // - grid, or masonry without captured dimensions (a pre-M18-S06 image): a fixed aspect-square
  //   box. Square (not the earlier 4:3) crops far less off a portrait phone photo — a 3:4 source
  //   loses ~44% of its height cropped into a 4:3 landscape box, vs. ~25% into a square one — and
  //   matches the admin preview thumbnails in GalleryImageManager/BookingPhotoPicker, which were
  //   already aspect-square. The full, uncropped photo is always one click away via GalleryGrid's
  //   lightbox (object-fit: contain there, not cover), regardless of which strategy applies here.
  const useNaturalAspectRatio = layout === 'masonry' && image.width != null && image.height != null;

  const wrapperClassName = galleryItemWrapperClassName(layout, useNaturalAspectRatio);

  const wrapperStyle: React.CSSProperties = {
    borderRadius: 'var(--ba-radius)',
    ...(useNaturalAspectRatio ? { aspectRatio: `${image.width} / ${image.height}` } : {}),
  };

  return (
    <div className={wrapperClassName} style={wrapperStyle}>
      <Image
        src={image.url}
        // A visible caption already names the photo: repeating it as alt text is redundant for a
        // screen reader (axe `image-redundant-alt`), so a captioned photo carries an empty alt.
        alt={image.caption?.trim() ? '' : t('gallery.photoAlt')}
        fill
        loading={priority ? 'eager' : 'lazy'}
        priority={priority}
        sizes={galleryItemSizes(layout, isFeaturedPrimary)}
        className="object-cover"
      />
      {image.photoType && (
        <span className="absolute left-2 top-2 px-2 py-1 text-xs font-semibold" style={badgeStyle}>
          {photoTypeLabels[image.photoType]}
        </span>
      )}
      {image.caption && (
        <p className="absolute inset-x-0 bottom-0 truncate bg-[oklch(0%_0_0/0.5)] px-2 py-1 text-xs text-[oklch(100%_0_0)]">
          {image.caption}
        </p>
      )}
    </div>
  );
}
