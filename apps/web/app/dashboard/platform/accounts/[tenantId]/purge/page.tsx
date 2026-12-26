import { PurgeJobPanel } from '@/features/billing/components/operator/accounts/PurgeJobPanel';

interface RouteProps {
  readonly params: Promise<{ tenantId: string }>;
  readonly searchParams: Promise<{ job?: string | string[] }>;
}

// The progress of one purge job: the link names the job (`?job=<purgeJobId>`), and the panel shows it
// only when that is the account's job (UC-149). A missing parameter is an empty id, never a guess.
export default async function PurgeRoute({
  params,
  searchParams,
}: RouteProps): Promise<React.JSX.Element> {
  const { tenantId } = await params;
  const { job } = await searchParams;
  return <PurgeJobPanel tenantId={tenantId} jobId={typeof job === 'string' ? job : ''} />;
}
