import { resolveCatalogChangeContext, type GitRunner } from './catalog-change-context';

const BASELINE = 'packages/architecture-check/catalog-coverage-baseline.json';

function fakeGit(responses: Record<string, string | Error>): GitRunner {
  return (args) => {
    const response = responses[args[0]];
    if (response === undefined) throw new Error(`unexpected git ${args.join(' ')}`);
    if (response instanceof Error) throw response;
    return response;
  };
}

describe('resolveCatalogChangeContext', () => {
  it('lists what changed against the merge-base, committed, uncommitted and untracked', () => {
    const git = fakeGit({
      'merge-base': 'abc123\n',
      diff: 'a.ts\nb.ts\n',
      'ls-files': 'new.ts\n',
      'ls-tree': `${BASELINE}\n`,
      show: JSON.stringify({ uncataloguedComponents: ['x.tsx'] }),
    });

    expect(resolveCatalogChangeContext(git, false)).toEqual({
      status: 'resolved',
      changedFiles: ['a.ts', 'b.ts', 'new.ts'],
      baseBaseline: ['x.tsx'],
    });
  });

  it('reports the baseline as absent when it did not exist at the base', () => {
    const git = fakeGit({ 'merge-base': 'abc', diff: '', 'ls-files': '', 'ls-tree': '' });

    expect(resolveCatalogChangeContext(git, false)).toMatchObject({ baseBaseline: null });
  });

  it.each([
    ['git fails (a shallow clone)', fakeGit({ 'merge-base': new Error('no merge base') })],
    ['git prints nothing', fakeGit({ 'merge-base': '\n' })],
  ])('is unresolved when %s, carrying whether this is CI', (_name, git) => {
    expect(resolveCatalogChangeContext(git, true)).toEqual({ status: 'unresolved', ci: true });
    expect(resolveCatalogChangeContext(git, false)).toEqual({ status: 'unresolved', ci: false });
  });
});
