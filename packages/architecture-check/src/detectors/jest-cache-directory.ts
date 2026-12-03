import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Node, Project, SyntaxKind, type Expression, type ObjectLiteralExpression } from 'ts-morph';
import type { Finding, ScanResult } from '../model';

const RULE = 'jest-cache-directory';
const POLICY_FILE = 'packages/architecture-check/architecture-policy.json';
const HELPER = 'jestCacheDirectory';
const HELPER_MODULE = 'scripts/jest-cache-directory.cjs';
const CONFIG_FILE = /(^|\/)jest\.config\.(?:ts|js|cjs|mjs)$/;
const REMEDIATION = `set \`cacheDirectory: ${HELPER}('<package>')\`, imported from ${HELPER_MODULE} (Jest's default cache lives under os.tmpdir(), a RAM-backed tmpfs on the development host; docs/ENGINEERING_RULES_TESTING.md § Where the Jest cache lives)`;

export interface JestCacheDirectoryException {
  path: string;
  rationale: string;
  owner: string;
  reviewBy: string;
}

// Every Jest config, and every inline project of a config, must set `cacheDirectory` to a call of
// the shared helper (or to a same-file const initialised by one). A config that sets nothing falls
// back to Jest's default under `os.tmpdir()`, and so does one that builds its own path: the point of
// requiring the helper rather than only forbidding `/tmp` is that a hand-written path through a
// variable would pass a forbidden-pattern check and still land on tmpfs. The configs sit outside
// every tsconfig `include`, so they are read from the repository's file list, not a ts-morph project.
export function checkJestCacheDirectory(
  rootDir: string,
  files: string[],
  exceptions: JestCacheDirectoryException[],
): ScanResult {
  const findings: Finding[] = [...validateExceptions(exceptions)];
  const configs = files.filter(
    (file) => CONFIG_FILE.test(file) && !file.split('/').includes('node_modules'),
  );
  const excepted = new Set(exceptions.map((exception) => exception.path));

  for (const path of excepted) {
    if (!configs.includes(path)) {
      findings.push({
        rule: RULE,
        file: POLICY_FILE,
        line: 1,
        message: `The ${RULE} exception for "${path}" matches no Jest config; remove it.`,
      });
    }
  }

  const project = new Project({ useInMemoryFileSystem: true });
  for (const file of configs) {
    if (excepted.has(file)) continue;
    const sourceFile = project.createSourceFile(
      file,
      readFileSync(resolve(rootDir, file), 'utf8'),
      {
        overwrite: true,
      },
    );
    findings.push(...checkConfigFile(file, sourceFile));
  }
  return { rule: RULE, scannedTargets: configs.length, findings };
}

function validateExceptions(exceptions: JestCacheDirectoryException[]): Finding[] {
  const findings: Finding[] = [];
  for (const exception of exceptions) {
    for (const field of ['path', 'rationale', 'owner', 'reviewBy'] as const) {
      if (!exception[field]?.trim()) {
        findings.push({
          rule: RULE,
          file: POLICY_FILE,
          line: 1,
          message: `A ${RULE} exception needs a non-empty "${field}" (exact path, rationale, owner and review date; no wildcard exceptions): ${JSON.stringify(exception)}.`,
        });
      }
    }
    if (exception.path?.includes('*')) {
      findings.push({
        rule: RULE,
        file: POLICY_FILE,
        line: 1,
        message: `A ${RULE} exception names an exact path, not a wildcard: "${exception.path}".`,
      });
    }
  }
  return findings;
}

function checkConfigFile(
  file: string,
  sourceFile: ReturnType<Project['createSourceFile']>,
): Finding[] {
  const report = (node: Node | undefined, message: string): Finding => ({
    rule: RULE,
    file,
    line: node ? node.getStartLineNumber() : 1,
    message: `${message}: ${REMEDIATION}.`,
  });

  const config = exportedConfigObject(sourceFile);
  if (!config) {
    return [report(undefined, 'The exported Jest config is not a statically readable object')];
  }

  const findings: Finding[] = [];
  const own = checkCacheDirectory(config, 'The config', report);
  if (own) findings.push(own);
  // A call to a local function of the same name would pass the check above, so the import counts.
  else if (!hasHelperImport(sourceFile)) {
    findings.push(report(config, `The config does not import ${HELPER} from ${HELPER_MODULE}`));
  }

  // A `projects` value this check cannot read (`makeProjects()`, an imported value, a spread) could
  // hold inline projects with no cacheDirectory, so it fails closed instead of passing silently.
  const projects = config.getProperty('projects');
  if (projects) {
    const array = resolveExpression(propertyValue(projects));
    if (!array || !Node.isArrayLiteralExpression(array)) {
      findings.push(report(projects, 'The `projects` value is not a statically readable array'));
      return findings;
    }
    for (const element of array.getElements()) {
      if (Node.isStringLiteral(element)) continue;
      const project = asObject(element);
      if (!project) {
        findings.push(report(element, 'A `projects` entry is not a statically readable object'));
        continue;
      }
      const finding = checkCacheDirectory(project, projectLabel(project), report);
      if (finding) findings.push(finding);
    }
  }
  return findings;
}

function checkCacheDirectory(
  object: ObjectLiteralExpression,
  label: string,
  report: (node: Node | undefined, message: string) => Finding,
): Finding | undefined {
  // A spread can carry (or replace) `cacheDirectory` and `projects` after the named property, so the
  // properties this check reads would not be the effective ones: fail closed instead.
  const spread = object.getProperties().find((candidate) => Node.isSpreadAssignment(candidate));
  if (spread) {
    return report(spread, `${label} spreads another object, which can override cacheDirectory`);
  }
  const property = object.getProperty('cacheDirectory');
  if (!property) return report(object, `${label} sets no cacheDirectory`);
  if (isHelperCall(resolveExpression(propertyValue(property)))) return undefined;
  return report(property, `${label} sets cacheDirectory to something other than ${HELPER}(...)`);
}

// The value of `key: value` or of a shorthand `key` (which stands for the same-named const).
function propertyValue(property: Node): Expression | undefined {
  if (Node.isShorthandPropertyAssignment(property)) return property.getNameNode();
  if (Node.isPropertyAssignment(property)) return property.getInitializer();
  return undefined;
}

function projectLabel(project: ObjectLiteralExpression): string {
  const name = project.getProperty('displayName');
  if (name && Node.isPropertyAssignment(name)) {
    const initializer = name.getInitializer();
    if (initializer && Node.isStringLiteral(initializer)) {
      return `The "${initializer.getLiteralValue()}" project`;
    }
  }
  return 'A `projects` entry';
}

function isHelperCall(expression: Expression | undefined): boolean {
  return (
    !!expression &&
    Node.isCallExpression(expression) &&
    expression.getExpression().getText() === HELPER
  );
}

function hasHelperImport(sourceFile: ReturnType<Project['createSourceFile']>): boolean {
  const imported = sourceFile
    .getImportDeclarations()
    .some(
      (declaration) =>
        declaration.getModuleSpecifierValue().endsWith(HELPER_MODULE) &&
        declaration.getNamedImports().some((named) => named.getName() === HELPER),
    );
  if (imported) return true;
  // CommonJS: `const { jestCacheDirectory } = require('.../scripts/jest-cache-directory.cjs')`.
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .some(
      (call) =>
        call.getExpression().getText() === 'require' &&
        (call.getArguments()[0]?.getText() ?? '').includes(HELPER_MODULE),
    );
}

// Strips `as X` / `satisfies X` / parentheses and follows a same-file identifier to its initializer.
function resolveExpression(expression: Expression | undefined): Expression | undefined {
  let current: Node | undefined = expression;
  for (let hops = 0; current && hops < 8; hops += 1) {
    if (
      Node.isAsExpression(current) ||
      Node.isSatisfiesExpression(current) ||
      Node.isParenthesizedExpression(current) ||
      Node.isNonNullExpression(current)
    ) {
      current = current.getExpression();
    } else if (Node.isIdentifier(current)) {
      const declaration = current.getSourceFile().getVariableDeclaration(current.getText());
      current = declaration?.getInitializer();
    } else {
      return current as Expression;
    }
  }
  return undefined;
}

function asObject(expression: Expression | undefined): ObjectLiteralExpression | undefined {
  const resolved = resolveExpression(expression);
  return resolved && Node.isObjectLiteralExpression(resolved) ? resolved : undefined;
}

// `export default X`, `export default { ... }`, `module.exports = X`.
function exportedConfigObject(
  sourceFile: ReturnType<Project['createSourceFile']>,
): ObjectLiteralExpression | undefined {
  const assignment = sourceFile.getExportAssignment((candidate) => !candidate.isExportEquals());
  if (assignment) return asObject(assignment.getExpression());
  for (const statement of sourceFile.getStatements()) {
    if (!Node.isExpressionStatement(statement)) continue;
    const expression = statement.getExpression();
    if (
      Node.isBinaryExpression(expression) &&
      expression.getOperatorToken().getText() === '=' &&
      expression.getLeft().getText() === 'module.exports'
    ) {
      return asObject(expression.getRight());
    }
  }
  return undefined;
}
