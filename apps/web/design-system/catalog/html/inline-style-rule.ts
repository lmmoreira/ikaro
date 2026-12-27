// What the generated catalog HTML may carry as an inline style or a hex colour (TD78 Story 10).
//
// The rule exists so a prototype never copies a hard-coded value. A SaaS component is drawn by
// classes, so it carries no `style` at all. A tenant-branded component is drawn by the tenant's
// tokens, which is inline `var(--ba-*)` by design (docs/ENGINEERING_RULES_FRONTEND.md § The `--ba-*`
// exception), so a `style` passes when it only carries what the tenant's branding decides:
//   - a colour-bearing declaration (`color`, `background*`, `border*`, `outline*`, `box-shadow`, `fill`,
//     `stroke`, ...) is made of `var(--ba-*)` references, plus keywords such as `transparent` and
//     lengths; a colour literal is allowed only as the fallback inside a `var(--ba-*, ...)`;
//   - any other declaration (layout, type, opacity) carries no colour literal either.
// The one exception is a fixed colour that does not depend on the tenant: the feedback box, the
// WhatsApp green, a white label on a photo are colours the branded components fix on purpose. They live
// in two reviewed modules (`branded-feedback-palette.ts`, `branded-fixed-colours.ts`), and exactly the
// values those modules export pass, as written or as the browser normalises them (`rgb(r, g, b)`).
// A hex or colour function outside a `var(--ba-*)` fallback, a named colour, and a `var()` of anything
// but a `--ba-*` token (a dashboard token, `var(--primary)`) always fail.

const COLOUR_PROPERTY_NAMES = new Set([
  'color',
  'box-shadow',
  'text-shadow',
  'fill',
  'stroke',
  'caret-color',
  'accent-color',
  'text-decoration',
  'text-decoration-color',
  'column-rule',
  'column-rule-color',
]);
// A property whose family carries a colour: `background`, `border`, `outline` and every longhand.
const COLOUR_PROPERTY_FAMILIES = ['background', 'border', 'outline'];

function isColourProperty(property: string): boolean {
  return (
    COLOUR_PROPERTY_NAMES.has(property) ||
    COLOUR_PROPERTY_FAMILIES.some(
      (family) => property === family || property.startsWith(family + '-'),
    )
  );
}

// The properties a tenant's branding owns besides colour: how rounded the corners are and which font is
// drawn. Their value is a `--ba-*` reference, never a literal length or family name, so a branded
// component cannot ignore the tenant's choice (a literal `border-radius: 8px`). Layout geometry and the
// type scale are the component's own and may be lengths.
function isTenantOwnedShape(property: string): boolean {
  return (
    property === 'font-family' ||
    property === 'border-radius' ||
    (property.startsWith('border-') && property.endsWith('-radius'))
  );
}

import { BRANDED_FIXED_COLOURS } from '../../../shared/components/hotsite/branded-fixed-colours';
import {
  BRANDED_FEEDBACK_EDGE,
  BRANDED_FEEDBACK_PALETTE,
  BRANDED_FEEDBACK_SHADOW,
  BRANDED_FEEDBACK_SURFACE,
  BRANDED_FIELD_MESSAGE_COLOR,
} from '../../../shared/components/hotsite/branded-feedback-palette';

const HEX = /#[0-9a-f]{3,8}\b/i;

function rgbForm(hex: string): string {
  const value = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

// Every fixed colour of the branded pages, each as the module writes it and as the browser
// serialises it (hex as `rgb(r, g, b)`, a space after every comma). Values are matched whole, so the
// `rgba(0, 0, 0, 0.25)` of the feedback shadow is allowed there only.
const FIXED_VALUES: readonly string[] = [
  BRANDED_FEEDBACK_SURFACE,
  BRANDED_FEEDBACK_EDGE,
  BRANDED_FEEDBACK_SHADOW,
  BRANDED_FIELD_MESSAGE_COLOR,
  ...Object.values(BRANDED_FEEDBACK_PALETTE).flatMap((tone) => [tone.border, tone.text]),
  ...Object.values(BRANDED_FIXED_COLOURS),
];

function serialisedForms(value: string): string[] {
  const spaced = value.replaceAll(/,(?=\S)/g, ', ');
  const asRgb = (text: string): string => text.replaceAll(/#[0-9a-f]{6}/gi, (hex) => rgbForm(hex));
  return [value, spaced, asRgb(value), asRgb(spaced)];
}

const FIXED_COLOUR_FORMS: readonly string[] = [
  ...new Set(FIXED_VALUES.flatMap(serialisedForms)),
].sort((a, b) => b.length - a.length);

function withoutFixedColours(text: string): string {
  return FIXED_COLOUR_FORMS.reduce((rest, form) => rest.split(form).join(' '), text);
}
const COLOUR_FUNCTION = /\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;
// Keywords and units a colour-bearing declaration may still hold once its `var(--ba-*)` references
// are removed. Anything else left over is a named colour or a literal.
const NEUTRAL_KEYWORD =
  /^(?:transparent|currentcolor|inherit|initial|unset|none|solid|dashed|dotted|double|auto|inset|thin|medium|thick)$/i;
const UNITS = ['px', 'rem', 'em', '%', 'vh', 'vw', 'ch', 'deg', 'ms', 's'];
const PLAIN_NUMBER = /^-?(?:\d+|\d*\.\d+)$/;

function isLengthOrNumber(word: string): boolean {
  const unit = UNITS.find((candidate) => word.endsWith(candidate));
  return PLAIN_NUMBER.test(unit === undefined ? word : word.slice(0, -unit.length));
}

interface Scrubbed {
  /** The text with every `var(--ba-*)` (fallback included) removed. */
  readonly text: string;
  /** A `var()` of something other than a `--ba-*` token, wherever it sits. */
  readonly foreignVars: string[];
}

// Removes every `var(--ba-*, fallback)` by balancing its parentheses, and reports each `var()` whose
// name is not a `--ba-*` token (also inside a fallback). A regex cannot balance, so it is read by hand.
export function scrubTokenReferences(input: string): Scrubbed {
  const foreignVars: string[] = [];
  let text = '';
  let index = 0;
  while (index < input.length) {
    const start = input.indexOf('var(', index);
    if (start === -1) {
      text += input.slice(index);
      break;
    }
    text += input.slice(index, start);
    const end = closingParenthesis(input, start + 4);
    foreignVars.push(...foreignVarsIn(input.slice(start + 4, end - 1)));
    index = end;
  }
  return { text, foreignVars };
}

// The index just past the `)` that closes a `var(` whose arguments start at `from`.
function closingParenthesis(input: string, from: number): number {
  let depth = 1;
  let end = from;
  while (end < input.length && depth > 0) {
    if (input[end] === '(') depth += 1;
    else if (input[end] === ')') depth -= 1;
    end += 1;
  }
  return end;
}

// The `var()`s that are not a `--ba-*` reference, in the arguments of one `var(...)`: its own name
// and, for a `--ba-*` token, whatever its fallback holds.
function foreignVarsIn(inner: string): string[] {
  const comma = inner.indexOf(',');
  const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
  if (!name.startsWith('--ba-')) return ['var(' + inner + ')'];
  return comma === -1 ? [] : scrubTokenReferences(inner.slice(comma + 1)).foreignVars;
}

function declarations(style: string): { property: string; value: string }[] {
  const result: { property: string; value: string }[] = [];
  let depth = 0;
  let current = '';
  const parts: string[] = [];
  for (const char of style) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ';' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  parts.push(current);
  for (const part of parts) {
    const colon = part.indexOf(':');
    if (colon === -1) continue;
    result.push({
      property: part.slice(0, colon).trim().toLowerCase(),
      value: part.slice(colon + 1).trim(),
    });
  }
  return result;
}

function declarationViolation(property: string, value: string): string | undefined {
  const scrubbed = scrubTokenReferences(value);
  const text = withoutFixedColours(scrubbed.text);
  const { foreignVars } = scrubbed;
  if (foreignVars.length > 0) return `${property}: ${foreignVars.join(', ')} is not a --ba-* token`;
  if (HEX.test(text) || COLOUR_FUNCTION.test(text)) {
    return `${property}: a colour literal outside a var(--ba-*) fallback`;
  }
  if (property.startsWith('--ba-')) return undefined;
  if (isTenantOwnedShape(property)) {
    const literal = text
      .split(/[\s,/]+/)
      .filter((word) => word !== '' && word !== '0' && !NEUTRAL_KEYWORD.test(word));
    if (literal.length > 0) return property + ': "' + literal.join(' ') + '" is not a tenant token';
  }
  if (isColourProperty(property)) {
    const leftover = text
      .split(/[\s,/]+/)
      .filter((word) => word !== '' && !NEUTRAL_KEYWORD.test(word) && !isLengthOrNumber(word));
    if (leftover.length > 0) return `${property}: "${leftover.join(' ')}" is not a tenant token`;
  }
  return undefined;
}

/** Every inline `style` attribute of the HTML that breaks the rule, with the reason. */
export function inlineStyleViolations(html: string): string[] {
  const violations: string[] = [];
  for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
    for (const { property, value } of declarations(match[1].replaceAll('&quot;', '"'))) {
      const reason = declarationViolation(property, value);
      if (reason !== undefined) violations.push(reason);
    }
  }
  return violations;
}

/** A hex colour anywhere in the HTML that is not the fallback of a `var(--ba-*, ...)` or a field's value. */
export function hardCodedHex(html: string): string | undefined {
  const withoutFieldText = html.replace(/\s(?:value|placeholder)="[^"]*"/g, '');
  return HEX.exec(withoutFixedColours(scrubTokenReferences(withoutFieldText).text))?.[0];
}
