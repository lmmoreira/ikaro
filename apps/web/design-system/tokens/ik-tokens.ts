import {
  type SemanticTokens,
  type TokenDeclaration,
  readThemeVariable,
} from './read-semantic-tokens';

export interface IkToken extends TokenDeclaration {
  readonly origin: string;
}

type IkSource =
  | { readonly kind: 'semantic'; readonly token: string }
  | { readonly kind: 'theme'; readonly variable: string }
  | { readonly kind: 'literal'; readonly value: string };

// What the customer account shell renders. `--ik-*` is the old prototype vocabulary for it
// (`journeys/shared/customer-shell.css`): six of them take the value the built app draws, and four
// have no app token and stay literals. `CustomerShell` paints its text, border and background with
// Tailwind palette steps (`text-gray-900`, `border-gray-100`, `bg-surface-app`), not with
// `--foreground` or `--border`, so those two read the palette step, not a semantic token.
const IK_SOURCES: Record<string, IkSource> = {
  '--ik-primary': { kind: 'semantic', token: '--primary' },
  '--ik-on-primary': { kind: 'semantic', token: '--primary-foreground' },
  '--ik-soft': { kind: 'semantic', token: '--accent' },
  '--ik-text': { kind: 'theme', variable: '--color-gray-900' },
  '--ik-bg': { kind: 'semantic', token: '--surface-app' },
  '--ik-border': { kind: 'theme', variable: '--color-gray-100' },
  '--ik-radius': { kind: 'theme', variable: '--radius-lg' },
  '--ik-radius-card': { kind: 'theme', variable: '--radius-xl' },
  '--ik-shadow': { kind: 'literal', value: 'none' },
  '--ik-font': { kind: 'literal', value: "'Geist', 'Inter', system-ui, sans-serif" },
};

function resolve(
  name: string,
  source: IkSource,
  semantic: SemanticTokens,
  themeCss: string,
): IkToken {
  if (source.kind === 'literal') {
    return { name, value: source.value, origin: 'literal: no app token' };
  }
  if (source.kind === 'theme') {
    return {
      name,
      value: readThemeVariable(themeCss, source.variable),
      origin: `tailwindcss/theme.css ${source.variable}`,
    };
  }
  const token = semantic.tokens.find((declaration) => declaration.name === source.token);
  if (!token)
    throw new Error(`${name} points at ${source.token}, which globals.css does not define`);
  return { name, value: token.value, origin: `app/globals.css ${source.token}` };
}

export function buildIkTokens(semantic: SemanticTokens, themeCss: string): IkToken[] {
  return Object.entries(IK_SOURCES).map(([name, source]) =>
    resolve(name, source, semantic, themeCss),
  );
}
