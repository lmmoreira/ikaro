import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { LayoutOwnerContext } from '@/features/platform/hotsite/default-layout';

// The owner's disabled call-to-action row has to start with valid texts (its schema needs a
// non-empty title and label), so they come from the manager's own locale; once the row is saved
// they are plain data and a later locale switch never rewrites them.
export function useLayoutOwnerContext(isPlatformOwner: boolean): LayoutOwnerContext {
  const t = useTranslations('dashboard.hotsitePage.layout.panels.trialSignupCta');
  const title = t('defaultTitle');
  const ctaLabel = t('defaultCtaLabel');

  return useMemo(
    () => ({ isPlatformOwner, trialSignupCtaDefault: { title, ctaLabel } }),
    [isPlatformOwner, title, ctaLabel],
  );
}
