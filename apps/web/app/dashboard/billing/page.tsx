import { getAccessToken } from '@/features/auth/get-access-token';
import { fetchBillingSummary } from '@/features/billing/api/billing.server';
import { BillingPage } from '@/features/billing/components/BillingPage';
import { getTalkToUsHref } from '@/features/billing/utils/talk-to-us';

// The summary is read here, on the server, and handed to the page as its first answer. A failed read
// hands it nothing: the page then reads the summary itself and shows its own retry, so a billing
// failure never takes the dashboard shell down with it. The `?tab=` value is read on the client.
export default async function BillingRoute(): Promise<React.JSX.Element> {
  const token = await getAccessToken();
  const read = await fetchBillingSummary(token);

  return (
    <BillingPage
      initialSummary={read.ok ? read.summary : undefined}
      talkToUsHref={getTalkToUsHref()}
    />
  );
}
