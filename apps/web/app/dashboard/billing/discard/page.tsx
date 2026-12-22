import { getAccessToken } from '@/features/auth/get-access-token';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import { DiscardTrialPage } from '@/features/billing/components/DiscardTrialPage';

// The discard confirmation of a never-paid tenant (UC-141, M27-S20). Like the cancel page it reads the
// summary on the client (the one shared query), so this route reads nothing from the backend: the only
// server fact is the tenant's name for the first line, taken from the session's own claims. The slug to
// type comes from the tenant provider, never from the URL.
export default async function BillingDiscardRoute(): Promise<React.JSX.Element> {
  const payload = decodeJwtPayload(await getAccessToken());
  return <DiscardTrialPage tenantName={payload.tenantName ?? ''} />;
}
