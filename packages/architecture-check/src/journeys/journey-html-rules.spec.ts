import { readHtml } from './journey-document';
import { pastedShell, shellLandmarks } from './journey-html-rules';
import { stripShells, type ShellSource } from './journey-shells';

const PARTIAL =
  '<div><aside class="sticky top-0 w-60"><nav class="mt-2 flex">x</nav></aside><!-- ds:slot --></div>';

describe('pastedShell', () => {
  const landmarks = shellLandmarks([PARTIAL]);

  // The markup the hand-copied shells of the legacy prototypes use, and the generated landmarks.
  it.each([
    '<aside class="sidebar">',
    '<nav class="bottom-nav">',
    '<div class="dashboard-topbar">',
    '<aside class="sticky top-0 w-60">',
  ])('finds %s', (html) => {
    expect(pastedShell(readHtml(html).classed, landmarks)).toBe(html);
  });

  it.each([
    '<header class="page-header">',
    '<nav class="sidebar-nav">',
    '<div class="bottom-nav-hidden">',
    '<div class="sticky top-0 w-60">',
    '<!-- <aside class="sidebar"> -->',
  ])('passes %s', (html) => {
    expect(pastedShell(readHtml(html).classed, landmarks)).toBeUndefined();
  });
});

describe('stripShells', () => {
  const header = '<header class="h">x</header>';
  const source: ShellSource = {
    variants: [
      { file: 'dash.html', name: 'dashboard', attrs: { role: 'manager' }, slot: true },
      { file: 'head.html', name: 'header', attrs: {}, slot: false },
    ],
    read: (file) => (file === 'dash.html' ? 'open<!-- ds:slot -->close' : header),
  };
  const chrome = (html: string) => `<!-- ds:chrome -->${html}<!-- /ds:chrome -->`;
  const slotPage = (opening: string, body: string) =>
    [
      '<!-- ds:include dashboard role=manager -->',
      chrome(opening),
      '<!-- ds:content -->',
      body,
      '<!-- /ds:content -->',
      chrome('close'),
      '<!-- /ds:include -->',
    ].join('\n');

  it('removes an intact slot frame and keeps the content', () => {
    expect(stripShells(slotPage('open', '<h1>Hi</h1>'), source)).toEqual({
      authored: '<h1>Hi</h1>',
      problems: [],
    });
  });

  it('removes an intact fragment', () => {
    const page = `<!-- ds:include header -->\n${chrome(header)}\n<!-- /ds:include -->`;
    expect(stripShells(page, source)).toEqual({ authored: '', problems: [] });
  });

  it.each([
    ['an edited chrome block', slotPage('open<b style="color:red">', 'x')],
    ['a variant the manifest does not have', slotPage('open', 'x').replace('manager', 'staff')],
    [
      'another variant’s chrome',
      `<!-- ds:include header -->\n${chrome('open')}\n<!-- /ds:include -->`,
    ],
    ['an include that was never expanded', '<!-- ds:include header -->\n<!-- /ds:include -->'],
  ])('reports %s', (_case, page) => {
    expect(stripShells(page, source).problems).toHaveLength(1);
  });

  it('passes a marker written inside a script string', () => {
    const page = `<script>const s = '${chrome('x')}';</script>`;
    expect(stripShells(page, source).problems).toEqual([]);
  });

  it.each([
    ["<script>const s = '<!-- ds:include header --><!-- /ds:include -->';</script>"],
    ['<p data-sample="<!-- ds:include header --><!-- /ds:include -->">x</p>'],
    ["<script>const s = '<!-- ds:include header -->';</script>"],
  ])('leaves include markers written as text alone: %s', (page) => {
    expect(stripShells(page, source)).toEqual({ authored: page, problems: [] });
  });

  it.each(['<!-- ds:include header -->', chrome('loose'), '<!--ds:include header-->'])(
    'reports the stray marker %s',
    (page) => {
      expect(stripShells(page, source).problems[0]).toContain('malformed');
    },
  );
});
