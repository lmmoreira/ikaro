import { headers } from 'next/headers';
import { createTranslator } from 'next-intl';
import { TopbarCreateButton } from '@/shells/dashboard/components/TopbarCreateButton';
import { DashboardLayoutShell } from '@/shells/dashboard/components/DashboardLayoutShell';
import { getAccessToken } from '@/features/auth/get-access-token';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import { loadDashboardShellContext } from '@/shells/dashboard/model/dashboard-shell-context';
import { resolveTeamCreateAction } from '@/shells/dashboard/model/team-route';

interface TeamLayoutProps {
  readonly children: React.ReactNode;
}

export default async function TeamLayout({
  children,
}: TeamLayoutProps): Promise<React.JSX.Element> {
  const token = await getAccessToken();
  const payload = decodeJwtPayload(token);
  const hdrs = await headers();
  const pathname = hdrs.get('x-pathname') ?? '/dashboard/team';
  const shell = await loadDashboardShellContext(token, payload);
  const t = createTranslator<IntlMessages, 'dashboard.teamPage'>({
    locale: shell.locale,
    messages: shell.messages as IntlMessages,
    namespace: 'dashboard.teamPage',
  });
  const createAction = resolveTeamCreateAction(pathname, t('invite'));

  return (
    <DashboardLayoutShell
      shell={shell}
      topbarAction={
        createAction ? (
          <TopbarCreateButton href={createAction.href} label={createAction.label} />
        ) : null
      }
    >
      {children}
    </DashboardLayoutShell>
  );
}
