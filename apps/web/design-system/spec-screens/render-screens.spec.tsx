// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import {
  DashboardTopbarStatusProvider,
  useDashboardTopbarStatus,
} from '@/shells/dashboard/components/topbar-status-context';
import { SLOT_MARKER } from '../pages/expand-shells';
import { Providers, makeQueryClient } from '../shells/harness';
import { MANAGER_TEAM } from './journeys/manager-team';
import { pageFor, renderContent, renderJourneyFiles, type ScreenFile } from './render-screens';
import type { SpecScreen } from './spec-journey';

vi.mock('next/navigation', async () => (await import('../shells/navigation-mock')).navigationMock);

let files: ScreenFile[] = [];

beforeAll(async () => {
  files = await renderJourneyFiles(MANAGER_TEAM);
}, 120_000);

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function screenDocument(file: string): Document {
  const found = files.find((candidate) => candidate.path.endsWith(`/${file}`));
  if (!found) throw new Error(`no screen ${file}`);
  return parse(found.content);
}

// Runs the page's own navigation script against its own markup, as opening the file would.
function withNavigation(page: Document): Document {
  const scripts = page.querySelectorAll('script:not([type])');
  new Function('document', scripts[0]?.textContent ?? '')(page);
  return page;
}

const FIXTURE_SCREEN: SpecScreen = {
  file: 'fixture.html',
  title: 'Fixture',
  frame: { role: 'manager', route: '/dashboard/team' },
  element: function Fixture() {
    return <p>{useTranslations('common')('cancel')}</p>;
  },
};

interface TopbarWrites {
  badge: string;
  title: string | null;
  backHref: string | null;
}

async function topbarWrittenBy(screen: SpecScreen): Promise<TopbarWrites> {
  const written: TopbarWrites = { badge: '', title: null, backHref: null };
  const slot = document.body.appendChild(document.createElement('div'));
  function Probe(): null {
    const status = useDashboardTopbarStatus();
    const setBadgeSlot = status?.setBadgeSlot;
    useEffect(() => setBadgeSlot?.(slot), [setBadgeSlot]);
    written.title = status?.pageTitleOverride ?? null;
    written.backHref = status?.backHrefOverride ?? null;
    return null;
  }
  const Content = screen.element as () => React.ReactElement;
  render(
    <Providers client={makeQueryClient()}>
      <DashboardTopbarStatusProvider>
        <Probe />
        <Content />
      </DashboardTopbarStatusProvider>
    </Providers>,
  );
  await act(async () => {});
  written.badge = slot.textContent;
  cleanup();
  slot.remove();
  return written;
}

describe('the authoring path', () => {
  it('renders a fixture screen inside the providers in pt-BR', async () => {
    expect(await renderContent(FIXTURE_SCREEN)).toBe('<p>Cancelar</p>');
  });

  it('labels a screen whose component does not exist, with nothing imitating it', async () => {
    const gap: SpecScreen = { ...FIXTURE_SCREEN, element: undefined, gap: 'ClassAgendaPage' };
    const content = await renderContent(gap);
    const page = parse(content);
    expect(page.querySelector('[data-ds-gap]')?.textContent).toBe('GAP: ClassAgendaPage');
    expect(page.body.children).toHaveLength(1);
  });

  it('shows the content under its notice when a screen has both', async () => {
    const page = parse(await renderContent({ ...FIXTURE_SCREEN, gap: 'ClassAgendaPage' }));
    expect(page.querySelector('[data-ds-gap]')?.textContent).toBe('GAP: ClassAgendaPage');
    expect(page.body.textContent).toContain('Cancelar');
  });

  it.each([
    ['signed-out', 'hotsite-login-link'],
    ['customer', 'hotsite-customer-logout-link'],
  ] as const)('puts a %s screen in the studio hotsite shell', (session, control) => {
    const screen: SpecScreen = {
      ...FIXTURE_SCREEN,
      frame: { session, tenant: 'studio', route: '/vitta-studio' },
    };
    const page = parse(pageFor(MANAGER_TEAM, screen, '<p>content</p>'));
    expect(page.querySelector(`[data-testid="${control}"]`)).not.toBeNull();
    expect(page.querySelector('footer')?.textContent).toContain('Vitta Studio');
  });

  it('puts the content in the generated frame of its route', async () => {
    const page = pageFor(MANAGER_TEAM, FIXTURE_SCREEN, '<p>content</p>');
    expect(page).toContain('<!-- ds:content -->\n<p>content</p>\n<!-- /ds:content -->');
    expect(page).not.toContain(SLOT_MARKER);
  });
});

describe('the manager team screens', () => {
  it('shows the duplicate e-mail on the e-mail field, with the typed values', () => {
    const page = screenDocument('02b-invite-error.html');
    const email = page.querySelector('[data-testid="invite-email-input"]');
    expect(email?.getAttribute('value')).toBe('marina@lavarapido.example');
    expect(email?.getAttribute('aria-invalid')).toBe('true');
    expect(page.querySelector('main')?.textContent).toContain(
      'Já existe um membro da equipe com este e-mail',
    );
    expect(
      page.querySelector('[data-testid="invite-first-name-input"]')?.getAttribute('value'),
    ).toBe('Marina');
  });

  it.each([
    ['03b-deactivate-self-error.html', 'Você não pode desativar sua própria conta.'],
    ['03c-deactivate-lastmanager-error.html', 'último gerente'],
  ])('%s shows its refusal as the page feedback', (file, message) => {
    const feedback = screenDocument(file).querySelector('[data-testid="page-feedback"]');
    expect(feedback?.textContent).toContain(message);
  });

  // The frame's badge, title and back link are fixed in the shell partial, so each is compared with
  // what the page component itself writes to the topbar.
  it.each(MANAGER_TEAM.screens.map((screen) => [screen.file, screen] as const))(
    '%s has the topbar its page asks for',
    async (file, screen) => {
      const written = await topbarWrittenBy(screen);
      const header = screenDocument(file).querySelector('header');
      const badge = header?.querySelector('[data-testid="topbar-status-badge"]');
      // A refused deactivation has no badge either way; every other state is the resting form.
      expect(badge?.textContent ?? '').toBe(written.badge);
      if (written.title !== null) expect(header?.textContent).toContain(written.title);
      if (written.backHref !== null) {
        expect(header?.querySelector('a')?.getAttribute('href')).toBe(written.backHref);
      }
    },
  );

  it('holds no id twice, so every aria reference reaches its own element', () => {
    for (const file of files) {
      const ids = Array.from(parse(file.content).querySelectorAll('[id]'), (node) => node.id);
      expect(
        ids.filter((id, index) => ids.indexOf(id) !== index),
        file.path,
      ).toEqual([]);
    }
  });

  it('keeps the selected role in the form', () => {
    const page = screenDocument('04-staff-detail-edit.html');
    const selected = page.querySelector('[data-testid="role-option"][data-role="STAFF"]');
    expect(selected?.getAttribute('aria-pressed')).toBe('true');
  });

  it('leaves no production link or dead control unsaid once the script has run', () => {
    for (const file of files) {
      const page = withNavigation(parse(file.content));
      for (const anchor of page.querySelectorAll('a[href^="/"]')) {
        expect(anchor.hasAttribute('data-ds-not-simulated'), anchor.outerHTML).toBe(true);
      }
      for (const button of page.querySelectorAll('button')) {
        expect(
          button.hasAttribute('data-ds-goto') || button.hasAttribute('data-ds-not-simulated'),
          button.outerHTML,
        ).toBe(true);
      }
    }
  });

  it('links the list to invite, detail and deactivate, and no other member', () => {
    const page = withNavigation(screenDocument('01-team-list.html'));
    const targets = Array.from(page.querySelectorAll('main a'), (a) => a.getAttribute('href'));
    expect(targets).toEqual(
      expect.arrayContaining([
        '02-invite-form.html',
        '04-staff-detail-edit.html',
        '03-deactivate-confirm.html',
      ]),
    );
    const other = page.querySelector('main a[href="/dashboard/team/staff-2"]');
    expect(other?.hasAttribute('data-ds-not-simulated')).toBe(true);
  });

  it('sends the invite, deactivate, cancel and save controls back to the list', () => {
    const goto = (file: string, selector: string): (string | null)[] =>
      Array.from(withNavigation(screenDocument(file)).querySelectorAll(selector), (element) =>
        element.getAttribute('data-ds-goto'),
      );
    const list = '01-team-list.html';
    expect(goto('02-invite-form.html', '[data-testid^="invite-submit"]')).toEqual([list, list]);
    expect(goto('03-deactivate-confirm.html', 'form button')).toEqual([list, list, list, list]);
    expect(goto('04-staff-detail-edit.html', '[data-testid^="staff-detail-save"]')).toEqual([
      list,
      list,
    ]);
  });
});
