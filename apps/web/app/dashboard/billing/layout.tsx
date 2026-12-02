import { getAccessToken } from '@/features/auth/get-access-token';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import { DashboardSectionShell } from '@/shells/dashboard/components/DashboardSectionShell';
import { loadDashboardShellContext } from '@/shells/dashboard/model/dashboard-shell-context';

interface BillingLayoutProps {
  readonly children: React.ReactNode;
}

// The billing page is the one dashboard page a suspended manager reaches: the redirect helper in
// `loadDashboardShellContext` lets a manager through here and nowhere else.
export default async function BillingLayout({
  children,
}: BillingLayoutProps): Promise<React.JSX.Element> {
  const token = await getAccessToken();
  const payload = decodeJwtPayload(token);
  const shell = await loadDashboardShellContext(token, payload);

  return <DashboardSectionShell shell={shell}>{children}</DashboardSectionShell>;
}
