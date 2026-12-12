import { notFound } from 'next/navigation';
import { PriceScheduleForm } from '@/features/billing/components/operator/prices/PriceScheduleForm';
import { currencyOfCountry } from '@/features/billing/model/price-change';

interface RouteProps {
  readonly params: Promise<{ featureKey: string; countryCode: string; tier: string }>;
}

export default async function ScheduleRoute({ params }: RouteProps): Promise<React.JSX.Element> {
  const { featureKey, countryCode, tier } = await params;
  if (currencyOfCountry(countryCode) === null) notFound();
  return <PriceScheduleForm featureKey={featureKey} countryCode={countryCode} tier={tier} />;
}
