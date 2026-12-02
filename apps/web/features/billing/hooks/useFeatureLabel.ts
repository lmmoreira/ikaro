import { useTranslations } from 'next-intl';
import type { BillingSummaryItemDto } from '@ikaro/types';

type FeatureKey = BillingSummaryItemDto['featureKey'];
type FeatureTier = BillingSummaryItemDto['tier'];

// A feature's name with its tier when it has one: "Hotsite" (a single-tier feature) or "Chatbot ·
// Básico" in a plan row, "Chatbot (Básico)" inside a sentence.
export function useFeatureLabel(): (
  featureKey: FeatureKey,
  tier: FeatureTier,
  style: 'row' | 'sentence',
) => string {
  const t = useTranslations('dashboard.billing');
  return (featureKey, tier, style) => {
    const name = t(`features.${featureKey}`);
    if (tier === 'STANDARD') return name;
    const tierName = t(`tiers.${tier}`);
    return style === 'row' ? `${name} · ${tierName}` : `${name} (${tierName})`;
  };
}
