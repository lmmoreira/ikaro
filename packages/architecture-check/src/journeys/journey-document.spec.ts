import { markdownTargets, readHtml } from './journey-document';

describe('readHtml', () => {
  it('reads quoted and unquoted links, and none from comments or script strings', () => {
    const html = [
      '<a href="a.html#top">a</a><a href=b.html>b</a><img src=c.png>',
      '<!-- <a href="in-comment.html">x</a> -->',
      '<script>const s = \'<a href="in-script.html">\';</script>',
      '<template><a href="in-template.html">t</a></template>',
      '<a href="https://example.com">e</a><a href="#top">f</a><a href="/dashboard">g</a>',
    ].join('\n');
    expect(readHtml(html).links).toEqual(['a.html', 'b.html', 'c.png', 'in-template.html']);
  });

  it('keeps a relative path with spaces or a plus sign', () => {
    const html = '<a href="missing page.html">a</a><img src="missing+image.png">';
    expect(readHtml(html).links).toEqual(['missing page.html', 'missing+image.png']);
    expect(markdownTargets('[a](<missing page.md>)')).toEqual(['missing page.md']);
  });

  it('reads styles, paint attributes, classed elements and comments', () => {
    const document = readHtml(
      '<style>.a{}</style><p style=color:red class="x y">p</p><svg><path fill="#112233"/></svg><!--c-->',
    );
    expect(document.styles).toEqual(['.a{}', 'color:red']);
    expect(document.paints).toEqual([['fill', '#112233']]);
    expect(document.classed).toEqual([{ tag: 'p', classes: 'x y' }]);
    expect(document.comments).toEqual(['c']);
  });
});

describe('markdownTargets', () => {
  it('reads inline links, angle-bracket destinations, images and reference definitions', () => {
    const text =
      'See [a](a.md), [b](<b.md>), ![c](c.png) and [d][r].\n\n| [e](e.md) |\n|---|\n\n[r]: ../d.md\n[unused]: f.md\n';
    expect(markdownTargets(text).sort()).toEqual(
      ['../d.md', 'a.md', 'b.md', 'c.png', 'e.md', 'f.md'].sort(),
    );
  });

  it('reads links written as raw HTML, inline or as a block', () => {
    const text = 'Go <a href="a.md">here</a>.\n\n<div>\n  <img src="b.png">\n</div>\n';
    expect(markdownTargets(text).sort()).toEqual(['a.md', 'b.png']);
  });

  it('ignores code blocks of any fence length, inline code, comments and external targets', () => {
    const text = [
      '````md',
      '```',
      '[x](in-fence.md)',
      '```',
      '````',
      '`[z](in-code.md)`',
      '<!-- [y](in-comment.md) -->',
      '',
      '[w](https://example.com) [v](#top) [u](/dashboard)',
    ].join('\n');
    expect(markdownTargets(text)).toEqual([]);
  });
});
