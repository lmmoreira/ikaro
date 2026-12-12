import { notFound } from 'next/navigation';
import { PriceAdjustPage } from '@/features/billing/components/operator/prices/PriceAdjustPage';
import { currencyOfCountry } from '@/features/billing/model/price-change';

interface RouteProps {
  readonly searchParams: Promise<{ country?: string }>;
}

export default async function AdjustRoute({
  searchParams,
}: RouteProps): Promise<React.JSX.Element> {
  const { country = 'BR' } = await searchParams;
  if (currencyOfCountry(country) === null) notFound();
  return <PriceAdjustPage countryCode={country} />;
}
