import { resolveCatalogChangeContext, type GitRunner } from './catalog-change-context';

const BASELINE = 'packages/architecture-check/catalog-coverage-baseline.json';

type Responses = Record<string, string | Error>;

// Answers by the git subcommand and records every call, so a test can assert the arguments that
// establish the comparison base, not only what comes back.
function fakeGit(responses: Responses): { git: GitRunner; calls: string[][] } {
  const calls: string[][] = [];
  const git: GitRunner = (args) => {
    calls.push(args);
    const response = responses[args[0]];
    if (response === undefined) throw new Error(`unexpected git ${args.join(' ')}`);
    if (response instanceof Error) throw response;
    return response;
  };
  return { git, calls };
}

describe('resolveCatalogChangeContext', () => {
  it('lists what changed against the merge-base, committed, uncommitted and untracked', () => {
    const { git, calls } = fakeGit({
      'merge-base': 'abc123\n',
      diff: 'a.ts\0b.ts\0',
      'ls-files': 'new.ts\0',
      'ls-tree': `${BASELINE}\n`,
      show: JSON.stringify({ uncataloguedComponents: ['x.tsx'] }),
    });

    expect(resolveCatalogChangeContext(git, false)).toEqual({
      status: 'resolved',
      changedFiles: ['a.ts', 'b.ts', 'new.ts'],
      baseBaseline: ['x.tsx'],
    });
    expect(calls).toEqual([
      ['merge-base', 'HEAD', 'origin/main'],
      ['diff', '--name-only', '-z', 'abc123'],
      ['ls-files', '--others', '--exclude-standard', '-z'],
      ['ls-tree', '--name-only', 'abc123', '--', BASELINE],
      ['show', `abc123:${BASELINE}`],
    ]);
  });

  it('keeps a path with unusual characters verbatim', () => {
    const { git } = fakeGit({
      'merge-base': 'abc',
      diff: 'dir/caf\u00e9 file.tsx\0',
      'ls-files': '',
      'ls-tree': '',
    });

    expect(resolveCatalogChangeContext(git, false)).toMatchObject({
      changedFiles: ['dir/caf\u00e9 file.tsx'],
    });
  });

  it('reports the baseline as absent when it did not exist at the base', () => {
    const { git } = fakeGit({ 'merge-base': 'abc', diff: '', 'ls-files': '', 'ls-tree': '' });

    expect(resolveCatalogChangeContext(git, false)).toMatchObject({ baseBaseline: null });
  });

  it.each([
    ['git fails (a shallow clone)', { 'merge-base': new Error('no merge base') }],
    ['git prints nothing', { 'merge-base': '\n' }],
  ])('is unresolved when %s, carrying whether this is CI', (_name, responses) => {
    const { git } = fakeGit(responses);

    expect(resolveCatalogChangeContext(git, true)).toEqual({ status: 'unresolved', ci: true });
    expect(resolveCatalogChangeContext(git, false)).toEqual({ status: 'unresolved', ci: false });
  });
});
