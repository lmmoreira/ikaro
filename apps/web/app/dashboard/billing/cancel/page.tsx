import { getAccessToken } from '@/features/auth/get-access-token';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import { CancelSubscriptionPage } from '@/features/billing/components/CancelSubscriptionPage';

// The cancel confirmation of the subscription (UC-133, M26-S31). Like the billing page it reads the
// summary on the client (the one shared query), so this route reads nothing from the backend: the only
// server fact is the tenant's name for the question, taken from the session's own claims.
export default async function BillingCancelRoute(): Promise<React.JSX.Element> {
  const payload = decodeJwtPayload(await getAccessToken());
  return <CancelSubscriptionPage tenantName={payload.tenantName ?? ''} />;
}
