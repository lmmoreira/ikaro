import {
  cssHexColours,
  literalStyleColour,
  markdownTargets,
  pastedShell,
  shellLandmarks,
} from './journey-html-rules';
import { stripShells, type ShellSource } from './journey-shells';

const PARTIAL =
  '<div><aside class="sticky top-0 w-60"><nav class="mt-2 flex">x</nav></aside><!-- ds:slot --></div>';

describe('markdownTargets', () => {
  it('reads inline links and reference definitions', () => {
    const text = 'See [a](a.md) and [b][ref].\n\n[ref]: <../b.md>\n';
    expect(markdownTargets(text)).toEqual(['a.md', '../b.md']);
  });

  it('ignores code blocks, inline code, external and fragment targets', () => {
    const text = [
      '```md',
      '[x](in-fence.md)',
      '[y]: in-fence-too.md',
      '```',
      '`[z](in-code.md)`',
      '[w](https://example.com) [v](#top) [u](/dashboard)',
    ].join('\n');
    expect(markdownTargets(text)).toEqual([]);
  });
});

describe('literalStyleColour', () => {
  it.each([
    '<p style="color: white">x</p>',
    '<p style="margin:0; background:rgba(0,0,0,.5)">x</p>',
    '<style>.a { border: 1px solid red; }</style>',
  ])('finds a literal colour in %s', (html) => {
    expect(literalStyleColour(html)).toBeDefined();
  });

  it.each([
    '<p style="color: var(--ba-text); background: var(--ba-primary)">x</p>',
    '<p style="border-color: var(--a, rgba(17,24,39,0.12))">x</p>',
    '<p style="white-space: nowrap; color: inherit; background: transparent">x</p>',
    '<p style="animation: fade-in 1s">x</p>',
    '<a href="#top">white red</a>',
  ])('passes %s', (html) => {
    expect(literalStyleColour(html)).toBeUndefined();
  });
});

describe('cssHexColours', () => {
  it('reads a declared colour and not an id selector', () => {
    expect(cssHexColours('#add { color: #dc2626; }')).toEqual(['#dc2626']);
  });
});

describe('pastedShell', () => {
  const landmarks = shellLandmarks([PARTIAL]);

  // The markup the hand-copied shells of the legacy prototypes use, and the generated landmarks.
  it.each([
    '<aside class="sidebar">',
    '<nav class="bottom-nav">',
    '<div class="dashboard-topbar">',
    '<aside class="sticky top-0 w-60">',
  ])('finds %s', (html) => {
    expect(pastedShell(html, landmarks)).toBe(html);
  });

  it.each([
    '<header class="page-header">',
    '<nav class="sidebar-nav">',
    '<div class="bottom-nav-hidden">',
    '<div class="sticky top-0 w-60">',
    '<!-- <aside class="sidebar"> -->',
  ])('passes %s', (html) => {
    expect(pastedShell(html, landmarks)).toBeUndefined();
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

  it.each(['<!-- ds:include header -->', chrome('loose'), '<!--ds:include header-->'])(
    'reports the stray marker %s',
    (page) => {
      expect(stripShells(page, source).problems[0]).toContain('malformed');
    },
  );
});
