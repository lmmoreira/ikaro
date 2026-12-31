import type { SpecFrame, SpecJourney, SpecScreen } from '../spec-journey';
import { GuestAccessScreen, SignInScreen } from './book-a-class/access';
import { AgendaScreen } from './book-a-class/agenda';
import { JourneyCopy } from './book-a-class/copy';
import {
  AGENDA_PATH,
  FULL_WAITLIST_PATH,
  OPEN_ACCESS_PATH,
  OPEN_SESSION,
} from './book-a-class/studio.fixture';
import {
  MemberAccessScreen,
  MemberConfirmedScreen,
  RequestReceivedScreen,
} from './book-a-class/member';
import {
  ConfirmedScreen,
  ExpiredScreen,
  FilledScreen,
  PendingScreen,
  VerificationSentScreen,
} from './book-a-class/outcomes';
import { ProfileScreen } from './book-a-class/profile';
import {
  WaitlistDuplicateScreen,
  WaitlistJoinedScreen,
  WaitlistLoginScreen,
} from './book-a-class/waitlist';

// The planned `guest/book-a-class` journey (UC-085 to UC-090, UC-097). Its M24 components do not
// exist, so every screen says which one it stands for.

const GUEST: SpecFrame = { session: 'signed-out', tenant: 'studio', route: AGENDA_PATH };
const CUSTOMER: SpecFrame = { session: 'customer', tenant: 'studio', route: AGENDA_PATH };

const AGENDA = '01-class-agenda.html';
const ACCESS = '02-class-access.html';
const SIGN_IN = '02f-class-access-sign-in.html';
const WAITLIST = '03-waitlist.html';
const FILLED_WAITLIST = '03d-waitlist-filled-session.html';
const LOGIN_REQUIRED = '03c-waitlist-login-required.html';

const AGENDA_PAGE = 'GuestClassAgendaPage';
const ACCESS_FLOW = 'GuestClassAccessFlow';
const VERIFICATION = 'GuestClassVerificationPending';
const WAITLIST_STATUS = 'GuestClassWaitlistStatus';

const on = (testId: string): string => `[data-testid="${testId}"]`;

interface Definition extends Omit<SpecScreen, 'element'> {
  readonly screen: () => React.ReactElement;
}

function define({ screen: Screen, ...rest }: Definition): SpecScreen {
  return {
    ...rest,
    element: () => (
      <JourneyCopy>
        <Screen />
      </JourneyCopy>
    ),
  };
}

const ACCESS_ACTIONS = {
  [on('way-member')]: SIGN_IN,
  [on('way-guest')]: ACCESS,
  [on('back')]: AGENDA,
  [on('send-link')]: '02b-verification-sent.html',
};

const AGENDA_SCREENS: readonly Definition[] = [
  {
    file: AGENDA,
    title: 'Agenda de turmas',
    frame: GUEST,
    gap: AGENDA_PAGE,
    screen: () => <AgendaScreen state="ready" />,
  },
  {
    file: '01a-class-agenda-loading.html',
    title: 'Agenda de turmas: carregando',
    frame: GUEST,
    gap: AGENDA_PAGE,
    screen: () => <AgendaScreen state="loading" />,
  },
  {
    file: '01b-class-agenda-empty.html',
    title: 'Agenda de turmas: sem aulas',
    frame: GUEST,
    gap: AGENDA_PAGE,
    screen: () => <AgendaScreen state="empty" />,
  },
  {
    file: '01c-class-agenda-error.html',
    title: 'Agenda de turmas: falha ao carregar',
    frame: GUEST,
    gap: AGENDA_PAGE,
    screen: () => <AgendaScreen state="error" />,
  },
];

const ACCESS_SCREENS: readonly Definition[] = [
  {
    file: ACCESS,
    title: 'Reserva de vaga',
    frame: GUEST,
    gap: ACCESS_FLOW,
    actions: ACCESS_ACTIONS,
    screen: () => <GuestAccessScreen state="ready" />,
  },
  {
    file: '02a-class-access-invalid.html',
    title: 'Reserva de vaga: e-mail inválido',
    frame: GUEST,
    gap: ACCESS_FLOW,
    actions: ACCESS_ACTIONS,
    screen: () => <GuestAccessScreen state="invalid" />,
  },
  {
    file: '02a2-class-access-submitting.html',
    title: 'Reserva de vaga: enviando',
    frame: GUEST,
    gap: ACCESS_FLOW,
    screen: () => <GuestAccessScreen state="submitting" />,
  },
  {
    file: SIGN_IN,
    title: 'Reserva de vaga: entrar',
    frame: GUEST,
    gap: ACCESS_FLOW,
    actions: {
      ...ACCESS_ACTIONS,
      [on('sign-in')]: '02b2-class-access-contract.html',
      [on('sign-in-no-contract')]: '02b3-class-access-pay-per-class.html',
    },
    screen: () => <SignInScreen />,
  },
  {
    file: '02b2-class-access-contract.html',
    title: 'Reserva de vaga: com contrato',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    actions: {
      [on('back')]: AGENDA,
      [on('confirm')]: '02b6-contract-confirmed.html',
    },
    screen: () => <MemberAccessScreen contract />,
  },
  {
    file: '02b3-class-access-pay-per-class.html',
    title: 'Reserva de vaga: aula avulsa',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    actions: {
      [on('back')]: AGENDA,
      [on('confirm')]: '02b4-pay-per-class-received.html',
      [on('below-threshold')]: '02b5-pay-per-class-confirmed.html',
    },
    screen: () => <MemberAccessScreen contract={false} />,
  },
  {
    file: '02b4-pay-per-class-received.html',
    title: 'Solicitação recebida',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    screen: () => <RequestReceivedScreen />,
  },
  {
    file: '02b5-pay-per-class-confirmed.html',
    title: 'Vaga confirmada',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    screen: () => <MemberConfirmedScreen />,
  },
  {
    file: '02b6-contract-confirmed.html',
    title: 'Vaga confirmada: com contrato',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    screen: () => <MemberConfirmedScreen contract />,
  },
];

const VERIFICATION_SCREENS: readonly Definition[] = [
  {
    file: '02b-verification-sent.html',
    title: 'Confira seu e-mail',
    frame: GUEST,
    gap: VERIFICATION,
    actions: {
      '[data-result="confirmed"]': '02c-guest-verified.html',
      '[data-result="pending"]': '02c2-guest-pending-approval.html',
      '[data-result="expired"]': '02d-guest-verification-expired.html',
      '[data-result="filled"]': '02e-guest-session-filled.html',
    },
    screen: () => <VerificationSentScreen />,
  },
  {
    file: '02c-guest-verified.html',
    title: 'Vagas confirmadas',
    frame: GUEST,
    gap: VERIFICATION,
    screen: () => <ConfirmedScreen />,
  },
  {
    file: '02c2-guest-pending-approval.html',
    title: 'Aguardando aprovação',
    frame: GUEST,
    gap: VERIFICATION,
    screen: () => <PendingScreen />,
  },
  {
    file: '02d-guest-verification-expired.html',
    title: 'Link expirado',
    frame: GUEST,
    gap: VERIFICATION,
    actions: { [on('back')]: AGENDA },
    screen: () => <ExpiredScreen />,
  },
  {
    file: '02e-guest-session-filled.html',
    title: 'A turma lotou',
    frame: GUEST,
    gap: VERIFICATION,
    actions: { [on('back')]: AGENDA, [on('sign-in')]: FILLED_WAITLIST },
    screen: () => <FilledScreen />,
  },
];

const OTHER_SCREENS: readonly Definition[] = [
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
    actions: { [on('sign-in')]: WAITLIST, [on('other-classes')]: AGENDA },
    screen: () => <WaitlistLoginScreen />,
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
    file: '04-business-profile.html',
    title: 'O estúdio',
    frame: GUEST,
    gap: 'BusinessProfilePage (escopo em aberto: sem caso de uso)',
    actions: { [on('see-agenda')]: AGENDA },
    screen: () => <ProfileScreen />,
  },
];

export const GUEST_BOOK_A_CLASS: SpecJourney = {
  id: 'guest/book-a-class',
  directory: 'prototypes/guest/book-a-class',
  routes: {
    [AGENDA_PATH]: AGENDA,
    [OPEN_ACCESS_PATH]: ACCESS,
    [FULL_WAITLIST_PATH]: LOGIN_REQUIRED,
  },
  screens: [...AGENDA_SCREENS, ...ACCESS_SCREENS, ...VERIFICATION_SCREENS, ...OTHER_SCREENS].map(
    define,
  ),
};
