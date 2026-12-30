import { literalCssColour, literalHtmlColour } from './journey-colours';
import { readHtml } from './journey-document';

describe('literalHtmlColour', () => {
  it.each([
    '<p style="color: white">x</p>',
    '<p style=color:#fff>x</p>',
    '<p style="color: navy">x</p>',
    '<p style="color: color(display-p3 1 0 0)">x</p>',
    '<p style="margin:0; background:rgba(0,0,0,.5)">x</p>',
    '<p style="color: color-mix(in srgb, var(--a) 50%, teal)">x</p>',
    '<style>.a { border: 1px solid red; }</style>',
    '<style>.a { --brand: #dc2626; }</style>',
    '<p style="color: rgb(calc(255) calc(0) calc(0))">x</p>',
    '<style>.a { color: hsl(calc(0) calc(100%) calc(50%)); }</style>',
    '<p style="color: rgb(255 0 0 / var(--alpha))">x</p>',
    '<p style="color: rgba(0, 0, 0, var(--alpha))">x</p>',
    '<p style="color: rgb(var(--red) 0 0)">x</p>',
    '<svg><path fill="#11223344"/></svg>',
    '<svg><path stroke=white /></svg>',
  ])('finds a literal colour in %s', (html) => {
    expect(literalHtmlColour(readHtml(html))?.colour).toBeDefined();
  });

  it.each([
    '<p style="color: var(--ba-text); background: var(--ba-primary)">x</p>',
    '<p style="color: var(--text, #fff)">x</p>',
    '<p style="color: var(--a, color-mix(in srgb, rgb(0,0,0), rgb(1,1,1)))">x</p>',
    '<p style="color: hsl(var(--primary))">x</p>',
    '<p style="color: hsl(var(--primary) / 0.5)">x</p>',
    '<p style="color: rgba(var(--rgb), 0.5)">x</p>',
    '<p style="color: hsl(var(--h) var(--s) calc(var(--l) - 10%))">x</p>',
    '<p style="white-space: nowrap; color: inherit; background: transparent">x</p>',
    '<p style="animation: tan 1s; font-family: Snow">x</p>',
    '<style>#add { color: var(--a); } .a { filter: url(#abc); content: "red"; }</style>',
    '<svg><path fill="currentColor"/></svg>',
    '<a href="#top">white red</a>',
    '<!-- <p style="color: red"> -->',
  ])('passes %s', (html) => {
    expect(literalHtmlColour(readHtml(html))).toBeUndefined();
  });

  it('reports CSS it cannot read instead of passing it', () => {
    expect(literalCssColour('.a { color: red')).toBeDefined();
    expect(literalCssColour('.a { content: "open }')).toEqual({
      declaration: '.a { content: "open }',
    });
  });
});
