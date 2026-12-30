import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listRepositoryFiles } from './repository-files';

describe('listRepositoryFiles', () => {
  let root: string;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'repository-files-'));
    git('init');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('lists tracked and untracked files by their real names, without deleted or ignored ones', () => {
    for (const file of ['café.html', 'gone.html', 'kept.html']) {
      writeFileSync(join(root, file), '');
    }
    writeFileSync(join(root, '.gitignore'), 'ignored.html\n');
    git('add', 'gone.html', 'kept.html', '.gitignore');
    unlinkSync(join(root, 'gone.html'));
    writeFileSync(join(root, 'ignored.html'), '');
    writeFileSync(join(root, 'new page.html'), '');

    expect(listRepositoryFiles(root).sort()).toEqual(
      ['.gitignore', 'café.html', 'kept.html', 'new page.html'].sort(),
    );
  });
});
