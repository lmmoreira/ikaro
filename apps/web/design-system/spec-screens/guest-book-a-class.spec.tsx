// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Providers, makeQueryClient } from '../shells/harness';
import { JourneyLocaleContext, type JourneyLocale } from './journeys/book-a-class/copy';
import en from './journeys/book-a-class/locales/en.json';
import ptBR from './journeys/book-a-class/locales/pt-BR.json';
import { canAddAttendee, paymentNoticeKey, remainingSpots } from './journeys/book-a-class/rules';
import { FULL_SESSION, MEMBER, OPEN_SESSION } from './journeys/book-a-class/studio.fixture';
import { GUEST_BOOK_A_CLASS } from './journeys/guest-book-a-class';

vi.mock('next/navigation', async () => (await import('../shells/navigation-mock')).navigationMock);

function show(file: string, locale: JourneyLocale = 'pt-BR'): HTMLElement {
  const screen = GUEST_BOOK_A_CLASS.screens.find((candidate) => candidate.file === file);
  if (!screen?.element) throw new Error(`no screen ${file}`);
  const Content = screen.element;
  cleanup();
  return render(
    <JourneyLocaleContext.Provider value={locale}>
      <Providers client={makeQueryClient()}>
        <Content />
      </Providers>
    </JourneyLocaleContext.Provider>,
  ).container;
}

const text = (file: string, locale?: JourneyLocale): string => show(file, locale).textContent ?? '';

const testIds = (file: string): string[] =>
  Array.from(show(file).querySelectorAll('[data-testid]'), (node) =>
    String(node.getAttribute('data-testid')),
  );

function keysOf(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'string' ? [`${prefix}${key}`] : keysOf(child as object, `${prefix}${key}.`),
  );
}

describe('the booking rules the screens draw', () => {
  it('caps a group at the remaining capacity', () => {
    expect(remainingSpots({ capacity: 4, reserved: 2 })).toBe(2);
    expect(remainingSpots({ capacity: 4, reserved: 6 })).toBe(0);
    expect(canAddAttendee(1, 2)).toBe(true);
    expect(canAddAttendee(2, 2)).toBe(false);
    expect(testIds('02-class-access.html')).not.toContain('add-attendee');
    expect(testIds('02a-class-access-invalid.html')).toContain('add-attendee');
  });

  it('charges a group in person and offers the free first class to a solo guest only', () => {
    expect(paymentNoticeKey(1)).toBe('freeFirst');
    expect(paymentNoticeKey(2)).toBe('groupInPerson');
    expect(text('02-class-access.html')).toContain(ptBR.access.groupInPerson);
    expect(text('02-class-access.html')).not.toContain(ptBR.access.freeFirst);
    expect(text('02a-class-access-invalid.html')).toContain(ptBR.access.freeFirst);
    expect(text('02b3-class-access-pay-per-class.html')).not.toContain(ptBR.access.freeFirst);
  });

  it.each(['02b2-class-access-contract.html', '02b3-class-access-pay-per-class.html'])(
    '%s asks a logged-in customer for no e-mail verification',
    (file) => {
      expect(testIds(file)).toContain('confirm');
      expect(testIds(file)).not.toContain('send-link');
      expect(show(file).querySelector('input')).toBeNull();
    },
  );

  it('gives a waitlist one seat and makes a guest sign in first', () => {
    expect(text('03-waitlist.html')).toContain('1 vaga');
    expect(show('03-waitlist.html').querySelector('input')).toBeNull();
    expect(testIds('03c-waitlist-login-required.html')).toContain('sign-in');
    expect(show('03c-waitlist-login-required.html').querySelector('input')).toBeNull();
    const agenda = show('01-class-agenda.html');
    const href = agenda.querySelector('[data-session="s-full"]')?.getAttribute('href') ?? '';
    expect(GUEST_BOOK_A_CLASS.routes[href]).toBe('03c-waitlist-login-required.html');
  });

  it.each(['02b2-class-access-contract.html', '02b3-class-access-pay-per-class.html'])(
    '%s states the seats left in the class, not seats being booked',
    (file) => {
      expect(text(file)).toContain('2 vagas restantes');
    },
  );

  it.each(['03-waitlist.html', '03d-waitlist-filled-session.html'])(
    '%s links to no offer before one exists',
    (file) => {
      expect(show(file).querySelector('a[href*="waitlist-offer"]')).toBeNull();
    },
  );

  it.each([
    ['02c-guest-verified.html', ptBR.outcome.confirmedHeading],
    ['02c2-guest-pending-approval.html', ptBR.outcome.pendingHeading],
    ['02e-guest-session-filled.html', ptBR.outcome.filledHeading],
  ])('%s shows its outcome after verification', (file, heading) => {
    expect(show(file).querySelector('h1')?.textContent).toBe(heading);
  });
});

describe('the cases the use cases name', () => {
  it('offers the waitlist when the class fills while a contract customer confirms', () => {
    expect(testIds('02b7-contract-session-filled.html')).toContain('join');
    expect(testIds('02b7-contract-session-filled.html')).not.toContain('confirm');
  });

  it('draws no visitor path on a service without guest access', () => {
    const ids = testIds('02f2-class-access-members-only.html');
    expect(ids).not.toContain('way-guest');
    expect(ids).not.toContain('send-link');
  });

  it.each(['02b8-class-access-contract-required.html', '03g-waitlist-unavailable.html'])(
    '%s asks for a contract and offers no booking',
    (file) => {
      expect(text(file)).toContain(ptBR.member.contractRequired);
      expect(testIds(file)).not.toContain('join');
      expect(testIds(file)).not.toContain('confirm');
    },
  );

  it('confirms the one access a waitlist entry will use', () => {
    expect(text('03e-waitlist-confirm.html')).toContain(ptBR.member.contract);
    expect(text('03f-waitlist-confirm-pay-per-class.html')).toContain(ptBR.waitlist.payPerClass);
  });

  it('only restarts from an expired link', () => {
    expect(testIds('02d-guest-verification-expired.html')).not.toContain('sign-in');
  });
});

describe('the class a visitor follows', () => {
  const open = [
    '02-class-access.html',
    '02a-class-access-invalid.html',
    '02a2-class-access-submitting.html',
    '02f-class-access-sign-in.html',
    '02b2-class-access-contract.html',
    '02b3-class-access-pay-per-class.html',
    '02b4-pay-per-class-received.html',
    '02b5-pay-per-class-confirmed.html',
    '02b6-contract-confirmed.html',
    '02c-guest-verified.html',
    '02c2-guest-pending-approval.html',
    '03d-waitlist-filled-session.html',
    '02b9-pay-per-class-session-filled.html',
    '03h-waitlist-confirm-filled-session.html',
    '03i-waitlist-confirm-pay-per-class-filled-session.html',
    '03j-waitlist-unavailable-filled-session.html',
    '02f2-class-access-members-only.html',
    '02b7-contract-session-filled.html',
    '02b8-class-access-contract-required.html',
  ];
  const full = [
    '03-waitlist.html',
    '03b-waitlist-error.html',
    '03c-waitlist-login-required.html',
    '03e-waitlist-confirm.html',
    '03f-waitlist-confirm-pay-per-class.html',
    '03g-waitlist-unavailable.html',
  ];

  it.each([
    ...open.map((file) => [file, OPEN_SESSION.instructor] as const),
    ...full.map((file) => [file, FULL_SESSION.instructor] as const),
  ])('%s is about the class of %s', (file, instructor) => {
    expect(text(file)).toContain(instructor);
  });

  it('keeps that class across every way out of the access and waitlist screens', () => {
    const actions = (file: string): string[] =>
      Object.values(GUEST_BOOK_A_CLASS.screens.find((s) => s.file === file)?.actions ?? {});
    expect(actions('02b2-class-access-contract.html')).toContain('02b6-contract-confirmed.html');
    expect(actions('02b3-class-access-pay-per-class.html')).toContain(
      '02b9-pay-per-class-session-filled.html',
    );
    expect(actions('02b9-pay-per-class-session-filled.html')).toContain(
      '03d-waitlist-filled-session.html',
    );
    expect(actions('02e-guest-session-filled.html')).toContain(
      '03h-waitlist-confirm-filled-session.html',
    );
    expect(actions('02e-guest-session-filled.html')).not.toContain(
      '03d-waitlist-filled-session.html',
    );
    expect(actions('03h-waitlist-confirm-filled-session.html')).toEqual(
      expect.arrayContaining([
        '03d-waitlist-filled-session.html',
        '03j-waitlist-unavailable-filled-session.html',
      ]),
    );
  });

  it('opens no other class from a card whose screen is not exported', () => {
    const card = show('01-class-agenda.html').querySelector('[data-session="s-yoga"]');
    expect(GUEST_BOOK_A_CLASS.routes[card?.getAttribute('href') ?? '']).toBeUndefined();
  });

  it('tells a waiting customer their position, and a member which contacts to confirm', () => {
    expect(text('03-waitlist.html')).toContain(ptBR.waitlist.position);
    expect(text('02b2-class-access-contract.html')).toContain(MEMBER.email);
  });

  it('writes the date in the language of the screen', () => {
    expect(text('02-class-access.html', 'en')).toContain('Monday');
  });
});

describe('the journey by click', () => {
  it('leads to every screen except the states a visitor cannot trigger', () => {
    const { routes, screens } = GUEST_BOOK_A_CLASS;
    const reached = new Set<string>(Object.values(routes));
    for (const screen of screens) {
      Object.values(screen.actions ?? {}).forEach((target) => reached.add(target));
      show(screen.file)
        .querySelectorAll('a[href$=".html"]')
        .forEach((anchor) => reached.add(String(anchor.getAttribute('href'))));
    }
    expect(screens.map((screen) => screen.file).filter((file) => !reached.has(file))).toEqual([
      '01a-class-agenda-loading.html',
      '01b-class-agenda-empty.html',
      '01c-class-agenda-error.html',
      '02a-class-access-invalid.html',
      '02a2-class-access-submitting.html',
    ]);
  });
});

describe('the journey copy', () => {
  it('has the same keys in both locales', () => {
    expect(keysOf(en).sort()).toEqual(keysOf(ptBR).sort());
  });

  it.each(GUEST_BOOK_A_CLASS.screens.map((screen) => screen.file))(
    '%s renders in pt-BR and in English with no unresolved key',
    (file) => {
      for (const locale of ['pt-BR', 'en'] as const) {
        expect(text(file, locale), locale).not.toContain('bookAClass.');
        expect(text(file, locale), locale).not.toMatch(/\b(booking|common)\.[a-zA-Z]+\.[a-zA-Z]+/);
      }
      expect(show(file, 'en').querySelector('h1')?.textContent).toBeTruthy();
    },
  );

  // The reused components keep their own messages, nested keys included.
  it('resolves the real component messages in both locales', () => {
    expect(text('02-class-access.html', 'pt-BR')).toContain('Telefone');
    expect(text('02-class-access.html', 'en')).toContain('Phone');
    expect(text('02-class-access.html', 'en')).toContain(en.access.heading);
  });
});
