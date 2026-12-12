import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { createTranslator } from 'next-intl';
import { Button } from '@/shared/components/ui/button';
import { DashboardLayoutShell } from '@/shells/dashboard/components/DashboardLayoutShell';
import { getAccessToken } from '@/features/auth/get-access-token';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import { loadDashboardShellContext } from '@/shells/dashboard/model/dashboard-shell-context';
import { resolvePlatformCreateAction } from '@/shells/dashboard/model/platform-route';

interface PlatformLayoutProps {
  readonly children: React.ReactNode;
}

// "Somente Ikaro" (M26-S42): the platform owner's own pages. Only the backend knows who the owner is
// (`isPlatformOwner`, read once for the shell); for anyone else the whole subtree is a plain not-found,
// so the section's existence is not revealed. Staff never get here (the proxy keeps them out).
export default async function PlatformLayout({
  children,
}: PlatformLayoutProps): Promise<React.JSX.Element> {
  const token = await getAccessToken();
  const payload = decodeJwtPayload(token);
  const hdrs = await headers();
  const pathname = hdrs.get('x-pathname') ?? '/dashboard/platform';
  const shell = await loadDashboardShellContext(token, payload);
  if (!shell.isPlatformOwner) notFound();

  const t = createTranslator<IntlMessages, 'dashboard.platform.prices'>({
    locale: shell.locale,
    messages: shell.messages as IntlMessages,
    namespace: 'dashboard.platform.prices',
  });
  const createAction = resolvePlatformCreateAction(pathname, t('new.action'));

  return (
    <DashboardLayoutShell
      shell={shell}
      topbarAction={
        createAction ? (
          <Button asChild size="sm" className="topbar-create-btn hidden lg:inline-flex">
            <Link href={createAction.href}>+ {createAction.label}</Link>
          </Button>
        ) : null
      }
    >
      {children}
    </DashboardLayoutShell>
  );
}
