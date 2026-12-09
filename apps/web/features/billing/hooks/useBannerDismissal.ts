import { useCallback, useContext } from 'react';
import { useTenant } from '@/providers/tenant-provider';
import type { BannerKind } from '../model/banner-state';
import { BannerDismissalContext } from './banner-dismissal-context';

export interface BannerDismissal {
  readonly isDismissed: (kind: BannerKind) => boolean;
  readonly dismiss: (kind: BannerKind) => void;
}

// The tenant comes from the section's `TenantProvider`, which sits below the dismissal provider, so
// the key is built here and never in the provider.
export function useBannerDismissal(): BannerDismissal {
  const value = useContext(BannerDismissalContext);
  const { tenantId } = useTenant();
  if (value === null) {
    throw new Error('useBannerDismissal must be used inside DismissedBannersProvider');
  }
  const { dismissed, dismiss } = value;

  const isDismissed = useCallback(
    (kind: BannerKind) => dismissed.has(`${tenantId}:${kind}`),
    [dismissed, tenantId],
  );
  const dismissKind = useCallback(
    (kind: BannerKind) => dismiss(`${tenantId}:${kind}`),
    [dismiss, tenantId],
  );
  return { isDismissed, dismiss: dismissKind };
}
