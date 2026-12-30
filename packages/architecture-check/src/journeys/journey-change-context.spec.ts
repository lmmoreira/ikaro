import type { GitRunner } from '../catalog-change-context';
import {
  JOURNEY_BASELINE_FILE,
  parseBaseline,
  resolveJourneyChangeContext,
} from './journey-change-context';

function fakeGit(responses: Record<string, string>): GitRunner {
  return (args) => {
    const response = responses[args[0]];
    if (response === undefined) throw new Error(`unexpected git ${args.join(' ')}`);
    return response;
  };
}

describe('resolveJourneyChangeContext', () => {
  const diff = ['A', 'journeys/a.html', 'M', 'journeys/m.html', 'R087', 'old.html', 'new.html', ''];
  const git = fakeGit({
    'merge-base': 'abc\n',
    diff: diff.join('\0'),
    'ls-files': 'journeys/untracked.html\0',
    'ls-tree': `${JOURNEY_BASELINE_FILE}\n`,
    show: JSON.stringify({ unlistedScreens: ['x.html'] }),
  });

  it('separates added and untracked files from renames and leaves edits out', () => {
    expect(resolveJourneyChangeContext(git, false)).toEqual({
      status: 'resolved',
      added: new Set(['journeys/a.html', 'journeys/untracked.html']),
      renames: new Map([['new.html', 'old.html']]),
      baseBaseline: ['x.html'],
    });
  });

  it('reads an unstaged move, a deletion plus an untracked file, as an addition', () => {
    const moved = fakeGit({
      'merge-base': 'abc',
      diff: 'D\0old.html\0',
      'ls-files': 'new.html\0',
      'ls-tree': '',
    });
    expect(resolveJourneyChangeContext(moved, false)).toEqual({
      status: 'resolved',
      added: new Set(['new.html']),
      renames: new Map(),
      baseBaseline: null,
    });
  });

  it('reports a base git cannot resolve', () => {
    expect(resolveJourneyChangeContext(fakeGit({}), true)).toEqual({
      status: 'unresolved',
      ci: true,
    });
  });

  it('reads a baseline with no rows', () => {
    expect(parseBaseline('{}')).toEqual([]);
  });
});
