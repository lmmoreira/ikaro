// The files a repository-wide check reads.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Every file that exists in the working tree and is not ignored: tracked plus new-but-unstaged,
 * minus files deleted but not staged. Read NUL-delimited: in its line format git quotes a path with
 * a non-ASCII character, and the quoted text names no file.
 */
export function listRepositoryFiles(root: string): string[] {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter((file) => file && existsSync(resolve(root, file)));
}
