import { expectScannedTargets, expectZeroTargets } from '../testing/fixtures';
import { checkEnglishNames, wordsOf, type EnglishNamesException } from './english-names';

const WORDS = ['conta', 'criada', 'entrar', 'termos', 'privacidade', 'servicos', 'plano', 'dados'];

const exception: EnglishNamesException = {
  path: 'apps/web/app/[slug]/servicos/page.tsx',
  name: 'apps/web/app/[slug]/servicos/page.tsx',
  rationale: 'A route that predates the English-only rule; renaming it changes a live URL.',
  owner: 'platform',
  reviewBy: '2027-03-31',
};

function scan(
  contents: Record<string, string>,
  exceptions: EnglishNamesException[] = [],
  words: string[] = WORDS,
) {
  return checkEnglishNames('/repo', Object.keys(contents), words, exceptions, (path) => {
    const text = contents[path];
    if (text === undefined) throw new Error(`no fixture for ${path}`);
    return text;
  });
}

describe('wordsOf', () => {
  it.each([
    ['contaCriada', ['conta', 'criada']],
    ['ContaCriadaPage', ['conta', 'criada', 'page']],
    ['trial-conta-criada', ['trial', 'conta', 'criada']],
    ['apps/web/[slug]/entrar/page.tsx', ['apps', 'web', 'slug', 'entrar', 'page', 'tsx']],
    ['billing-tab-plano', ['billing', 'tab', 'plano']],
  ])('splits %s into %j', (name, expected) => {
    expect(wordsOf(name)).toEqual(expected);
  });
});

describe('english-names', () => {
  it('passes a tree whose names are all English', () => {
    const result = scan({
      'apps/web/app/[slug]/ikaro-trial/signup/page.tsx':
        'export default function IkaroTrialSignupPage() {}\n',
      'apps/web/features/billing/components/Card.tsx':
        'export function Card() { return <p data-testid="trial-tax-id" />; }\n',
      'packages/i18n/locales/en/web.json': '{\n  "signup": {\n    "title": "Sign up"\n  }\n}\n',
    });
    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 3);
  });

  it('flags a Portuguese path with the word it found', () => {
    const result = scan({
      'apps/web/app/[slug]/ikaro-trial/entrar/page.tsx': 'export const a = 1;\n',
    });
    expect(result.findings).toEqual([
      {
        rule: 'english-names',
        file: 'apps/web/app/[slug]/ikaro-trial/entrar/page.tsx',
        line: 1,
        message: expect.stringContaining(
          'path "apps/web/app/[slug]/ikaro-trial/entrar/page.tsx" has the Portuguese word "entrar"',
        ),
      },
    ]);
  });

  it('flags an i18n key name on its own line, never its value', () => {
    const result = scan({
      'packages/i18n/locales/pt-BR/web.json':
        '{\n  "ok": {\n    "termos": "Termos de Uso",\n    "privacy": "Política de Privacidade"\n  }\n}\n',
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({ line: 3 });
    expect(result.findings[0]?.message).toContain('i18n key "termos"');
  });

  it('flags a test id and an exported name, with their lines', () => {
    // The fixture's attribute text is assembled here, so this spec's own source holds no literal
    // `data-testid="<Portuguese>"` for the detector to read in the repository scan.
    const attribute = (id: string) => `data-testid=${'"'}${id}${'"'}`;
    const property = (id: string) => `testId: ${"'"}${id}${"'"}`;
    const result = scan({
      'apps/web/features/billing/components/Card.tsx': [
        'export function ContaCriadaCard() {',
        `  return <p ${attribute('trial-conta-criada')} />;`,
        '}',
        `export const shape = { ${property('billing-tab-plano')} };`,
        '',
      ].join('\n'),
    });
    expect(result.findings.map((f) => [f.line, f.message.split(' has')[0]])).toEqual([
      [1, 'exported name "ContaCriadaCard"'],
      [2, 'test id "trial-conta-criada"'],
      [4, 'test id "billing-tab-plano"'],
    ]);
  });

  it('reads names, not text: strings, comments and test copy may be Portuguese', () => {
    const result = scan({
      'apps/web/features/billing/components/Notice.tsx': [
        '// Sua conta foi criada: entrar no painel',
        "export const message = 'Sua conta foi criada';",
        'export function Notice() { return <p>Entrar no painel</p>; }',
        '',
      ].join('\n'),
      'apps/web/features/billing/components/Notice.spec.tsx':
        "it('mostra a conta criada', () => {});\n",
    });
    expect(result.findings).toEqual([]);
  });

  it('matches whole words: contact, account and entrance are English', () => {
    const result = scan({
      'apps/web/features/billing/components/contact-account-entrance.ts':
        'export const contactAccountEntrance = 1;\n',
    });
    expect(result.findings).toEqual([]);
  });

  it('leaves out the locale paths, the pt-BR content copy and the build output', () => {
    const result = scan({
      'packages/hotsite-templates/copy/pt-BR/clinica-lume.json': '{\n  "conta": "Conta"\n}\n',
      'apps/web/.next/types/entrar.ts': 'export const entrar = 1;\n',
      'apps/web/node_modules/pkg/termos.ts': 'export const termos = 1;\n',
      'docs/entrar.md': '# entrar\n',
    });
    expectZeroTargets(result);
  });

  describe('exceptions', () => {
    const contents = {
      'apps/web/app/[slug]/servicos/page.tsx': 'export default function Page() {}\n',
    };

    it('lets a name that predates the rule through when its path and name are excepted', () => {
      expect(scan(contents, [exception]).findings).toEqual([]);
    });

    it('fails an exception that matches no name any more, so a rename removes it', () => {
      const result = scan(
        { 'apps/web/app/[slug]/services/page.tsx': 'export default function Page() {}\n' },
        [exception],
      );
      expect(result.findings).toEqual([
        expect.objectContaining({
          file: 'packages/architecture-check/architecture-policy.json',
          message: expect.stringContaining('matches no name in the code; remove it'),
        }),
      ]);
    });

    it('does not let an exception on one path excuse the same name on another', () => {
      const result = scan(
        {
          ...contents,
          'apps/web/app/[slug]/other/servicos/page.tsx': 'export default function Page() {}\n',
        },
        [exception],
      );
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.file).toBe('apps/web/app/[slug]/other/servicos/page.tsx');
    });

    it.each(['path', 'name', 'rationale', 'owner', 'reviewBy'] as const)(
      'rejects an exception with an empty %s',
      (field) => {
        const result = scan(contents, [{ ...exception, [field]: ' ' }]);
        expect(result.findings.some((f) => f.message.includes(`non-empty "${field}"`))).toBe(true);
      },
    );

    it('rejects a wildcard path', () => {
      const result = scan(contents, [{ ...exception, path: 'apps/web/app/[slug]/servicos/*' }]);
      expect(result.findings.some((f) => f.message.includes('not a wildcard'))).toBe(true);
    });
  });

  it('fails closed when the word list is empty instead of passing everything', () => {
    const result = scan({ 'apps/web/app/entrar/page.tsx': 'export const a = 1;\n' }, [], []);
    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('englishNames.portugueseWords') }),
    ]);
  });
});
