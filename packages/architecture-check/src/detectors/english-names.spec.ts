import { expectScannedTargets, expectZeroTargets } from '../testing/fixtures';
import {
  checkEnglishNames,
  englishNamesPolicy,
  wordsOf,
  type EnglishNamesException,
} from './english-names';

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

// "line: kind name" of each finding, in source order.
function summary(result: ReturnType<typeof scan>): string[] {
  return result.findings.map((f) => `${f.line}: ${f.message.split(' has the')[0]}`);
}

const SOURCE = 'apps/web/features/billing/components/Card.tsx';

describe('wordsOf', () => {
  it.each([
    ['contaCriada', ['conta', 'criada']],
    ['ContaCriadaPage', ['conta', 'criada', 'page']],
    ['APIConta', ['api', 'conta']],
    ['configurações-serviços', ['configuracoes', 'servicos']],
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
      [SOURCE]: 'export function Card() { return <p data-testid="trial-tax-id" />; }\n',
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

  describe('i18n keys', () => {
    it('flags a key by its full dotted path and its own line, never its value', () => {
      const result = scan({
        'packages/i18n/locales/pt-BR/web.json': [
          '{',
          '  "ok": {',
          '    "billing": {',
          '      "termos": "Termos de Uso",',
          '      "privacy": "Política de Privacidade"',
          '    }',
          '  }',
          '}',
          '',
        ].join('\n'),
      });
      expect(summary(result)).toEqual(['4: i18n key "ok.billing.termos"']);
    });

    it('reads keys inside arrays of objects', () => {
      const result = scan({
        'packages/i18n/locales/en/web.json': [
          '{',
          '  "steps": [',
          '    {',
          '      "plano": "Plan"',
          '    }',
          '  ]',
          '}',
          '',
        ].join('\n'),
      });
      expect(summary(result)).toEqual(['4: i18n key "steps.plano"']);
    });
  });

  describe('declared and exported names', () => {
    it('flags functions, classes, interfaces, types, enums and variables, at any depth', () => {
      const result = scan({
        [SOURCE]: [
          'export function ContaCriadaCard() {',
          '  const dados = 1;',
          '  return dados;',
          '}',
          'class EntrarGuard {}',
          'interface PlanoProps { readonly a: string }',
          'type TermosKind = string;',
          'enum PrivacidadeLevel { A }',
          'const { plano } = { plano: 1 };',
          '',
        ].join('\n'),
      });
      expect(summary(result)).toEqual([
        '1: declared name "ContaCriadaCard"',
        '2: declared name "dados"',
        '5: declared name "EntrarGuard"',
        '6: declared name "PlanoProps"',
        '7: declared name "TermosKind"',
        '8: declared name "PrivacidadeLevel"',
        '9: declared name "plano"',
      ]);
    });

    it('flags a name behind an acronym, and an export list', () => {
      const result = scan({
        [SOURCE]: [
          'export interface APIConta {}',
          'const Page = () => null;',
          'export { Page as EntrarPage };',
          '',
        ].join('\n'),
      });
      expect(summary(result)).toEqual([
        '1: declared name "APIConta"',
        '3: exported name "EntrarPage"',
      ]);
    });

    it('reads JavaScript files too', () => {
      const result = scan({ 'apps/web/postcss.config.mjs': 'export const contaCriada = 1;\n' });
      expect(summary(result)).toEqual(['1: declared name "contaCriada"']);
    });
  });

  describe('test ids', () => {
    it('flags a JSX attribute, in its string and its expression forms, and an object property', () => {
      const result = scan({
        [SOURCE]: [
          'export const a = <p data-testid="trial-conta-criada" />;',
          "export const b = <p data-testid={'trial-conta-criada'} />;",
          'export const c = <Button testId={`billing-tab-plano`} />;',
          "export const d = { testId: 'billing-tab-dados', 'data-testid': 'x-conta' };",
          '',
        ].join('\n'),
      });
      expect(summary(result)).toEqual([
        '1: test id "trial-conta-criada"',
        '2: test id "trial-conta-criada"',
        '3: test id "billing-tab-plano"',
        '4: test id "billing-tab-dados"',
        '4: test id "x-conta"',
      ]);
    });

    it('does not read a test id built from an expression', () => {
      const result = scan({ [SOURCE]: 'export const a = <p data-testid={`tab-${plan}`} />;\n' });
      expect(result.findings).toEqual([]);
    });
  });

  it('reads names, not text: strings, comments and fixtures may be Portuguese', () => {
    const result = scan({
      [SOURCE]: [
        '// Sua conta foi criada: entrar no painel, data-testid="trial-conta-criada"',
        "export const message = 'Sua conta foi criada';",
        'export const html = \'<div data-testid="billing-tab-plano">\';',
        '/** export function EntrarPage() {} */',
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

  it('leaves out the pt-BR content copy, the locale paths and the build output', () => {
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

    it('excepts a locale key by its full path, so the same leaf under another namespace still fails', () => {
      const locale = (namespace: string) =>
        `{\n  "${namespace}": {\n    "dados": "Dados"\n  }\n}\n`;
      const result = scan({ 'packages/i18n/locales/en/web.json': locale('billing') }, [
        {
          ...exception,
          path: 'packages/i18n/locales/en/web.json',
          name: 'billing.dados',
        },
      ]);
      expect(result.findings).toEqual([]);

      const other = scan({ 'packages/i18n/locales/en/web.json': locale('newBooking') }, [
        { ...exception, path: 'packages/i18n/locales/en/web.json', name: 'billing.dados' },
      ]);
      expect(other.findings.map((f) => f.message)).toEqual([
        expect.stringContaining('i18n key "newBooking.dados"'),
        expect.stringContaining('matches no name in the code'),
      ]);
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

describe('englishNamesPolicy', () => {
  it('reads the word list and only this detector exceptions, passing an incomplete entry on to be rejected', () => {
    const policy = englishNamesPolicy({
      englishNames: { portugueseWords: ['conta'] },
      exceptions: [
        { rule: 'jest-cache-directory', path: 'a' },
        { rule: 'english-names', path: 'apps/x.ts', name: 'conta' },
      ],
    });
    expect(policy.words).toEqual(['conta']);
    expect(policy.exceptions).toEqual([
      { path: 'apps/x.ts', name: 'conta', rationale: '', owner: '', reviewBy: '' },
    ]);
  });

  it('yields an empty word list when the policy defines none, which the detector rejects', () => {
    expect(englishNamesPolicy({}).words).toEqual([]);
  });
});

describe('english-names: journeys and prototypes', () => {
  it.each([
    ['a journey document', 'journeys/manager/servicos.md'],
    ['a prototype page', 'prototypes/manager/servicos/01-list.html'],
    ['an accented journey document', 'journeys/manager/serviços.md'],
    ['an accented prototype page', 'prototypes/manager/serviços/01-list.html'],
  ])('fails %s with a Portuguese name', (_case, file) => {
    expect(summary(scan({ [file]: '' }))).toEqual([`1: path "${file}"`]);
  });

  it('passes a file of an old prototype folder that awaits its migration', () => {
    const result = scan({
      'journeys/manager/prototypes/servicos/01-servicos.html': '',
      'journeys/manager/services.md': '',
    });
    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('reads a document path only, never its content', () => {
    const result = scan({ 'prototypes/manager/services/copy.ts': 'export const plano = 1;\n' });
    expect(result.findings).toEqual([]);
  });
});
