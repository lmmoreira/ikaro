const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const script = path.resolve(__dirname, 'english-names-check.sh');

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
}

function write(root, file, content) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

// A throwaway repo: `base` holds `before`, a `topic` branch adds `after`; the script runs on `topic`.
function check({ before = {}, after = {} }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'english-names-'));
  try {
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'config', 'user.email', 'test@example.test');
    git(root, 'config', 'user.name', 'test');
    write(root, 'README.md', 'x\n');
    for (const [file, content] of Object.entries(before)) write(root, file, content);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'base');
    git(root, 'checkout', '-q', '-b', 'topic');
    for (const [file, content] of Object.entries(after)) write(root, file, content);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'topic');
    const result = spawnSync('bash', [script, 'main'], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.split('\n').filter(Boolean);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('is silent for a branch whose names are all English', () => {
  const hits = check({
    after: {
      'apps/web/app/[slug]/ikaro-trial/signup/page.tsx': 'export default function Page() {}\n',
      'apps/web/features/billing/components/TrialSignupForm.tsx':
        'export function TrialSignupForm() { return <input data-testid="trial-tax-id" /> }\n',
    },
  });
  assert.deepEqual(hits, []);
});

test('flags a Portuguese route segment or file name added by the branch', () => {
  const hits = check({
    after: {
      'apps/web/app/[slug]/ikaro-trial/conta-criada/page.tsx':
        'export default function Page() {}\n',
      'apps/web/features/billing/model/slug.ts': 'export const ok = 1;\n',
    },
  });
  assert.deepEqual(hits, [
    'apps/web/app/[slug]/ikaro-trial/conta-criada/page.tsx: path "apps/web/app/[slug]/ikaro-trial/conta-criada/page.tsx" has the Portuguese word "conta"',
  ]);
});

test('flags an i18n key name, never its value', () => {
  const hits = check({
    before: {
      'packages/i18n/locales/en/web.json': '{\n  "hotsite": {\n    "title": "Title"\n  }\n}\n',
    },
    after: {
      'packages/i18n/locales/en/web.json':
        '{\n  "hotsite": {\n    "title": "Title",\n    "termos": "Terms of Use",\n    "privacy": "Termos de Uso e Privacidade"\n  }\n}\n',
    },
  });
  assert.deepEqual(hits, [
    'packages/i18n/locales/en/web.json: i18n key "termos" has the Portuguese word "termos"',
  ]);
});

test('flags a test id and an exported name, splitting camelCase', () => {
  const hits = check({
    after: {
      'apps/web/features/billing/components/Card.tsx': [
        'export function ContaCriadaCard() {',
        '  return <p data-testid="trial-conta-criada" />;',
        '}',
        'export const contaNaoVerificada = 1;',
        '',
      ].join('\n'),
    },
  });
  // In source-line order: the function, the test id inside it, then the constant.
  assert.deepEqual(hits, [
    'apps/web/features/billing/components/Card.tsx: exported name "ContaCriadaCard" has the Portuguese word "conta"',
    'apps/web/features/billing/components/Card.tsx: test id "trial-conta-criada" has the Portuguese word "conta"',
    'apps/web/features/billing/components/Card.tsx: exported name "contaNaoVerificada" has the Portuguese word "conta"',
  ]);
});

test('reads names, not text: strings, comments and test copy may be Portuguese', () => {
  const hits = check({
    after: {
      'apps/web/features/billing/components/Notice.tsx': [
        '// Sua conta foi criada: entrar no painel',
        "export const message = 'Sua conta foi criada';",
        'export function Notice() { return <p>Entrar no painel</p>; }',
        '',
      ].join('\n'),
      'apps/web/features/billing/components/Notice.spec.tsx':
        "it('mostra Sua conta foi criada', () => {});\n",
    },
  });
  assert.deepEqual(hits, []);
});

test('matches whole words only: contact, account and entrance are English', () => {
  const hits = check({
    after: {
      'apps/web/features/billing/components/contact-account-entrance.ts':
        'export const contactAccountEntrance = 1;\n',
    },
  });
  assert.deepEqual(hits, []);
});

test('never flags a name that already existed on the base', () => {
  const hits = check({
    before: { 'apps/web/app/[slug]/servicos/page.tsx': 'export default function Page() {}\n' },
    after: {
      'apps/web/app/[slug]/servicos/page.tsx': 'export default function Page() { return null; }\n',
    },
  });
  assert.deepEqual(hits, []);
});

test('leaves the locale folders and the pt-BR content copy alone', () => {
  const hits = check({
    after: {
      'packages/i18n/locales/pt-BR/errors.json': '{\n  "ok": "Conta criada"\n}\n',
      'packages/hotsite-templates/copy/pt-BR/clinica-lume.json': '{\n  "title": "Conta"\n}\n',
    },
  });
  assert.deepEqual(hits, []);
});
