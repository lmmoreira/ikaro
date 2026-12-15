import { CallExpression, Node, Project, SyntaxKind } from 'ts-morph';
import type { Finding, ScanResult } from '../model';
import { sourceLine } from '../project';
import { isRawTransactionManagerRun } from './transaction-boundary';

const RULE = 'tenant-write-admission';

export interface TenantWriteAdmissionException {
  path: string;
  rationale: string;
  owner: string;
  reviewBy: string;
}

// Every place that opens a database transaction is either a tenant data writer, which opens it
// through `ITenantAdmittedTransaction` (P-W1 shared, then a fresh purge read: docs/LOCK_CATALOG.md,
// M27-S03c), or a file the registry lists with its reason (a retained financial fact, the purge's
// own work, outbox and inbox plumbing, a delete-only retention job, the transaction machinery).
// Opening it any other way reopens the race against a purge and nothing fails at runtime.
function isTransactionOpen(call: CallExpression): boolean {
  if (isRawTransactionManagerRun(call)) return true;
  const expression = call.getExpression();
  return Node.isIdentifier(expression) && expression.getText() === 'runInNewTransaction';
}

function relativeToRepo(filePath: string): string {
  const index = filePath.indexOf('apps/backend/src/');
  return index >= 0 ? filePath.slice(index) : filePath;
}

export function checkTenantWriteAdmission(
  project: Project,
  exceptions: TenantWriteAdmissionException[],
): ScanResult {
  const findings: Finding[] = [];
  let scannedTargets = 0;
  const exempt = new Map(exceptions.map((exception) => [exception.path, exception]));
  const seenExempt = new Set<string>();

  for (const exception of exceptions) {
    if (!exception.rationale || !exception.owner || !exception.reviewBy) {
      findings.push({
        rule: RULE,
        file: exception.path,
        line: 1,
        message: `The ${RULE} exemption for ${exception.path} needs a rationale, an owner and a review date.`,
      });
    }
  }

  for (const sourceFile of project.getSourceFiles()) {
    const path = sourceFile.getFilePath();
    if (
      sourceFile.isDeclarationFile() ||
      /\.spec\.ts$|\.integration\.spec\.ts$/.test(path) ||
      /apps\/backend\/src\/test\//.test(path) ||
      !/apps\/backend\/src\//.test(path)
    )
      continue;
    const opens = sourceFile
      .getDescendantsOfKind(SyntaxKind.CallExpression)
      .filter((call) => isTransactionOpen(call));
    if (opens.length === 0) continue;
    scannedTargets += opens.length;
    const repoPath = relativeToRepo(path);
    if (exempt.has(repoPath)) {
      seenExempt.add(repoPath);
      continue;
    }
    findings.push({
      rule: RULE,
      file: path,
      line: sourceLine(sourceFile, opens[0].getStart()),
      message:
        'A tenant data writer must open its transaction through ITenantAdmittedTransaction (TENANT_ADMITTED_TRANSACTION) so it takes P-W1 shared and reads the purge flag first; a path that must still write after a purge is admitted is listed under "exceptions" (rule tenant-write-admission) with its rationale.',
    });
  }

  for (const exception of exceptions) {
    if (seenExempt.has(exception.path)) continue;
    if (project.getSourceFiles().length === 0) continue;
    findings.push({
      rule: RULE,
      file: exception.path,
      line: 1,
      message: `The ${RULE} exemption for ${exception.path} is stale: that file no longer opens a transaction, so the entry must be removed.`,
    });
  }

  return { rule: RULE, scannedTargets, findings };
}
