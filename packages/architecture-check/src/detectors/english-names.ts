import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ts } from 'ts-morph';
import type { Finding, ScanResult } from '../model';

const RULE = 'english-names';
const POLICY_FILE = 'packages/architecture-check/architecture-policy.json';
const REMEDIATION =
  'name it in English and keep the language in the values of packages/i18n/locales/** (a spec, a prototype or an older name is not precedent; docs/ANTI_PATTERNS.md)';

// A locale file is read for its key names only (its values and its pt-BR path are the language by
// design), and the pt-BR content copy of the hotsite templates is not read at all.
const LOCALE_FILE = /^packages\/i18n\/locales\/.+\.json$/;
const CONTENT_COPY_PREFIX = 'packages/hotsite-templates/copy/';
const CODE_ROOTS = /^(apps|packages)\//;
// Journeys and prototypes are documents: only their paths are names, and their content stays in the
// product's language. Old hand-written prototype folders keep their names until they are migrated;
// `journey-integrity` still judges a file that is newly added to one.
const DOCUMENT_ROOTS = /^(journeys|prototypes)\//;
const LEGACY_PROTOTYPE_FOLDER = /^journeys\/[^/]+\/prototypes\//;
const SKIPPED_SEGMENTS = new Set(['node_modules', 'dist', '.next', 'coverage']);
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST_ID_NAMES = new Set(['data-testid', 'testId']);

export interface EnglishNamesException {
  path: string;
  name: string;
  rationale: string;
  owner: string;
  reviewBy: string;
}

export type FileReader = (path: string) => string;

// Everything in code is English: a path or route segment, an i18n key, a test id and the names a file
// declares or exports. The source is parsed, so only real declarations count: strings, comments and
// test copy are never read (a UI text or a spec is legitimately Portuguese), and a name is split into
// words (camelCase, acronyms, hyphens) and matched whole, so `contact`, `account` and `entrance` never
// hit a word of the closed list.
//
// A name that predates the rule is excepted by exact path and name (a locale key by its full dotted
// path), with a rationale, an owner and a review date; an exception that matches nothing fails, so
// renaming a name forces its exception out.
export function checkEnglishNames(
  rootDir: string,
  files: string[],
  portugueseWords: string[],
  exceptions: EnglishNamesException[],
  readFile: FileReader = (path) => readFileSync(resolve(rootDir, path), 'utf8'),
): ScanResult {
  const findings: Finding[] = [
    ...validateExceptions(exceptions),
    ...validateWords(portugueseWords),
  ];
  const words = new Set(portugueseWords);
  const excepted = new Map(
    exceptions.map((exception) => [key(exception.path, exception.name), false]),
  );
  const targets = files.filter(isScanned);

  for (const file of targets) {
    for (const hit of namesIn(file, readFile)) {
      const word = portugueseWordIn(hit.judged ?? hit.name, words);
      if (!word) continue;
      const exceptionKey = key(file, hit.name);
      if (excepted.has(exceptionKey)) {
        excepted.set(exceptionKey, true);
        continue;
      }
      findings.push({
        rule: RULE,
        file,
        line: hit.line,
        message: `${hit.kind} "${hit.name}" has the Portuguese word "${word}": ${REMEDIATION}.`,
      });
    }
  }

  for (const [exceptionKey, used] of excepted) {
    if (used) continue;
    findings.push({
      rule: RULE,
      file: POLICY_FILE,
      line: 1,
      message: `The ${RULE} exception for ${exceptionKey.replace('\u0000', ' / ')} matches no name in the code; remove it.`,
    });
  }
  return { rule: RULE, scannedTargets: targets.length, findings };
}

function key(path: string, name: string): string {
  return `${path}\u0000${name}`;
}

function isScanned(file: string): boolean {
  if (DOCUMENT_ROOTS.test(file)) return !LEGACY_PROTOTYPE_FOLDER.test(file);
  return (
    CODE_ROOTS.test(file) &&
    !file.startsWith(CONTENT_COPY_PREFIX) &&
    !file.split('/').some((segment) => SKIPPED_SEGMENTS.has(segment))
  );
}

interface NameHit {
  kind: string;
  // What an exception names: the name itself, or a locale key's full dotted path.
  name: string;
  // The part judged for Portuguese words when it differs from `name` (a locale key's last segment:
  // each parent key is judged on its own line).
  judged?: string;
  line: number;
}

// A source file is judged by its path and by the names it declares; a locale file by its key names;
// any other file, and everything under journeys/ and prototypes/, by its path alone (a Portuguese
// folder or file name is a name too).
function namesIn(file: string, readFile: FileReader): NameHit[] {
  if (DOCUMENT_ROOTS.test(file)) return [{ kind: 'path', name: file, line: 1 }];
  if (LOCALE_FILE.test(file)) return localeKeys(readFile(file));
  const hits: NameHit[] = [{ kind: 'path', name: file, line: 1 }];
  if (SOURCE_FILE.test(file)) hits.push(...sourceNames(file, readFile(file)));
  return hits;
}

// Locale files are formatted one key per line (prettier is a CI gate), so the nesting is read from
// the lines that open and close an object or an array.
function localeKeys(text: string): NameHit[] {
  const hits: NameHit[] = [];
  const stack: string[] = [];
  text.split('\n').forEach((lineText, index) => {
    if (/^\s*[}\]],?\s*$/.test(lineText)) {
      stack.pop();
      return;
    }
    const keyMatch = /^\s*"([^"]+)"\s*:/.exec(lineText);
    if (keyMatch?.[1]) {
      const name = [...stack, keyMatch[1]].filter(Boolean).join('.');
      hits.push({ kind: 'i18n key', name, judged: keyMatch[1], line: index + 1 });
      if (/[{[]\s*$/.test(lineText)) stack.push(keyMatch[1]);
      return;
    }
    if (/^\s*[{[]\s*$/.test(lineText)) stack.push('');
  });
  return hits;
}

function scriptKind(file: string): ts.ScriptKind {
  if (/\.tsx$/.test(file)) return ts.ScriptKind.TSX;
  if (/\.jsx$/.test(file)) return ts.ScriptKind.JSX;
  if (/\.(?:js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function sourceNames(file: string, text: string): NameHit[] {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    scriptKind(file),
  );
  const hits: NameHit[] = [];
  const add = (kind: string, name: string, node: ts.Node): void => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    hits.push({ kind, name, line: line + 1 });
  };

  const visit = (node: ts.Node): void => {
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name
    ) {
      add('declared name', node.name.text, node.name);
    } else if (ts.isVariableDeclaration(node)) {
      for (const name of bindingNames(node.name)) add('declared name', name.text, name);
    } else if (ts.isExportSpecifier(node)) {
      add('exported name', node.name.text, node.name);
    } else if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)) {
      const id = TEST_ID_NAMES.has(node.name.text) ? literalText(node.initializer) : undefined;
      if (id) add('test id', id, node);
    } else if (ts.isPropertyAssignment(node)) {
      const id = TEST_ID_NAMES.has(propertyName(node.name))
        ? literalText(node.initializer)
        : undefined;
      if (id) add('test id', id, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return hits;
}

function bindingNames(name: ts.BindingName): ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name];
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? bindingNames(element.name) : [],
  );
}

function propertyName(name: ts.PropertyName): string {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : '';
}

// `data-testid="x"`, `data-testid={'x'}` and `testId: 'x'`: a literal only, never an expression.
function literalText(node: ts.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isJsxExpression(node)) return literalText(node.expression);
  return undefined;
}

// The words of a name: camelCase and acronym boundaries (`APIConta` → `API`, `Conta`) and every run
// of other characters split it; accents are dropped (`serviços` is `servicos`), lower-cased.
export function wordsOf(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

function portugueseWordIn(name: string, words: Set<string>): string | undefined {
  return wordsOf(name).find((word) => words.has(word));
}

function validateWords(words: string[]): Finding[] {
  if (words.length > 0) return [];
  return [
    {
      rule: RULE,
      file: POLICY_FILE,
      line: 1,
      message: `The architecture policy must define englishNames.portugueseWords for the ${RULE} detector; an empty list would pass everything.`,
    },
  ];
}

function validateExceptions(exceptions: EnglishNamesException[]): Finding[] {
  const findings: Finding[] = [];
  for (const exception of exceptions) {
    for (const field of ['path', 'name', 'rationale', 'owner', 'reviewBy'] as const) {
      if (!exception[field]?.trim()) {
        findings.push({
          rule: RULE,
          file: POLICY_FILE,
          line: 1,
          message: `A ${RULE} exception needs a non-empty "${field}" (exact path, name, rationale, owner and review date; no wildcard exceptions): ${JSON.stringify(exception)}.`,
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

// The slice of architecture-policy.json this detector reads, shared by the full CLI and the
// single-detector CLI (`pnpm --filter @ikaro/architecture-check run english-names`).
export interface EnglishNamesPolicyFile {
  englishNames?: { portugueseWords: string[] };
  exceptions?: Array<{
    rule: string;
    path?: string;
    name?: string;
    rationale?: string;
    owner?: string;
    reviewBy?: string;
  }>;
}

// Not filtered: an entry missing a field must reach the detector, which rejects it.
export function englishNamesPolicy(policy: EnglishNamesPolicyFile): {
  words: string[];
  exceptions: EnglishNamesException[];
} {
  return {
    words: policy.englishNames?.portugueseWords ?? [],
    exceptions: (policy.exceptions ?? [])
      .filter((exception) => exception.rule === RULE)
      .map((exception) => ({
        path: exception.path ?? '',
        name: exception.name ?? '',
        rationale: exception.rationale ?? '',
        owner: exception.owner ?? '',
        reviewBy: exception.reviewBy ?? '',
      })),
  };
}
