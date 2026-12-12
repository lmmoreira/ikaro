import { PriceCreateForm } from '@/features/billing/components/operator/prices/PriceCreateForm';

interface RouteProps {
  readonly searchParams: Promise<{ country?: string }>;
}

// A country the form does not sell in falls back to Brazil inside the form itself.
export default async function NewPriceRoute({
  searchParams,
}: RouteProps): Promise<React.JSX.Element> {
  const { country = 'BR' } = await searchParams;
  return <PriceCreateForm initialCountry={country} />;
}
