// A small in-memory journey tree for the manifest specs.
import type { JourneyManifest, ManifestReader } from './journey-manifest';

export const MANIFEST_PATH = 'journeys/manager/team.manifest.json';
export const DIR = 'journeys/manager/prototypes/team';

export function manifest(overrides: Partial<JourneyManifest> = {}): JourneyManifest {
  return {
    id: 'manager/team',
    actor: 'manager',
    context: 'dashboard',
    lifecycle: 'built',
    title: 'MANAGER — Team',
    ucs: ['UC-028'],
    stories: ['M13-S43', 'M13-S44'],
    prototypeDir: DIR,
    entry: { screen: '01-list.html', route: '/dashboard/team' },
    hub: {
      documentTitle: 'Team — Hub',
      heading: 'MANAGER — Team',
      subtitle: 'UC-028 <invite> & more',
      groups: [
        { title: 'Screens', screens: ['01-list.html'] },
        { title: 'Unhappy paths', screens: ['01b-error.html'] },
      ],
      checklist: ['Invite opens the `form`'],
      openQuestions: { title: 'Open questions', items: ['Route resolved'] },
      links: [
        { label: 'dev-notes.md', href: 'dev-notes.md' },
        { label: 'team.md', href: '../../team.md' },
      ],
      note: 'Superseded: `old.html`',
    },
    screens: [
      {
        file: '01-list.html',
        label: 'Team list',
        summary: 'Team list | all tabs',
        number: '01',
        components: [{ name: 'TeamListPage', path: 'apps/web/TeamListPage.tsx' }],
        status: 'EXISTS',
      },
      {
        file: '01b-error.html',
        label: 'Error',
        number: '01b',
        uc: 'UC-028 A1',
        state: 'ServerError',
        components: [{ name: 'InviteForm' }],
        status: 'GAP',
      },
    ],
    pages: [
      {
        route: '`/dashboard/team`',
        component: 'TeamListPage',
        story: 'M13-S43',
        status: '✅ Done',
      },
    ],
    ...overrides,
  };
}

export const DOC = [
  '# Team',
  '<!-- journey:status:start -->',
  '**Status:** Old',
  '<!-- journey:status:end -->',
  '<!-- journey:pages:start -->',
  'old pages',
  '<!-- journey:pages:end -->',
  'between',
  '<!-- journey:prototype:start -->',
  'old prototype',
  '<!-- journey:prototype:end -->',
  'after',
  '',
].join('\n');

export const README = [
  '| Journey | Folder | Prototype | Status |',
  '|---|---|---|---|',
  '| Other | `manager/other.md` | `x/` | Draft |',
  '| Old title | `manager/team.md` | `old/` | Old |',
  '',
].join('\n');

export function tree(value: unknown = manifest()): Record<string, string> {
  return {
    [MANIFEST_PATH]: typeof value === 'string' ? value : JSON.stringify(value),
    [`${DIR}/index.html`]: 'old hub',
    [`${DIR}/01-list.html`]: '<html></html>',
    [`${DIR}/01b-error.html`]: '<html></html>',
    [`${DIR}/dev-notes.md`]: 'notes',
    'journeys/manager/team.md': DOC,
    'journeys/README.md': README,
    'apps/web/TeamListPage.tsx': 'export {};',
  };
}

export function readerOf(files: Record<string, string>): ManifestReader {
  return {
    read: (path) => files[path],
    exists: (path) => path in files,
    list: (folder) => Object.keys(files).filter((path) => path.startsWith(`${folder}/`)),
  };
}
