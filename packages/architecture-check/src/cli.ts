import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Project } from 'ts-morph';
import {
  checkAgentContextFile,
  type AgentContextPolicy,
  checkAggregatePropsUseSharedValueObjects,
  checkBffTypesLiveInModuleFiles,
  checkCatalogCoverage,
  checkClosedEnumRegistry,
  checkDocDetectorCitations,
  checkDocLinkIntegrity,
  checkDocOrientation,
  checkDocSizeAnnotations,
  checkDomainEventsHaveAuditLogSubscription,
  checkEnglishNames,
  englishNamesPolicy,
  checkEntityBuilderPrimaryKeyDefaults,
  checkErrorMapperCoverage,
  checkGlobalModuleExportPairing,
  checkIkaroTypesDrift,
  checkJourneyIntegrity,
  checkJestCacheDirectory,
  checkLockCatalogCoverage,
  checkNoJestFnForRepositoryOrPortMocks,
  checkOccupancyReleaseChokePoint,
  checkPrimitiveFieldsValidatedAtConstruction,
  checkPrototypeChainSafety,
  checkReverseDiAlias,
  checkSharedValueObjectErrorMapperCoverage,
  checkEventHandlerSuspensionDeclaration,
  checkTenantAccessRouteMetadata,
  checkTestBuilderCoverage,
  checkTestDataHarnessRegistrations,
  checkTransactionalIo,
  checkTransactionalSaves,
  checkUnsafeUseExisting,
  checkUseCaseInputNaming,
  checkUseCaseResultNaming,
  checkValueObjectCreateNeverThrowsBareError,
  classifyScanResults,
  mergeScanResults,
  type AggregateValueObjectConcept,
  type BffInlineTypeException,
  type ClosedEnumRegistryEntry,
  type ConstructionValidationTarget,
  type DocLinkIntegrityPolicy,
  type DocOrientationPolicy,
  type ErrorMapperException,
  type ExternalSideEffectPort,
  type IkaroTypesDriftException,
  type JestCacheDirectoryException,
  type TenantAccessRoutePolicy,
  type TestDataHarnessRegistration,
} from './index';
import { resolveCatalogChangeContext } from './catalog-change-context';
import {
  JOURNEY_BASELINE_FILE,
  parseBaseline,
  resolveJourneyChangeContext,
} from './journeys/journey-change-context';
import { loadProject } from './project';

const root = resolve(__dirname, '../../..');
const agentContextPolicy = JSON.parse(
  readFileSync(resolve(root, 'packages/architecture-check/agent-context-policy.json'), 'utf8'),
) as AgentContextPolicy;
const policy = JSON.parse(
  readFileSync(resolve(root, 'packages/architecture-check/architecture-policy.json'), 'utf8'),
) as {
  exceptions?: Array<{
    rule: string;
    class?: string;
    context?: string;
    path?: string;
    property?: string;
    name?: string;
    rationale?: string;
    owner?: string;
    reviewBy?: string;
  }>;
  externalSideEffectPorts?: ExternalSideEffectPort[];
  testDataHarnessRegistrations?: TestDataHarnessRegistration[];
  aggregateValueObjectRegistry?: AggregateValueObjectConcept[];
  voConstructionValidationRegistry?: ConstructionValidationTarget[];
  closedEnumRegistry?: ClosedEnumRegistryEntry[];
  docLinkIntegrity?: DocLinkIntegrityPolicy;
  docOrientation?: DocOrientationPolicy;
  tenantAccessRouteMetadata?: TenantAccessRoutePolicy;
  englishNames?: { portugueseWords: string[] };
  projects?: string[];
};
const projectPaths = policy.projects ?? [];
const projects: Project[] = [];
for (const path of projectPaths) {
  const config = JSON.parse(readFileSync(resolve(root, path), 'utf8')) as { include?: string[] };
  if (!config.include?.length) throw new Error(`${path} has no explicit include targets.`);
  process.stdout.write(
    `[architecture-check] registered ${path} (${config.include.length} include pattern(s))\n`,
  );
  projects.push(loadProject(root, path));
}
function requireProject(tsconfigPath: string): Project {
  const index = projectPaths.indexOf(tsconfigPath);
  const project = index >= 0 ? projects[index] : undefined;
  if (!project) throw new Error(`The architecture policy must register ${tsconfigPath}.`);
  return project;
}

const backend = requireProject('apps/backend/tsconfig.json');
const bff = requireProject('apps/bff/tsconfig.json');
const web = requireProject('apps/web/tsconfig.json');
const types = requireProject('packages/types/tsconfig.json');
const validation = requireProject('packages/validation/tsconfig.json');
const intentionalErrorMapperGaps: ErrorMapperException[] = (policy.exceptions ?? [])
  .filter(
    (exception): exception is { rule: string; class: string; path: string } =>
      exception.rule === 'error-mapper-coverage' &&
      Boolean(exception.class) &&
      Boolean(exception.path),
  )
  .map((exception) => ({ class: exception.class, path: exception.path }));
const intentionalMapperlessContexts = new Set(
  (policy.exceptions ?? [])
    .filter(
      (exception) => exception.rule === 'shared-vo-error-mapper-coverage' && exception.context,
    )
    .map((exception) => exception.context!),
);
const externalSideEffectPorts = policy.externalSideEffectPorts;
if (!externalSideEffectPorts?.length) {
  throw new Error('The architecture policy must register at least one external-side-effect port.');
}
const testDataHarnessRegistrations = policy.testDataHarnessRegistrations;
if (!testDataHarnessRegistrations?.length) {
  throw new Error('The architecture policy must register at least one test-data-harness file.');
}
const aggregateValueObjectRegistry = policy.aggregateValueObjectRegistry;
if (!aggregateValueObjectRegistry?.length) {
  throw new Error(
    'The architecture policy must register at least one aggregate value-object concept.',
  );
}
const aggregatePrimitiveVoExemptions = (policy.exceptions ?? [])
  .filter(
    (exception): exception is { rule: string; path: string; property: string } =>
      exception.rule === 'aggregate-primitive-vo' &&
      Boolean(exception.path) &&
      Boolean(exception.property),
  )
  .map((exception) => ({ path: exception.path, property: exception.property }));
const voConstructionValidationRegistry = policy.voConstructionValidationRegistry;
if (!voConstructionValidationRegistry?.length) {
  throw new Error(
    'The architecture policy must register at least one VO construction-validation target.',
  );
}
const bffInlineTypeExceptions: BffInlineTypeException[] = (policy.exceptions ?? [])
  .filter(
    (exception): exception is { rule: string; path: string; name: string } =>
      exception.rule === 'bff-controller-inline-type' &&
      Boolean(exception.path) &&
      Boolean(exception.name),
  )
  .map((exception) => ({ path: exception.path, name: exception.name }));
const ikaroTypesDriftExceptions: IkaroTypesDriftException[] = (policy.exceptions ?? [])
  .filter(
    (exception): exception is { rule: string; path: string; name: string } =>
      exception.rule === 'ikaro-types-drift' && Boolean(exception.path) && Boolean(exception.name),
  )
  .map((exception) => ({ path: exception.path, name: exception.name }));
// Not filtered like the others: an entry missing a field must reach the detector, which rejects it.
const jestCacheDirectoryExceptions: JestCacheDirectoryException[] = (policy.exceptions ?? [])
  .filter((exception) => exception.rule === 'jest-cache-directory')
  .map((exception) => ({
    path: exception.path ?? '',
    rationale: exception.rationale ?? '',
    owner: exception.owner ?? '',
    reviewBy: exception.reviewBy ?? '',
  }));
const englishNames = englishNamesPolicy(policy);
const catalogBaseline = (
  JSON.parse(
    readFileSync(
      resolve(root, 'packages/architecture-check/catalog-coverage-baseline.json'),
      'utf8',
    ),
  ) as { uncataloguedComponents: string[] }
).uncataloguedComponents;
const catalogCoverageExceptions = (policy.exceptions ?? [])
  .filter((exception) => exception.rule === 'catalog-coverage')
  .map((exception) => ({
    path: exception.path ?? '',
    rationale: exception.rationale ?? '',
    owner: exception.owner ?? '',
    reviewBy: exception.reviewBy ?? '',
  }));
const closedEnumRegistry = policy.closedEnumRegistry;
if (!closedEnumRegistry?.length) {
  throw new Error('The architecture policy must register at least one closed-enum registry entry.');
}

const docLinkIntegrity = policy.docLinkIntegrity;
if (!docLinkIntegrity) {
  throw new Error('The architecture policy must define docLinkIntegrity.');
}
const tenantAccessRouteMetadata = policy.tenantAccessRouteMetadata;
if (
  !tenantAccessRouteMetadata?.entitlementDecorators.length ||
  !tenantAccessRouteMetadata.suspensionDecorators.length
) {
  throw new Error(
    'The architecture policy must define tenantAccessRouteMetadata with its entitlement and suspension decorators.',
  );
}
const docOrientation = policy.docOrientation;
if (!docOrientation) {
  throw new Error('The architecture policy must define docOrientation.');
}
// Every file that exists in the working tree and is not ignored: tracked plus new-but-unstaged,
// minus files staged for deletion, so a citation is judged against the live tree.
const repositoryFiles = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard'],
  { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
)
  .split('\n')
  .filter((file) => file && existsSync(resolve(root, file)));

const git = (args: string[]): string =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
const catalogChange = resolveCatalogChangeContext(git, Boolean(process.env.CI));
const journeyChange = resolveJourneyChangeContext(git, Boolean(process.env.CI));
if (catalogChange.status === 'unresolved' && !catalogChange.ci) {
  process.stdout.write(
    '[architecture-check] catalog-coverage: change check SKIPPED (no merge-base with origin/main; fetch it to run the check locally)\n',
  );
}

const repositoryFileSet = new Set(repositoryFiles);
const journeyIntegrity = checkJourneyIntegrity({
  files: repositoryFiles,
  reader: {
    read: (path) => readFileSync(resolve(root, path), 'utf8'),
    exists: (path) => repositoryFileSet.has(path),
    list: (folder) => repositoryFiles.filter((file) => file.startsWith(`${folder}/`)),
  },
  baseline: parseBaseline(readFileSync(resolve(root, JOURNEY_BASELINE_FILE), 'utf8')),
  portugueseWords: englishNames.words,
  exceptions: (policy.exceptions ?? [])
    .filter((exception) => exception.rule === 'journey-integrity')
    .map((exception) => ({
      path: exception.path ?? '',
      rationale: exception.rationale ?? '',
      owner: exception.owner ?? '',
      reviewBy: exception.reviewBy ?? '',
    })),
  change: journeyChange,
});
if (journeyChange.status === 'unresolved' && !journeyChange.ci) {
  process.stdout.write(
    '[architecture-check] journey-integrity: new-file checks SKIPPED (no merge-base with origin/main; fetch it to run them locally)\n',
  );
}
const { all, nonFrozen } = journeyIntegrity.totals;
process.stdout.write(
  `[architecture-check] journey-integrity: trend all prototypes hex=${all.hex} inline-styles=${all.inlineStyles}; non-frozen hex=${nonFrozen.hex} inline-styles=${nonFrozen.inlineStyles}\n`,
);

const results = [
  journeyIntegrity,
  checkAgentContextFile(root, agentContextPolicy),
  checkDocLinkIntegrity(root, docLinkIntegrity, repositoryFiles),
  checkDocOrientation(root, docOrientation, repositoryFiles),
  checkJestCacheDirectory(root, repositoryFiles, jestCacheDirectoryExceptions),
  checkEnglishNames(root, repositoryFiles, englishNames.words, englishNames.exceptions),
  checkTransactionalIo(backend, externalSideEffectPorts),
  checkTransactionalSaves(backend),
  checkErrorMapperCoverage(backend, intentionalErrorMapperGaps),
  checkUnsafeUseExisting(backend),
  checkReverseDiAlias(backend),
  checkGlobalModuleExportPairing(backend),
  mergeScanResults('error-prototype-chain', [
    checkPrototypeChainSafety(backend),
    checkPrototypeChainSafety(bff),
    checkPrototypeChainSafety(web),
  ]),
  checkValueObjectCreateNeverThrowsBareError(backend),
  checkSharedValueObjectErrorMapperCoverage(backend, intentionalMapperlessContexts),
  checkTestBuilderCoverage(backend),
  checkEntityBuilderPrimaryKeyDefaults(backend),
  checkTestDataHarnessRegistrations(backend, testDataHarnessRegistrations),
  checkNoJestFnForRepositoryOrPortMocks(backend),
  checkOccupancyReleaseChokePoint(backend),
  checkLockCatalogCoverage(backend, readFileSync(resolve(root, 'docs/LOCK_CATALOG.md'), 'utf8')),
  checkDomainEventsHaveAuditLogSubscription(backend),
  checkAggregatePropsUseSharedValueObjects(
    backend,
    aggregateValueObjectRegistry,
    aggregatePrimitiveVoExemptions,
  ),
  checkPrimitiveFieldsValidatedAtConstruction(backend, voConstructionValidationRegistry),
  checkUseCaseResultNaming(backend),
  checkUseCaseInputNaming(backend),
  checkBffTypesLiveInModuleFiles(bff, bffInlineTypeExceptions),
  checkIkaroTypesDrift(web, types, ikaroTypesDriftExceptions),
  checkClosedEnumRegistry([validation, types], closedEnumRegistry),
  checkTenantAccessRouteMetadata([backend], tenantAccessRouteMetadata),
  checkEventHandlerSuspensionDeclaration(backend),
  checkCatalogCoverage(web, {
    repositoryFiles,
    baseline: catalogBaseline,
    exceptions: catalogCoverageExceptions,
    change: catalogChange,
  }),
];
// Documentation that names a detector or a doc size is checked against what this run just computed.
const KNOWN_RULE_IDS = new Set([
  ...results.map((result) => result.rule),
  'doc-detector-citations',
  'doc-size-annotations',
]);
const AGENT_CONTEXT_FILE = '.copilot/context.md';
const docFilesCitingDetectors = repositoryFiles.filter(
  (file) =>
    file.endsWith('.md') &&
    (file.startsWith('docs/') ||
      file.startsWith('.claude/commands/') ||
      file === AGENT_CONTEXT_FILE) &&
    !file.startsWith('docs/discovery/'),
);
results.push(
  checkDocDetectorCitations(root, docFilesCitingDetectors, KNOWN_RULE_IDS),
  checkDocSizeAnnotations(root, AGENT_CONTEXT_FILE),
);
const zeroTargetResults = results.filter((result) => result.scannedTargets === 0);
const { errors, failed } = classifyScanResults(results);

for (const result of results) {
  process.stdout.write(
    `[architecture-check] ${result.rule}: scanned ${result.scannedTargets} target(s)\n`,
  );
}
for (const result of zeroTargetResults) {
  process.stderr.write(`[architecture-check] ${result.rule}: zero targets discovered\n`);
}
for (const finding of errors) {
  process.stderr.write(`${finding.file}:${finding.line} [${finding.rule}] ${finding.message}\n`);
}
if (failed) process.exitCode = 1;
