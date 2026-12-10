import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  checkEnglishNames,
  englishNamesPolicy,
  type EnglishNamesPolicyFile,
} from './detectors/english-names';

// The `english-names` detector on its own: what `/pre-pr` check 29 runs, so an agent sees the same
// verdict the push hook and CI give, without running every detector (`pnpm architecture-check`).
const root = resolve(__dirname, '../../..');
const policy = JSON.parse(
  readFileSync(resolve(root, 'packages/architecture-check/architecture-policy.json'), 'utf8'),
) as EnglishNamesPolicyFile;
const { words, exceptions } = englishNamesPolicy(policy);

// Every file that exists in the working tree and is not ignored: tracked plus new-but-unstaged.
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\n')
  .filter((file) => file && existsSync(resolve(root, file)));

const result = checkEnglishNames(root, files, words, exceptions);
for (const finding of result.findings) {
  process.stdout.write(`${finding.file}:${finding.line} [${finding.rule}] ${finding.message}\n`);
}
// A scan that read nothing is a failure, never a clean pass.
if (result.scannedTargets === 0) {
  process.stdout.write('english-names: zero targets discovered\n');
  process.exitCode = 1;
} else if (result.findings.length > 0) {
  process.exitCode = 1;
}
