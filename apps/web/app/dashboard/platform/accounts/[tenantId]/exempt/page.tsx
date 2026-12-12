import { AccountActionPage } from '@/features/billing/components/operator/accounts/AccountActionPage';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import { getAccessToken } from '@/features/auth/get-access-token';

interface RouteProps {
  readonly params: Promise<{ tenantId: string }>;
}

export default async function ExemptRoute({ params }: RouteProps): Promise<React.JSX.Element> {
  const { tenantId } = await params;
  const payload = decodeJwtPayload(await getAccessToken());
  return (
    <AccountActionPage tenantId={tenantId} action="exempt" actorName={payload.userName ?? ''} />
  );
}
