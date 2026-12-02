import { BillingPage } from '@/features/billing/components/BillingPage';
import { getTalkToUsHref } from '@/features/billing/utils/talk-to-us';

// The summary is read by the client page itself (one source, the shared query), so this route reads
// nothing on the server: a failed billing read can never take the dashboard shell down with it, and
// the page shows its own skeleton, retry and refresh error. The `?tab=` value is read on the client.
export default function BillingRoute(): React.JSX.Element {
  return <BillingPage talkToUsHref={getTalkToUsHref()} />;
}
