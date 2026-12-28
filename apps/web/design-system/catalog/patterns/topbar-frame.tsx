import { Topbar } from '@/shells/dashboard/components/Topbar';
import { DashboardTopbarStatusProvider } from '@/shells/dashboard/components/topbar-status-context';
import { FIXTURE_TENANT_NAME } from '../../shells/harness';

// The dashboard chrome a detail, form or confirmation screen talks to: the real topbar and the real
// status provider the screen writes its back arrow, title and status badge into (TD78 Story 11). The
// sidebar and bottom bar are left out on purpose: they are the shell's business (Story 12) and a
// pattern says nothing about them.
export function TopbarFrame({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <DashboardTopbarStatusProvider>
      <div className="max-w-5xl rounded-xl border border-border bg-surface-app">
        <Topbar tenantName={FIXTURE_TENANT_NAME} userName="Camila Duarte" />
        <main className="p-4 lg:p-6">{children}</main>
      </div>
    </DashboardTopbarStatusProvider>
  );
}
