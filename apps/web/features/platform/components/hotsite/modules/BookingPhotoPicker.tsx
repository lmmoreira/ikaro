'use client';

import { Label } from '@/shared/components/ui/label';
import { NativeSelect } from '@/shared/components/ui/native-select';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GalleryImage } from '@ikaro/types';
import { getBooking, listBookings } from '@/features/booking/api/booking';
import { featureBookingPhoto } from '@/features/platform/api/tenant-settings';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { BookingPhotoThumbnailGroup } from './BookingPhotoThumbnailGroup';
import { Button } from '@/shared/components/ui/button';

interface BookingPhotoPickerProps {
  readonly onPick: (image: GalleryImage, previewUrl: string) => void;
  readonly onClose: () => void;
}

interface BookingCandidate {
  readonly bookingId: string;
  readonly contactName: string;
  readonly scheduledAt: string;
}

interface BookingPhotos {
  readonly bookingId: string;
  readonly beforeUrls: readonly string[];
  readonly beforePaths: readonly string[];
  readonly afterUrls: readonly string[];
  readonly afterPaths: readonly string[];
}

// Inline expandable panel (not a modal — no Dialog primitive exists in this codebase yet, and
// the rest of the Layout tab already establishes an inline-expansion pattern over modals for
// "Configurar"). Browses COMPLETED bookings via the existing staff booking-list/detail
// endpoints (no new backend reads needed), then features a chosen photo via the existing
// POST /tenants/hotsite/gallery/feature-booking-photo endpoint.
export function BookingPhotoPicker({
  onPick,
  onClose,
}: BookingPhotoPickerProps): React.JSX.Element {
  const t = useTranslations('dashboard.hotsitePage.layout.gallery.picker');
  const locale = useResolvedLocale();
  const { formatDate } = useFormatting();
  const [candidates, setCandidates] = useState<readonly BookingCandidate[] | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [photos, setPhotos] = useState<BookingPhotos | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  // Captured from the thumbnail <img> the browser already fetched to display — no extra network
  // request. Keyed by the display URL (not the storage path — that's only known once picked).
  // Reactive (not a plain mutable Map) so the pick buttons below can disable themselves until a
  // thumbnail's dimensions actually land — a fast click right after mount could otherwise fire
  // handlePick before the corresponding onLoad event, silently persisting the image with no
  // width/height (M18-S06 requires every picker-added image to carry them; Codex review, PR #329).
  const [photoDimensions, setPhotoDimensions] = useState(
    () => new Map<string, { width: number; height: number }>(),
  );

  function handleThumbnailLoad(url: string, event: React.SyntheticEvent<HTMLImageElement>): void {
    const img = event.currentTarget;
    setPhotoDimensions((prev) =>
      new Map(prev).set(url, { width: img.naturalWidth, height: img.naturalHeight }),
    );
  }

  useEffect(() => {
    let cancelled = false;
    listBookings({ status: 'COMPLETED', limit: 50 })
      .then((res) => {
        if (cancelled) return;
        setCandidates(
          res.items.map((b) => ({
            bookingId: b.bookingId,
            contactName: b.contactName,
            scheduledAt: b.scheduledAt,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // No reset to null when deselecting — the render guard below (`photos?.bookingId ===
    // selectedBookingId`) already hides stale photos once selectedBookingId changes or is
    // cleared, without a synchronous setState in the effect body
    // (react-hooks/set-state-in-effect). Tagging the result with its own bookingId is what
    // prevents a stale flash when switching directly from one booking to another.
    if (!selectedBookingId) return;
    let cancelled = false;
    getBooking(selectedBookingId)
      .then((detail) => {
        if (cancelled) return;
        setPhotos({
          bookingId: selectedBookingId,
          beforeUrls: detail.beforeServicePhotoUrls,
          beforePaths: detail.beforeServicePhotoPaths,
          afterUrls: detail.afterServicePhotoUrls,
          afterPaths: detail.afterServicePhotoPaths,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setPhotos({
            bookingId: selectedBookingId,
            beforeUrls: [],
            beforePaths: [],
            afterUrls: [],
            afterPaths: [],
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBookingId]);

  const currentPhotos = photos?.bookingId === selectedBookingId ? photos : null;

  async function handlePick(photoType: 'before' | 'after', index: number): Promise<void> {
    if (!selectedBookingId || !currentPhotos) return;
    const filePath =
      photoType === 'before' ? currentPhotos.beforePaths[index] : currentPhotos.afterPaths[index];
    if (!filePath) return;
    const thumbnailUrl =
      photoType === 'before' ? currentPhotos.beforeUrls[index] : currentPhotos.afterUrls[index];
    const dimensions = photoDimensions.get(thumbnailUrl);

    setPicking(true);
    setPickError(null);
    try {
      const result = await featureBookingPhoto({
        bookingId: selectedBookingId,
        photoType,
        filePath,
      });
      onPick(
        {
          url: result.filePath,
          source: 'booking',
          bookingId: selectedBookingId,
          photoType: result.photoType,
          width: dimensions?.width,
          height: dimensions?.height,
        },
        result.url,
      );
    } catch (err) {
      setPickError(resolveErrorMessageFromApiError(err, locale));
    } finally {
      setPicking(false);
    }
  }

  const hasPhotos =
    currentPhotos && (currentPhotos.beforeUrls.length > 0 || currentPhotos.afterUrls.length > 0);

  return (
    <div className="rounded-md border border-gray-200 bg-surface-panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-sm font-semibold text-gray-900">{t('title')}</h4>
        <Button
          type="button"
          data-testid="booking-photo-picker-close"
          onClick={onClose}
          variant="link-muted"
          size="inline"
        >
          {t('closeLabel')}
        </Button>
      </div>

      {pickError && (
        <div className="mb-3">
          <FeedbackMessage title={pickError} testId="booking-photo-picker-error" />
        </div>
      )}

      {candidates === null && <p className="text-sm text-gray-500">{t('loadingLabel')}</p>}

      {candidates !== null && candidates.length === 0 && (
        <p className="text-sm text-gray-500">{t('emptyLabel')}</p>
      )}

      {candidates !== null && candidates.length > 0 && (
        <div className="mb-3">
          <Label
            htmlFor="booking-photo-picker-select"
            className="mb-1 text-xs font-normal text-gray-600"
          >
            {t('selectBookingLabel')}
          </Label>
          <NativeSelect
            id="booking-photo-picker-select"
            data-testid="booking-photo-picker-select"
            value={selectedBookingId ?? ''}
            onChange={(event) => setSelectedBookingId(event.target.value || null)}
          >
            <option value="">—</option>
            {candidates.map((c) => (
              <option key={c.bookingId} value={c.bookingId}>
                {c.contactName} — {formatDate(new Date(c.scheduledAt))}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {selectedBookingId && currentPhotos && !hasPhotos && (
        <p className="text-sm text-gray-500">{t('noPhotosLabel')}</p>
      )}

      {selectedBookingId && currentPhotos && hasPhotos && (
        <div className="grid grid-cols-3 gap-3" data-testid="booking-photo-picker-grid">
          <BookingPhotoThumbnailGroup
            urls={currentPhotos.beforeUrls}
            label={t('beforeLabel')}
            picking={picking}
            photoDimensions={photoDimensions}
            onPick={(index) => {
              void handlePick('before', index);
            }}
            onThumbnailLoad={handleThumbnailLoad}
          />
          <BookingPhotoThumbnailGroup
            urls={currentPhotos.afterUrls}
            label={t('afterLabel')}
            picking={picking}
            photoDimensions={photoDimensions}
            onPick={(index) => {
              void handlePick('after', index);
            }}
            onThumbnailLoad={handleThumbnailLoad}
          />
        </div>
      )}
    </div>
  );
}
