import type { JourneyManifest } from './journey-manifest';
import { DOC, MANIFEST_PATH, manifest, README } from './journey-manifest.fixture';
import {
  RegionError,
  renderHub,
  renderIndexRow,
  renderPagesTable,
  renderPrototypeTable,
  replaceIndexRow,
  replaceRegion,
} from './journey-manifest-render';

const hub = (value = manifest()) => renderHub(value, MANIFEST_PATH);

describe('renderHub', () => {
  it('renders the same bytes whatever the key order of the manifest', () => {
    const reordered = Object.fromEntries(Object.entries(manifest()).reverse());
    expect(hub(reordered as ReturnType<typeof manifest>)).toBe(hub());
  });

  it('keeps sections, screens, checklist, open questions, links and the note', () => {
    const html = hub();
    for (const expected of [
      '<p class="section-title">Screens</p>',
      '<p class="section-title">Unhappy paths</p>',
      'href="01-list.html"',
      '<span class="screen-num">01b</span>',
      '<span class="gap-tag">UC-028 A1</span>',
      '<span class="uc-tag">EXISTS</span>',
      '<li>Invite opens the <code>form</code></li>',
      '<li>Route resolved</li>',
      '<a href="dev-notes.md">dev-notes.md</a> · <a href="../../team.md">team.md</a>',
      'Superseded: <code>old.html</code>',
      'href="../../../shared/tokens.css"',
      `Generated from ${MANIFEST_PATH}`,
    ]) {
      expect(html).toContain(expected);
    }
  });

  it('escapes HTML and writes no hex colour or inline style', () => {
    const html = hub();
    expect(html).toContain('UC-028 &lt;invite&gt; &amp; more');
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b|style="/i);
  });

  it('draws the frozen banner for a built journey only', () => {
    expect(hub()).toContain('Built — the code is the reference');
    expect(hub(manifest({ lifecycle: 'exploration' }))).not.toContain('the code is the reference');
  });
});

describe('journey tables', () => {
  it('renders the pages table', () => {
    expect(renderPagesTable(manifest())).toContain(
      '| `/dashboard/team` | TeamListPage | M13-S43 | ✅ Done |',
    );
  });

  it('renders the prototype table with the hub and dev-notes rows and escaped pipes', () => {
    const table = renderPrototypeTable(manifest());
    expect(table).toContain('| `index.html` | Navigation hub + dry-run checklist | — | ✅ |');
    expect(table).toContain('| `01-list.html` | Team list \\| all tabs | — | ✅ EXISTS |');
    expect(table).toContain('| `01b-error.html` | Error | UC-028 A1 | ❓ GAP |');
    expect(table).toContain('| `dev-notes.md` | Implementation handoff | — | ✅ |');
  });

  it('marks the hub rows as gaps when nothing is built, and omits absent dev-notes', () => {
    const value = manifest();
    const planned = renderPrototypeTable({
      ...value,
      screens: [value.screens[1]],
      hub: { ...value.hub, links: [] },
    });
    expect(planned).toContain('| — | ❓ GAP |');
    expect(planned).not.toContain('dev-notes.md');
  });
});

describe('replaceRegion', () => {
  it('replaces only the marked region', () => {
    const result = replaceRegion(DOC, 'pages', 'new');
    expect(result).toContain('<!-- journey:pages:start -->\nnew\n<!-- journey:pages:end -->');
    expect(result).toContain('old prototype');
    expect(result).not.toContain('old pages');
  });

  it.each([
    ['missing', '# none'],
    ['doubled', `${DOC}${DOC}`],
    ['reversed', '<!-- journey:pages:end -->\n<!-- journey:pages:start -->'],
  ])('fails on a %s marker', (_case, markdown) => {
    expect(() => replaceRegion(markdown, 'pages', 'x')).toThrow(RegionError);
  });
});

describe('README index row', () => {
  const ROW = '| MANAGER — Team | `manager/team.md` | `manager/prototypes/team/` |';

  it('derives the status from the lifecycle and the stories or the note', () => {
    expect(renderIndexRow(manifest())).toBe(`${ROW} Built (M13-S43, M13-S44) |`);
    expect(renderIndexRow(manifest({ lifecycle: 'exploration', indexNote: 'M24' }))).toBe(
      `${ROW} Draft (M24) |`,
    );
    expect(renderIndexRow(manifest({ lifecycle: 'approved', stories: [] }))).toBe(
      `${ROW} Approved |`,
    );
  });

  it('replaces the journey row and leaves the others', () => {
    const result = replaceIndexRow(README, manifest());
    expect(result).toContain('| Other | `manager/other.md` |');
    expect(result).toContain(renderIndexRow(manifest()));
    expect(result).not.toContain('Old title');
  });

  it('removes the row of a retired journey, once', () => {
    const retired = manifest({ lifecycle: 'retired' });
    const result = replaceIndexRow(README, retired);
    expect(result).not.toContain('manager/team.md');
    expect(replaceIndexRow(result, retired)).toBe(result);
  });

  it('finds and retires the row of a title that holds a pipe', () => {
    const value = manifest({ title: 'Team | staff' });
    const written = replaceIndexRow(README, value);
    expect(replaceIndexRow(written, value)).toBe(written);
    expect(replaceIndexRow(written, { ...value, lifecycle: 'retired' })).not.toContain(
      'manager/team.md',
    );
  });

  it.each([
    ['absent', '| a | `b.md` | c | d |'],
    ['doubled', `${README}${README}`],
  ])('fails on an %s row', (_case, readme) => {
    expect(() => replaceIndexRow(readme, manifest())).toThrow(RegionError);
  });
});

describe('a prototype under the top-level prototypes/ folder', () => {
  let moved: JourneyManifest;

  beforeEach(() => {
    moved = manifest({
      prototypeDir: 'prototypes/manager/team',
      hub: {
        ...manifest().hub,
        links: [
          {
            label: 'dev-notes.md',
            href: '../../../journeys/manager/prototypes/team/dev-notes.md',
          },
        ],
      },
    });
  });

  it('takes the compiled stylesheet and no do-not-copy banner, even when built', () => {
    const html = hub(moved);
    expect(html).toContain('href="../../../design-system/css/prototype.css"');
    expect(html).not.toContain('journeys/shared');
    expect(html).not.toContain('do not copy from this prototype');
    expect(html).toContain('href="../../../journeys/manager/prototypes/team/dev-notes.md"');
  });

  it('writes the README folder relative to journeys/', () => {
    expect(renderIndexRow(moved)).toContain('`../prototypes/manager/team/`');
  });

  it('lists dev-notes where it really is when the link leaves the folder', () => {
    expect(renderPrototypeTable(moved)).toContain(
      '`journeys/manager/prototypes/team/dev-notes.md`',
    );
  });
});
