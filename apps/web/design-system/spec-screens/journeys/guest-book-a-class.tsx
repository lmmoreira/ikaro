import type { SpecJourney } from '../spec-journey';
import { GuestAccessScreen, SignInScreen } from './book-a-class/access';
import { AgendaScreen } from './book-a-class/agenda';
import {
  AGENDA,
  CUSTOMER,
  define,
  FILLED_CONFIRM,
  FILLED_WAITLIST,
  GUEST,
  on,
  type Definition,
} from './book-a-class/define';
import { LOGIN_REQUIRED, WAITLIST_SCREENS } from './book-a-class/waitlist-screens';
import { AGENDA_PATH, FULL_WAITLIST_PATH, OPEN_ACCESS_PATH } from './book-a-class/studio.fixture';
import {
  ContractRequiredScreen,
  MemberAccessScreen,
  MemberConfirmedScreen,
  MemberSessionFilledScreen,
  RequestReceivedScreen,
} from './book-a-class/member';
import {
  ConfirmedScreen,
  ExpiredScreen,
  FilledScreen,
  PendingScreen,
  VerificationSentScreen,
} from './book-a-class/outcomes';

// The planned `guest/book-a-class` journey (UC-085 to UC-090, UC-097). Its M24 components do not
// exist, so every screen says which one it stands for.

const ACCESS = '02-class-access.html';
const SIGN_IN = '02f-class-access-sign-in.html';
const MEMBERS_ONLY = '02f2-class-access-members-only.html';

const AGENDA_PAGE = 'GuestClassAgendaPage';
const ACCESS_FLOW = 'GuestClassAccessFlow';
const VERIFICATION = 'GuestClassVerificationPending';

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
      [on('members-only')]: MEMBERS_ONLY,
    },
    screen: () => <SignInScreen />,
  },
  {
    file: MEMBERS_ONLY,
    title: 'Reserva de vaga: só para clientes',
    frame: GUEST,
    gap: ACCESS_FLOW,
    actions: {
      [on('back')]: AGENDA,
      [on('sign-in')]: '02b2-class-access-contract.html',
      [on('sign-in-no-contract')]: '02b8-class-access-contract-required.html',
    },
    screen: () => <SignInScreen membersOnly />,
  },
  {
    file: '02b2-class-access-contract.html',
    title: 'Reserva de vaga: com contrato',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    actions: {
      [on('back')]: AGENDA,
      [on('confirm')]: '02b6-contract-confirmed.html',
      [on('session-filled')]: '02b7-contract-session-filled.html',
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
      [on('session-filled')]: '02b9-pay-per-class-session-filled.html',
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
  {
    file: '02b7-contract-session-filled.html',
    title: 'A turma lotou: com contrato',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    actions: { [on('back')]: AGENDA, [on('join')]: FILLED_WAITLIST },
    screen: () => <MemberSessionFilledScreen contract />,
  },
  {
    file: '02b8-class-access-contract-required.html',
    title: 'Reserva de vaga: precisa de contrato',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    actions: { [on('back')]: AGENDA },
    screen: () => <ContractRequiredScreen />,
  },
  {
    file: '02b9-pay-per-class-session-filled.html',
    title: 'A turma lotou: aula avulsa',
    frame: CUSTOMER,
    gap: ACCESS_FLOW,
    actions: { [on('back')]: AGENDA, [on('join')]: FILLED_WAITLIST },
    screen: () => <MemberSessionFilledScreen />,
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
    actions: { [on('back')]: AGENDA, [on('sign-in')]: FILLED_CONFIRM },
    screen: () => <FilledScreen />,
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
  screens: [...AGENDA_SCREENS, ...ACCESS_SCREENS, ...VERIFICATION_SCREENS, ...WAITLIST_SCREENS].map(
    define,
  ),
};
