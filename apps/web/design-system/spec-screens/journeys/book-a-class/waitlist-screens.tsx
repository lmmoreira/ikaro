import {
  AGENDA,
  CUSTOMER,
  FILLED_CONFIRM,
  FILLED_WAITLIST,
  GUEST,
  on,
  type Definition,
} from './define';
import { OPEN_SESSION } from './studio.fixture';
import {
  WaitlistConfirmScreen,
  WaitlistDuplicateScreen,
  WaitlistJoinedScreen,
  WaitlistLoginScreen,
  WaitlistUnavailableScreen,
} from './waitlist';

// The waitlist screens (UC-090).

const WAITLIST = '03-waitlist.html';
export const LOGIN_REQUIRED = '03c-waitlist-login-required.html';
const WAITLIST_CONFIRM = '03e-waitlist-confirm.html';
const WAITLIST_STATUS = 'GuestClassWaitlistStatus';

export const WAITLIST_SCREENS: readonly Definition[] = [
  {
    file: WAITLIST,
    title: 'Fila de espera',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: { [on('other-classes')]: AGENDA, [on('join-again')]: '03b-waitlist-error.html' },
    screen: () => <WaitlistJoinedScreen canRejoin />,
  },
  {
    file: '03b-waitlist-error.html',
    title: 'Fila de espera: já inscrito',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: { [on('other-classes')]: AGENDA },
    screen: () => <WaitlistDuplicateScreen />,
  },
  {
    file: LOGIN_REQUIRED,
    title: 'Fila de espera: entrar',
    frame: GUEST,
    gap: WAITLIST_STATUS,
    actions: { [on('sign-in')]: WAITLIST_CONFIRM, [on('other-classes')]: AGENDA },
    screen: () => <WaitlistLoginScreen />,
  },
  {
    file: WAITLIST_CONFIRM,
    title: 'Fila de espera: confirmar com contrato',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: {
      [on('join')]: WAITLIST,
      [on('other-classes')]: AGENDA,
      [on('without-contract')]: '03f-waitlist-confirm-pay-per-class.html',
      [on('without-any')]: '03g-waitlist-unavailable.html',
    },
    screen: () => <WaitlistConfirmScreen contract />,
  },
  {
    file: '03f-waitlist-confirm-pay-per-class.html',
    title: 'Fila de espera: confirmar aula avulsa',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: { [on('join')]: WAITLIST, [on('other-classes')]: AGENDA },
    screen: () => <WaitlistConfirmScreen contract={false} />,
  },
  {
    file: '03g-waitlist-unavailable.html',
    title: 'Fila de espera: indisponível',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: { [on('other-classes')]: AGENDA },
    screen: () => <WaitlistUnavailableScreen />,
  },
  {
    file: FILLED_WAITLIST,
    title: 'Fila de espera: turma que lotou',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: { [on('other-classes')]: AGENDA },
    screen: () => <WaitlistJoinedScreen session={OPEN_SESSION} />,
  },
  {
    file: FILLED_CONFIRM,
    title: 'Fila de espera: confirmar, turma que lotou',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: {
      [on('join')]: FILLED_WAITLIST,
      [on('other-classes')]: AGENDA,
      [on('without-contract')]: '03i-waitlist-confirm-pay-per-class-filled-session.html',
      [on('without-any')]: '03j-waitlist-unavailable-filled-session.html',
    },
    screen: () => <WaitlistConfirmScreen contract session={OPEN_SESSION} />,
  },
  {
    file: '03i-waitlist-confirm-pay-per-class-filled-session.html',
    title: 'Fila de espera: confirmar aula avulsa, turma que lotou',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: { [on('join')]: FILLED_WAITLIST, [on('other-classes')]: AGENDA },
    screen: () => <WaitlistConfirmScreen contract={false} session={OPEN_SESSION} />,
  },
  {
    file: '03j-waitlist-unavailable-filled-session.html',
    title: 'Fila de espera: indisponível, turma que lotou',
    frame: CUSTOMER,
    gap: WAITLIST_STATUS,
    actions: { [on('other-classes')]: AGENDA },
    screen: () => <WaitlistUnavailableScreen session={OPEN_SESSION} />,
  },
];
