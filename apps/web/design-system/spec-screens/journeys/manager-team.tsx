import { waitFor, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { StaffErrorCode, type StaffListItem, type StaffResponse } from '@ikaro/types';
import { DeactivateConfirmPage } from '@/features/staff/components/team/DeactivateConfirmPage';
import { InviteForm } from '@/features/staff/components/team/InviteForm';
import { StaffDetailPage } from '@/features/staff/components/team/StaffDetailPage';
import { TeamListPage } from '@/features/staff/components/team/TeamListPage';
import type { SpecJourney, SpecScreen } from '../spec-journey';

// The `manager/equipe` journey (UC-028 to UC-031). The member the flows act on is `staff-1`, the one
// the generated detail frame is titled after.

const ME = 'staff-me';

const MEMBERS: readonly StaffListItem[] = [
  {
    id: ME,
    name: 'Camila Duarte',
    email: 'camila@lavarapido.example',
    role: 'MANAGER',
    isActive: true,
    status: 'ACTIVE',
    createdAt: '2025-11-03T12:00:00.000Z',
  },
  {
    id: 'staff-1',
    name: 'Marina Souza',
    email: 'marina@lavarapido.example',
    role: 'STAFF',
    isActive: true,
    status: 'ACTIVE',
    createdAt: '2025-11-03T12:00:00.000Z',
  },
  {
    id: 'staff-2',
    name: 'Rafael Lima',
    email: 'rafael@lavarapido.example',
    role: 'STAFF',
    isActive: true,
    status: 'PENDING',
    createdAt: '2025-11-03T12:00:00.000Z',
  },
  {
    id: 'staff-3',
    name: 'Bruno Alves',
    email: 'bruno@lavarapido.example',
    role: 'STAFF',
    isActive: false,
    status: 'DEACTIVATED',
    createdAt: '2025-11-03T12:00:00.000Z',
  },
];

const MEMBER: StaffResponse = {
  id: 'staff-1',
  name: 'Marina Souza',
  email: 'marina@lavarapido.example',
  role: 'STAFF',
  isActive: true,
  createdAt: '2025-11-03T12:00:00.000Z',
};

const TEAM = '/dashboard/team';
const LIST = '01-team-list.html';

async function sendInvite(container: HTMLElement): Promise<void> {
  const canvas = within(container);
  await userEvent.type(canvas.getByTestId('invite-first-name-input'), 'Marina');
  await userEvent.type(canvas.getByTestId('invite-last-name-input'), 'Souza');
  await userEvent.type(canvas.getByTestId('invite-email-input'), MEMBER.email);
  await userEvent.click(canvas.getByTestId('invite-submit-desktop'));
  await canvas.findByText('Já existe um membro da equipe com este e-mail neste estabelecimento.');
  (document.activeElement as HTMLElement | null)?.blur();
}

async function confirmDeactivation(container: HTMLElement): Promise<void> {
  const [confirm] = container.querySelectorAll<HTMLButtonElement>('button[type="submit"]');
  await userEvent.click(confirm);
  await waitFor(() => within(container).getByTestId('page-feedback'));
}

const INVITE_ACTIONS = {
  '[data-testid="invite-submit-desktop"]': LIST,
  '[data-testid="invite-submit-mobile"]': LIST,
};

function deactivation(file: string, title: string, code?: string): SpecScreen {
  return {
    file,
    title,
    frame: { role: 'manager', route: `${TEAM}/staff-1/deactivate` },
    element: () => <DeactivateConfirmPage staff={MEMBER} />,
    ...(code === undefined
      ? {
          actions: {
            'form button[type="submit"]': LIST,
            'form button[type="button"]': LIST,
          },
        }
      : {
          bff: {
            'PATCH /staff/staff-1/deactivate': {
              status: code === StaffErrorCode.SELF_DEACTIVATION ? 403 : 409,
              data: { code },
            },
          },
          play: confirmDeactivation,
        }),
  };
}

export const MANAGER_TEAM: SpecJourney = {
  id: 'manager/equipe',
  directory: 'prototypes/manager/team',
  routes: {
    [TEAM]: LIST,
    [`${TEAM}/invite`]: '02-invite-form.html',
    [`${TEAM}/staff-1`]: '04-staff-detail-edit.html',
    [`${TEAM}/staff-1/deactivate`]: '03-deactivate-confirm.html',
  },
  screens: [
    {
      file: LIST,
      title: 'Equipe',
      frame: { role: 'manager', route: TEAM },
      element: () => <TeamListPage members={MEMBERS} currentStaffId={ME} hasMore={false} />,
    },
    {
      file: '02-invite-form.html',
      title: 'Convidar membro',
      frame: { role: 'manager', route: `${TEAM}/invite` },
      element: () => <InviteForm />,
      actions: INVITE_ACTIONS,
    },
    {
      file: '02b-invite-error.html',
      title: 'Convidar membro: e-mail já cadastrado',
      frame: { role: 'manager', route: `${TEAM}/invite` },
      element: () => <InviteForm />,
      bff: {
        'POST /staff/invite': { status: 409, data: { code: StaffErrorCode.ALREADY_EXISTS } },
      },
      play: sendInvite,
      actions: INVITE_ACTIONS,
    },
    deactivation('03-deactivate-confirm.html', 'Desativar membro'),
    deactivation(
      '03b-deactivate-self-error.html',
      'Desativar membro: a própria conta',
      StaffErrorCode.SELF_DEACTIVATION,
    ),
    deactivation(
      '03c-deactivate-lastmanager-error.html',
      'Desativar membro: último gerente',
      StaffErrorCode.LAST_ACTIVE_MANAGER,
    ),
    {
      file: '04-staff-detail-edit.html',
      title: 'Editar membro',
      frame: { role: 'manager', route: `${TEAM}/staff-1` },
      element: () => <StaffDetailPage staff={MEMBER} />,
      actions: {
        '[data-testid="staff-detail-save-desktop"]': LIST,
        '[data-testid="staff-detail-save-mobile"]': LIST,
      },
    },
  ],
};
