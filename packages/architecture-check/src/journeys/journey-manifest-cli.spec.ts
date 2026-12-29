import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runJourneyManifest } from './journey-manifest-cli';
import { DIR, manifest, tree } from './journey-manifest.fixture';

const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'journey-manifest-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

function run(root: string, ...argv: string[]) {
  let out = '';
  let err = '';
  const code = runJourneyManifest(argv, root, {
    stdout: (text) => (out += text),
    stderr: (text) => (err += text),
  });
  return { code, out, err };
}

const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8');

describe('runJourneyManifest', () => {
  it('writes the hub, both tables and the index row, and a second run changes nothing', () => {
    const root = repo(tree());
    const first = run(root);
    expect(first.code).toBe(0);
    expect(first.out).toContain(`wrote ${DIR}/index.html`);
    expect(read(root, `${DIR}/index.html`)).toContain('<h1>MANAGER — Team</h1>');
    expect(read(root, 'journeys/manager/team.md')).toContain('| Page / Route |');
    expect(read(root, 'journeys/manager/team.md')).toContain('| File | Screen |');
    expect(read(root, 'journeys/README.md')).toContain('Built (M13-S43, M13-S44)');
    expect(run(root)).toEqual({ code: 0, out: '', err: '' });
  });

  it('under --check names the stale files, exits 1 and writes nothing', () => {
    const root = repo(tree());
    const result = run(root, '--check');
    expect(result.code).toBe(1);
    expect(result.err).toContain(`out of date: ${DIR}/index.html`);
    expect(read(root, `${DIR}/index.html`)).toBe('old hub');
  });

  it('under --check passes on freshly written files', () => {
    const root = repo(tree());
    run(root);
    expect(run(root, '--check').code).toBe(0);
  });

  it('renders no hub and no index row for a retired journey and deletes nothing', () => {
    const root = repo(tree(manifest({ lifecycle: 'retired' })));
    expect(run(root).code).toBe(0);
    expect(read(root, `${DIR}/index.html`)).toBe('old hub');
    expect(existsSync(join(root, `${DIR}/01-list.html`))).toBe(true);
    expect(read(root, 'journeys/README.md')).not.toContain('manager/team.md');
  });

  it.each([
    ['an unknown flag', ['--bogus']],
    ['two flags', ['--check', '--check']],
  ])('exits 2 with the usage on %s', (_case, argv) => {
    const result = run(repo(tree()), ...argv);
    expect(result.code).toBe(2);
    expect(result.err).toContain('usage: journey-manifest');
  });

  it('exits 2 on an invalid manifest and on a tree with none', () => {
    expect(run(repo(tree('{'))).err).toContain('not valid JSON');
    const empty = run(repo({ 'journeys/README.md': '' }));
    expect(empty.code).toBe(2);
    expect(empty.err).toContain('No journey manifest');
  });
});
