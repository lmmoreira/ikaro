import { entryPageFor, loadManifest, ManifestError } from './journey-manifest';
import { DIR, MANIFEST_PATH, manifest, readerOf, tree } from './journey-manifest.fixture';

function problemsOf(files: Record<string, string>): string {
  try {
    loadManifest(MANIFEST_PATH, readerOf(files));
  } catch (error) {
    expect(error).toBeInstanceOf(ManifestError);
    return (error as ManifestError).problems.join('; ');
  }
  throw new Error('expected the manifest to be rejected');
}

type Screen = ReturnType<typeof manifest>['screens'][number];

function withScreen(index: number, change: Partial<Screen>) {
  const screens = manifest().screens.map((item, position) =>
    position === index ? { ...item, ...change } : item,
  );
  return tree(manifest({ screens }));
}

describe('loadManifest', () => {
  it('accepts a valid manifest, a GAP screen naming only its component', () => {
    expect(loadManifest(MANIFEST_PATH, readerOf(tree()))).toEqual(manifest());
  });

  it('accepts a GAP screen no story has named a component for yet', () => {
    expect(() =>
      loadManifest(MANIFEST_PATH, readerOf(withScreen(1, { components: [] }))),
    ).not.toThrow();
  });

  it.each([
    ['lifecycle', { ...manifest(), lifecycle: 'shipped' }],
    ['context', { ...manifest(), context: 'web' }],
    ['title', { ...manifest(), title: undefined }],
    ['extra', { ...manifest(), extra: 1 }],
    ['state', { ...manifest(), screens: [{ ...manifest().screens[0], state: 'Busy' }] }],
    ['status', { ...manifest(), screens: [{ ...manifest().screens[0], status: 'DONE' }] }],
  ])('rejects an invalid %s', (field, value) => {
    expect(problemsOf(tree(value))).toContain(field);
  });

  it('rejects text that is not JSON', () => {
    expect(problemsOf(tree('{'))).toContain('not valid JSON');
  });

  it('rejects an id that does not match the file or the actor', () => {
    const problems = problemsOf(tree(manifest({ id: 'staff/team' })));
    expect(problems).toContain('does not match the file path');
    expect(problems).toContain('actor does not match');
  });

  it('fails on a listed screen file that is missing', () => {
    const files = tree();
    delete files[`${DIR}/01b-error.html`];
    expect(problemsOf(files)).toContain(`missing ${DIR}/01b-error.html`);
  });

  it.each(['exploration', 'approved'] as const)(
    'fails on a prototype page a %s manifest does not list',
    (lifecycle) => {
      const files = { ...tree(manifest({ lifecycle })), [`${DIR}/02-new.html`]: '' };
      expect(problemsOf(files)).toContain('02-new.html is not listed');
    },
  );

  it.each(['built', 'retired'] as const)(
    'ignores an unlisted page in a %s journey',
    (lifecycle) => {
      const files = { ...tree(manifest({ lifecycle })), [`${DIR}/02-new.html`]: '' };
      expect(() => loadManifest(MANIFEST_PATH, readerOf(files))).not.toThrow();
    },
  );

  it('rejects index.html as a screen, which the hub would overwrite', () => {
    const files = withScreen(0, { file: 'index.html' });
    expect(problemsOf(files)).toContain('is the generated hub');
  });

  it('rejects a line break in a value, which would break a table row', () => {
    expect(problemsOf(tree(manifest({ title: 'Team\nOutside' })))).toContain('title');
  });

  it('fails on a screen listed twice', () => {
    const screens = [...manifest().screens, manifest().screens[0]];
    expect(problemsOf(tree(manifest({ screens })))).toContain('"01-list.html" is listed twice');
  });

  it('fails on a group that names an unknown, repeated or absent screen', () => {
    const hub = {
      ...manifest().hub,
      groups: [{ screens: ['01-list.html', '01-list.html', '09.html'] }],
    };
    const problems = problemsOf(tree(manifest({ hub })));
    expect(problems).toContain('is grouped twice');
    expect(problems).toContain('unknown screen "09.html"');
    expect(problems).toContain('"01b-error.html" is in no group');
  });

  it('fails on an entry screen that is not a listed screen', () => {
    const entry = { screen: '09.html' };
    expect(problemsOf(tree(manifest({ entry })))).toContain('entry screen "09.html"');
  });

  it('fails on an EXISTS screen with no component', () => {
    expect(problemsOf(withScreen(0, { components: [] }))).toContain('names no component');
  });

  it.each([
    ['no path', { name: 'TeamListPage' }],
    ['a path that does not exist', { name: 'TeamListPage', path: 'apps/web/Nope.tsx' }],
  ])('fails on an EXISTS component with %s', (_case, component) => {
    expect(problemsOf(withScreen(0, { components: [component] }))).toContain(
      'needs a path that exists',
    );
  });

  it('fails on a GAP component with a path', () => {
    const components = [{ name: 'InviteForm', path: 'apps/web/TeamListPage.tsx' }];
    expect(problemsOf(withScreen(1, { components }))).toContain('is a GAP but InviteForm');
  });
});

describe('entryPageFor', () => {
  it('leads a production route to the journey entry screen', () => {
    expect(entryPageFor([manifest()], '/dashboard/team')).toBe(`${DIR}/01-list.html`);
  });

  it('finds nothing for an unknown route or a retired journey', () => {
    expect(entryPageFor([manifest()], '/dashboard/leads')).toBeNull();
    expect(entryPageFor([manifest({ lifecycle: 'retired' })], '/dashboard/team')).toBeNull();
  });
});

describe('historyDir', () => {
  it('accepts a former prototype folder under journeys/', () => {
    const value = manifest({ historyDir: 'journeys/manager/prototypes/old' });
    expect(loadManifest(MANIFEST_PATH, readerOf(tree(value))).historyDir).toBe(
      'journeys/manager/prototypes/old',
    );
  });

  it('refuses a folder that is not a journey prototype folder', () => {
    expect(problemsOf(tree(manifest({ historyDir: 'prototypes/manager/old' })))).toContain(
      'historyDir',
    );
  });
});
