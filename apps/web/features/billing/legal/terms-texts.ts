import { CURRENT_TERMS_VERSION } from '@ikaro/types';

// The hosted legal texts of the public signup (UC-127 A5, UC-128): plain data keyed by document, locale
// and Terms version. The version is the API's (`CURRENT_TERMS_VERSION`, returned by the signup
// session as `termsVersion`); the web keeps no copy of it, only the text that version names. A new
// version is one new entry here plus the constant in `@ikaro/types`; `terms-texts.spec.ts` fails when
// the current version has no text.
//
// The Terms are pt-BR only until M28, so that is the only locale with entries. The final texts are
// supplied by the platform owner and are not written here: every entry below is a clearly marked
// placeholder (`placeholder: true`), shown with a banner, and replacing them is the gate S39 holds
// the launch on.

export type LegalDocument = 'terms' | 'privacy';

export interface LegalSection {
  readonly heading: string;
  readonly paragraphs: readonly string[];
}

export interface LegalText {
  readonly title: string;
  readonly placeholder: boolean;
  readonly sections: readonly LegalSection[];
}

// The locale the signup legal pages render in, whatever the owner tenant's own language is.
export const LEGAL_LOCALE = 'pt-BR';

type LegalRegistry = Readonly<
  Record<LegalDocument, Readonly<Record<string, Readonly<Record<string, LegalText>>>>>
>;

const PLACEHOLDER_SECTION: LegalSection = {
  heading: 'Texto provisório',
  paragraphs: [
    'Este é um texto provisório, publicado apenas para que o cadastro funcione.',
    'O texto definitivo será publicado nesta mesma página antes do lançamento.',
  ],
};

const LEGAL_TEXTS: LegalRegistry = {
  terms: {
    [LEGAL_LOCALE]: {
      '2026-11': {
        title: 'Termos de Uso',
        placeholder: true,
        sections: [PLACEHOLDER_SECTION],
      },
    },
  },
  privacy: {
    [LEGAL_LOCALE]: {
      '2026-11': {
        title: 'Política de Privacidade',
        placeholder: true,
        sections: [PLACEHOLDER_SECTION],
      },
    },
  },
};

// The text of a document for a locale and version (the current version when none is asked for), or
// `null` when there is none: an unknown version is "not found", never a silent fallback to another
// version's text.
export function findLegalText(
  document: LegalDocument,
  locale: string,
  version: string = CURRENT_TERMS_VERSION,
): LegalText | null {
  const byLocale = LEGAL_TEXTS[document];
  // Own keys only: `version` is the visitor's `?v=`, and `constructor` or `__proto__` must not resolve
  // to something inherited from `Object.prototype`.
  if (!Object.hasOwn(byLocale, locale)) return null;
  const byVersion = byLocale[locale]!;
  return Object.hasOwn(byVersion, version) ? byVersion[version]! : null;
}
