// Hand-written colours in CSS, read with a CSS parser: only declaration values are judged, so an id
// selector, a `url(#…)` reference or a quoted text is never a colour, and `var(…)` with its fallback
// is a token reference.
import { parse, type Declaration } from 'postcss';
import valueParser from 'postcss-value-parser';
import type { HtmlDocument } from './journey-document';

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOUR_FUNCTIONS = new Set([
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
]);
// A colour name is also an ordinary word (a font, an animation name), so it is judged only where
// the property takes a colour.
const COLOUR_PROPERTY =
  /^--|colou?r|background|border|outline|shadow|fill|stroke|column-rule|decoration|caret|accent|mask|filter/i;
const NAMED_COLOURS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
    'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk ' +
    'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki ' +
    'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
    'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
    'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
    'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen ' +
    'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
    'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
    'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
    'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
    'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(' '),
);

type ValueNode = valueParser.Node;

const NUMBER = /^[+-]?\.?\d/;

function usesToken(node: ValueNode): boolean {
  return node.type === 'function' && (node.value === 'var' || node.nodes.some(usesToken));
}

// The arguments of a colour function that make its colour: the alpha is left out, so
// `hsl(var(--primary) / 0.5)` and `rgba(var(--rgb), 0.5)` stay token uses.
function channels(parts: ValueNode[]): ValueNode[] {
  const separators = parts.flatMap((part, index) => (part.type === 'div' ? [index] : []));
  const slash = separators.find((index) => parts[index].value === '/');
  if (slash !== undefined) return parts.slice(0, slash);
  const hasAlpha = separators.length === 1 || separators.length === 3;
  return hasAlpha ? parts.slice(0, separators.at(-1)) : parts;
}

// A number written by hand, also inside `calc()` and the like; a part built from a token is not.
function writesNumber(part: ValueNode): boolean {
  if (usesToken(part)) return false;
  if (part.type === 'function') return part.nodes.some(writesNumber);
  return part.type === 'word' && NUMBER.test(part.value);
}

// The first literal colour in one value, or undefined.
function literalIn(property: string, value: string): string | undefined {
  let found: string | undefined;
  valueParser(value).walk((node) => {
    if (found) return false;
    if (node.type === 'function') {
      const name = node.value.toLowerCase();
      if (name === 'var' || name === 'url') return false;
      // `hsl(var(--primary))` is a token; a colour function with its own channels is literal.
      if (COLOUR_FUNCTIONS.has(name) && channels(node.nodes).some(writesNumber)) {
        found = valueParser.stringify(node);
      }
    } else if (node.type === 'word') {
      const word = node.value.toLowerCase();
      if (HEX.test(word) || (NAMED_COLOURS.has(word) && COLOUR_PROPERTY.test(property))) {
        found = node.value;
      }
    }
    return undefined;
  });
  return found;
}

export interface ColourFinding {
  colour?: string;
  declaration: string;
}

/** The first literal colour of a stylesheet or a `style` attribute; unreadable CSS is reported. */
export function literalCssColour(css: string): ColourFinding | undefined {
  const declarations: Declaration[] = [];
  try {
    parse(css).walkDecls((declaration) => void declarations.push(declaration));
  } catch {
    return { declaration: css.trim().slice(0, 80) };
  }
  for (const { prop, value } of declarations) {
    const colour = literalIn(prop, value);
    if (colour) return { colour, declaration: `${prop}: ${value}` };
  }
  return undefined;
}

export function literalHtmlColour(document: HtmlDocument): ColourFinding | undefined {
  for (const css of document.styles) {
    const found = literalCssColour(css);
    if (found) return found;
  }
  for (const [name, value] of document.paints) {
    const colour = literalIn(name, value);
    if (colour) return { colour, declaration: `${name}="${value}"` };
  }
  return undefined;
}
