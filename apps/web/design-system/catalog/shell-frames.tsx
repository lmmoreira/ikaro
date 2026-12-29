import { Button } from '@/shared/components/ui/button';
import { PageHeader } from '@/shared/components/ui/page-header';
import { DashboardShell } from '@/shells/dashboard/components/DashboardShell';
import { DashboardTopbarStatusProvider } from '@/shells/dashboard/components/topbar-status-context';
import { CustomerShell } from '@/features/customer/components/CustomerShell';
import type { FeatureKey } from '@ikaro/types';
import { FIXTURE_TENANT_NAME, FIXTURE_TENANT_SLUG } from '../shells/harness';
import { StubbedSession } from './hotsite-stubs';
import { BffStub, type BffRoutes } from './patterns/bff-stub';

// The real shells around a page of sample content, for the `Shells/` stories (TD78 Story 12). A shell
// wraps a page, so the stories give it one; the content is a plain card, the shell is the subject.
// The shell is the same component the app mounts; only the providers a layout supplies (the
// topbar status the pages write into) and the network are stood in for.

const USER_NAME = 'Camila Duarte';

// `heading` draws the title as the page's own level-one heading (`PageHeader`), as a customer account
// page does. The dashboard has none to draw: its topbar carries the page's `h1`.
export function SamplePage({
  title = 'Conteúdo da página',
  heading = false,
}: {
  readonly title?: string;
  readonly heading?: boolean;
}): React.JSX.Element {
  return (
    <div className="rounded-xl border border-border bg-white p-4">
      {heading ? (
        <PageHeader title={title} />
      ) : (
        <p className="text-sm font-semibold text-gray-900">{title}</p>
      )}
      <p className="mt-1 text-sm text-muted-foreground">
        O conteúdo de cada tela entra aqui, dentro do espaço principal da estrutura.
      </p>
      {/* A page has controls of its own: the skip link lands before them, and Tab goes on to them. */}
      <Button variant="outline" size="sm" className="mt-3">
        Ação da página
      </Button>
    </div>
  );
}

interface DashboardFrameProps {
  readonly userRole?: 'STAFF' | 'MANAGER';
  readonly isPlatformOwner?: boolean;
  readonly operational?: boolean;
  readonly lockedFeatures?: readonly FeatureKey[];
  readonly leadFormEnabled?: boolean;
  readonly routes?: BffRoutes;
  readonly children?: React.ReactNode;
}

export function DashboardFrame({
  userRole = 'MANAGER',
  isPlatformOwner = false,
  operational = true,
  lockedFeatures = [],
  leadFormEnabled = true,
  routes = {},
  children = <SamplePage />,
}: DashboardFrameProps): React.JSX.Element {
  return (
    <BffStub routes={routes}>
      <DashboardTopbarStatusProvider>
        <DashboardShell
          tenantName={FIXTURE_TENANT_NAME}
          tenantSlug={FIXTURE_TENANT_SLUG}
          userName={USER_NAME}
          role={userRole}
          leadFormEnabled={leadFormEnabled}
          lockedFeatures={lockedFeatures}
          operational={operational}
          isPlatformOwner={isPlatformOwner}
        >
          {children}
        </DashboardShell>
      </DashboardTopbarStatusProvider>
    </BffStub>
  );
}

export function CustomerFrame({
  children = <SamplePage heading />,
}: {
  readonly children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <BffStub routes={{}}>
      <StubbedSession>
        <CustomerShell
          tenantName={FIXTURE_TENANT_NAME}
          tenantSlug={FIXTURE_TENANT_SLUG}
          userName={USER_NAME}
        >
          {children}
        </CustomerShell>
      </StubbedSession>
    </BffStub>
  );
}
