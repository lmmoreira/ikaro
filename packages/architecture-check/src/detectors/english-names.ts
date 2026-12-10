import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Finding, ScanResult } from '../model';

const RULE = 'english-names';
const POLICY_FILE = 'packages/architecture-check/architecture-policy.json';
const REMEDIATION =
  'name it in English and keep the language in the values of packages/i18n/locales/** (a spec, a prototype or an older name is not precedent; docs/ANTI_PATTERNS.md)';

// A locale file is read for its key names only (its values and its pt-BR path are the language by
// design), and the pt-BR content copy of the hotsite templates is not read at all.
const LOCALE_FILE = /^packages\/i18n\/locales\/.+\.json$/;
const CONTENT_COPY_PREFIX = 'packages/hotsite-templates/copy/';
const SCANNED_ROOTS = /^(apps|packages)\//;
const SKIPPED_SEGMENTS = new Set(['node_modules', 'dist', '.next', 'coverage']);
const SOURCE_FILE = /\.(ts|tsx)$/;

const LOCALE_KEY = /^\s*"([^"]+)"\s*:/;
const TEST_ID = /(?:data-testid|testId)(?:=|: ?)["']([A-Za-z0-9_.:-]+)["']/g;
const EXPORTED_NAME =
  /^\s*export (?:default )?(?:async )?(?:abstract )?(?:const|function|class|interface|type|enum) ([A-Za-z0-9_]+)/;

export interface EnglishNamesException {
  path: string;
  name: string;
  rationale: string;
  owner: string;
  reviewBy: string;
}

export type FileReader = (path: string) => string;

// Everything in code is English: a path or route segment, an i18n key name, a test id and the name a
// file exports. Strings, comments and test copy are not read (a UI text or a spec is legitimately
// Portuguese), and a name is split into words (camelCase, hyphens) and matched whole, so `contact`,
// `account` and `entrance` never hit a word of the closed list.
//
// A name that predates the rule is excepted by exact path and name, with a rationale, an owner and a
// review date; an exception that matches nothing fails, so renaming a name forces its exception out.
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
      const word = portugueseWordIn(hit.name, words);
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
  return (
    SCANNED_ROOTS.test(file) &&
    !file.startsWith(CONTENT_COPY_PREFIX) &&
    !file.split('/').some((segment) => SKIPPED_SEGMENTS.has(segment))
  );
}

interface NameHit {
  kind: string;
  name: string;
  line: number;
}

// A source file is judged by its path and by the names it declares; a locale file by its key names;
// any other file by its path alone (a Portuguese folder or file name is a name too).
function namesIn(file: string, readFile: FileReader): NameHit[] {
  if (LOCALE_FILE.test(file)) return localeKeys(readFile(file));
  const hits: NameHit[] = [{ kind: 'path', name: file, line: 1 }];
  if (SOURCE_FILE.test(file)) hits.push(...sourceNames(readFile(file)));
  return hits;
}

function localeKeys(text: string): NameHit[] {
  const hits: NameHit[] = [];
  text.split('\n').forEach((lineText, index) => {
    const match = LOCALE_KEY.exec(lineText);
    if (match?.[1]) hits.push({ kind: 'i18n key', name: match[1], line: index + 1 });
  });
  return hits;
}

function sourceNames(text: string): NameHit[] {
  const hits: NameHit[] = [];
  text.split('\n').forEach((lineText, index) => {
    const line = index + 1;
    for (const match of lineText.matchAll(TEST_ID)) {
      if (match[1]) hits.push({ kind: 'test id', name: match[1], line });
    }
    const exported = EXPORTED_NAME.exec(lineText);
    if (exported?.[1]) hits.push({ kind: 'exported name', name: exported[1], line });
  });
  return hits;
}

// The words of a name: camelCase and every run of other characters split it; lower-cased.
export function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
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
