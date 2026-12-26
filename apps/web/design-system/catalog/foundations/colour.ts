import { readSemanticTokens } from '../../tokens/read-semantic-tokens';

// The SaaS colour foundation (TD78 Story 6a): every semantic token of `app/globals.css` with its
// role, where its value comes from and the contexts that may use it. The values are read from
// the real stylesheet; only the role text below is written by hand, and `unroledTokens` fails the
// spec when a token has none, so a new token cannot ship undocumented.
export type ColourGroup =
  'brand' | 'neutral' | 'surface' | 'border and focus' | 'semantic' | 'sidebar';

export interface ColourRole {
  readonly group: ColourGroup;
  /** What the token is for and when to reach for it. */
  readonly use: string;
}

const SAAS = 'dashboard, customer account and feature screens';

const TONE_HUES: Readonly<Record<string, string>> = {
  blue: 'an information chip, a customer or a "Turma" flag, an information Notice',
  green: 'a success chip, an approved booking',
  orange: 'a warning chip',
  yellow: 'a pending booking',
  red: 'a rejected booking',
  violet: 'a no-show booking, a pickup flag',
  teal: 'a recurrence chip',
  amber: 'a guest chip, a points flag, a warning Notice',
  emerald: 'the fifth avatar tone',
  rose: 'the sixth avatar tone',
  slate: 'a completed booking, an inactive chip',
};
const TONE_ROLE_TEXT: Readonly<Record<string, string>> = {
  tint: 'the step-100 fill of a chip or avatar',
  ink: 'the text drawn on the tint (step 800; slate 600)',
  wash: 'the step-50 fill of a bordered chip or a Notice',
  edge: 'the step-200 border of a bordered chip or a Notice',
};

// The `--tone-<hue>-<role>` family, read from `app/globals.css`: the categorical colours of the
// soft chips, Notices and avatars. Only the hue's use is written here.
function toneRoles(): Record<string, ColourRole> {
  const roles: Record<string, ColourRole> = {};
  for (const [hue, used] of Object.entries(TONE_HUES)) {
    for (const [role, what] of Object.entries(TONE_ROLE_TEXT)) {
      if (role === 'wash' || role === 'edge') {
        if (!['blue', 'amber', 'violet'].includes(hue)) continue;
      }
      roles[`--tone-${hue}-${role}`] = { group: 'semantic', use: `${hue}: ${what}. For ${used}.` };
    }
  }
  return roles;
}

export const COLOUR_ROLES: Readonly<Record<string, ColourRole>> = {
  '--primary': {
    group: 'brand',
    use: 'The one action colour: the default button, links, the selected state.',
  },
  '--primary-foreground': { group: 'brand', use: 'Text and icons drawn on --primary.' },
  '--accent': {
    group: 'brand',
    use: 'The quiet brand tint: a hovered ghost button, a selected row.',
  },
  '--accent-foreground': { group: 'brand', use: 'Text and icons drawn on --accent.' },
  '--ring': { group: 'border and focus', use: 'The focus ring of every control.' },
  '--background': {
    group: 'neutral',
    use: 'The page and dialog background; also the body colour the hotsite inherits.',
  },
  '--foreground': { group: 'neutral', use: 'Body text; also inherited by the hotsite.' },
  '--secondary': { group: 'neutral', use: 'A neutral filled control or badge.' },
  '--secondary-foreground': { group: 'neutral', use: 'Text drawn on --secondary.' },
  '--muted': { group: 'neutral', use: 'A hovered row, a quiet fill, a disabled field.' },
  '--muted-foreground': {
    group: 'neutral',
    use: 'Secondary text: captions, helper text, descriptions.',
  },
  '--subtle-foreground': {
    group: 'neutral',
    use: 'Placeholders and drag handles; the lightest text that still meets 4.5:1.',
  },
  '--card': { group: 'surface', use: 'A card surface.' },
  '--card-foreground': { group: 'surface', use: 'Text drawn on --card.' },
  '--popover': { group: 'surface', use: 'A popover, select list or menu surface.' },
  '--popover-foreground': { group: 'surface', use: 'Text drawn on --popover.' },
  '--surface-app': {
    group: 'surface',
    use: 'The page background behind the shells, one step off white.',
  },
  '--surface-panel': {
    group: 'surface',
    use: 'A panel, row hover or option fill drawn on white, the same step as --surface-app.',
  },
  '--border': {
    group: 'border and focus',
    use: 'A divider or card edge. Not enough for a field edge: use --input.',
  },
  '--border-strong': { group: 'border and focus', use: 'A hovered edge.' },
  '--input': {
    group: 'border and focus',
    use: 'A field edge, at 3:1 against the page (WCAG 1.4.11).',
  },
  '--destructive': {
    group: 'semantic',
    use: 'A destructive action, an invalid edge and error links.',
  },
  '--destructive-foreground': { group: 'semantic', use: 'Text drawn on --destructive.' },
  '--destructive-tint': {
    group: 'semantic',
    use: 'The fill of an invalid field or an error message.',
  },
  '--destructive-border': { group: 'semantic', use: 'The edge of an error message.' },
  '--destructive-text': { group: 'semantic', use: 'Error message text.' },
  '--success-tint': { group: 'semantic', use: 'The fill of a success message.' },
  '--success-border': { group: 'semantic', use: 'The edge of a success message.' },
  '--success-text': { group: 'semantic', use: 'Success message text.' },
  ...toneRoles(),
  '--sidebar': {
    group: 'sidebar',
    use: 'The dark dashboard navigation rail; its text is white at a stated opacity.',
  },
};

/** Colours that do not exist as tokens, so a screen must not invent them. */
export const ABSENT_COLOUR_ROLES: readonly string[] = [
  'warning: no message token; a warning Notice and chip draw the amber and orange tone tokens, a message uses a destructive or neutral message until one is designed',
  'info: no message token; an information Notice and chip draw the blue tone tokens, a message uses a neutral surface',
  'chart: no token and no chart library; a chart colour waits for the first chart',
];

export type TokenOrigin =
  | { readonly kind: 'palette'; readonly step: string }
  | { readonly kind: 'tuned'; readonly nearest: string }
  | { readonly kind: 'literal' };

export interface ColourRow {
  readonly token: string;
  readonly value: string;
  readonly utility: string;
  readonly group: ColourGroup;
  readonly use: string;
  readonly origin: TokenOrigin;
  readonly contexts: string;
}

// The palette steps of Tailwind's own theme (`--color-gray-200: oklch(...)`).
export function readPalette(themeCss: string): Map<string, string> {
  const palette = new Map<string, string>();
  for (const [, step, value] of themeCss.matchAll(/--color-([a-z]+-\d+):([^;]+);/g)) {
    palette.set(step, value.trim());
  }
  return palette;
}

interface Oklch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

function parseOklch(value: string): Oklch | null {
  const match = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  return match ? { l: Number(match[1]), c: Number(match[2]), h: Number(match[3]) } : null;
}

// How far (in lightness points) a tuned token may sit from the palette step it was derived from.
const TUNED_LIGHTNESS_GAP = 3;

// Where a token's value comes from: the palette step it equals, the nearest step it was tuned from
// (the comment in `globals.css` says why) or a literal that is not a palette step.
export function tokenOrigin(value: string, palette: ReadonlyMap<string, string>): TokenOrigin {
  for (const [step, stepValue] of palette) {
    if (stepValue === value) return { kind: 'palette', step };
  }
  const own = parseOklch(value);
  if (!own) return { kind: 'literal' };
  let nearest: { step: string; gap: number } | null = null;
  for (const [step, stepValue] of palette) {
    const candidate = parseOklch(stepValue);
    if (!candidate || Math.abs(candidate.h - own.h) > 1 || Math.abs(candidate.c - own.c) > 0.02)
      continue;
    const gap = Math.abs(candidate.l - own.l);
    if (!nearest || gap < nearest.gap) nearest = { step, gap };
  }
  return nearest && nearest.gap <= TUNED_LIGHTNESS_GAP
    ? { kind: 'tuned', nearest: nearest.step }
    : { kind: 'literal' };
}

/** The tokens of `globals.css` that have no role entry. */
export function unroledTokens(
  tokens: readonly { readonly name: string }[],
  roles: Readonly<Record<string, ColourRole>> = COLOUR_ROLES,
): string[] {
  return tokens.map((token) => token.name).filter((name) => !(name in roles));
}

/** The role entries that name a token `globals.css` no longer defines. */
export function staleRoles(
  tokens: readonly { readonly name: string }[],
  roles: Readonly<Record<string, ColourRole>> = COLOUR_ROLES,
): string[] {
  const names = new Set(tokens.map((token) => token.name));
  return Object.keys(roles).filter((name) => !names.has(name));
}

export function readColourFoundation(
  globalsCss: string,
  themeCss: string,
  roles: Readonly<Record<string, ColourRole>> = COLOUR_ROLES,
): ColourRow[] {
  const { tokens, colorAliases } = readSemanticTokens(globalsCss);
  const palette = readPalette(themeCss);
  const aliased = new Set(colorAliases.map((alias) => alias.value));
  return tokens.flatMap((token) => {
    const role = roles[token.name];
    if (!role) return [];
    return [
      {
        token: token.name,
        value: token.value,
        // A token without its `--color-*` alias renders transparent (the note in globals.css).
        utility: aliased.has(`var(${token.name})`) ? token.name.replace('--', '') : '(no alias)',
        group: role.group,
        use: role.use,
        origin: tokenOrigin(token.value, palette),
        contexts: SAAS,
      },
    ];
  });
}
