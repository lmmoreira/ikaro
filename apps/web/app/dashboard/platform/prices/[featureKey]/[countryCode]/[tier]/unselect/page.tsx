import { notFound } from 'next/navigation';
import { PriceUnselectConfirm } from '@/features/billing/components/operator/prices/PriceUnselectConfirm';
import { currencyOfCountry } from '@/features/billing/model/price-change';

interface RouteProps {
  readonly params: Promise<{ featureKey: string; countryCode: string; tier: string }>;
}

export default async function UnselectRoute({ params }: RouteProps): Promise<React.JSX.Element> {
  const { featureKey, countryCode, tier } = await params;
  if (currencyOfCountry(countryCode) === null) notFound();
  return <PriceUnselectConfirm featureKey={featureKey} countryCode={countryCode} tier={tier} />;
}
