import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// TD37-S22 AC2 (Codex review, PR #455): reading cli.ts's exit-code contract in-process proves
// the logic is correct, but not that the real `pnpm architecture-check` command (what ci:fast
// and the pre-push hook actually run) rejects a violation. Spawns the real CLI as a subprocess
// against a real on-disk fixture, same approach as TD37-S23's e2e-quality.eslint.spec.ts AC3
// block / TD37-S18's eslint-next-plugin.eslint.spec.ts.
const repoRoot = resolve(__dirname, '../../..');
const backendContextsDir = resolve(repoRoot, 'apps/backend/src/contexts');
const bffFeaturesDir = resolve(repoRoot, 'apps/bff/src/features');

function runArchitectureCheck(): { status: number; output: string } {
  try {
    const stdout = execFileSync('pnpm', ['architecture-check'], {
      cwd: repoRoot,
      stdio: 'pipe',
      maxBuffer: 64 * 1024 * 1024,
    });
    return { status: 0, output: stdout.toString() };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'status' in error) {
      return {
        status: typeof error.status === 'number' ? error.status : 1,
        output: [
          'stdout' in error && Buffer.isBuffer(error.stdout) ? error.stdout.toString() : '',
          'stderr' in error && Buffer.isBuffer(error.stderr) ? error.stderr.toString() : '',
        ].join('\n'),
      };
    }
    return { status: 1, output: '' };
  }
}

// A wrong exit code fails with the CLI's own output in the diff, so a CI-only failure names its detector.
function expectExit(result: { status: number; output: string }, status: number): void {
  expect({ status: result.status, output: result.status === status ? '' : result.output }).toEqual({
    status,
    output: '',
  });
}

describe('AC2: a real fixture violation fails the actual pnpm architecture-check command', () => {
  it('blocks a real transactional-save violation via the actual pnpm architecture-check command, then accepts the corrected fixture', () => {
    const fixtureDir = mkdtempSync(join(backendContextsDir, '__td37s22-fixture-'));
    const applicationDir = join(fixtureDir, 'application');
    mkdirSync(applicationDir);
    const fixtureFile = join(applicationDir, 'violation.use-case.ts');

    try {
      writeFileSync(
        fixtureFile,
        [
          'export interface ViolationUseCaseResult {',
          '  readonly ok: boolean;',
          '}',
          '',
          'export interface IFixtureRepository {',
          '  save(): Promise<void>;',
          '}',
          '',
          'export class ViolationUseCase {',
          '  constructor(private readonly repository: IFixtureRepository) {}',
          '',
          '  async execute(): Promise<ViolationUseCaseResult> {',
          '    await this.repository.save();',
          '    return { ok: true };',
          '  }',
          '}',
          '',
        ].join('\n'),
      );

      const violating = runArchitectureCheck();
      expect(violating.status).not.toBe(0);
      expect(violating.output).toContain('transactional-save');
      expect(violating.output).toContain('violation.use-case.ts');

      writeFileSync(
        fixtureFile,
        [
          'export interface ITransactionManager {',
          '  run<T>(callback: () => Promise<T>): Promise<T>;',
          '}',
          '',
          'export interface ViolationUseCaseResult {',
          '  readonly ok: boolean;',
          '}',
          '',
          'export interface IFixtureRepository {',
          '  save(): Promise<void>;',
          '}',
          '',
          'export class ViolationUseCase {',
          '  constructor(',
          '    private readonly txManager: ITransactionManager,',
          '    private readonly repository: IFixtureRepository,',
          '  ) {}',
          '',
          '  async execute(): Promise<ViolationUseCaseResult> {',
          '    await this.txManager.run(async () => {',
          '      await this.repository.save();',
          '    });',
          '    return { ok: true };',
          '  }',
          '}',
          '',
        ].join('\n'),
      );

      const corrected = runArchitectureCheck();
      expectExit(corrected, 0);
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  }, 180_000);
});

describe('M25-S24: a route with no tenant-access metadata fails the real CLI', () => {
  it('exits 1 naming an unannotated route, then exits 0 once it is annotated', () => {
    const fixtureDir = mkdtempSync(join(backendContextsDir, '__m25s16-fixture-'));
    const fixtureFile = join(fixtureDir, 'gate-probe.controller.ts');

    try {
      writeFileSync(
        fixtureFile,
        [
          "import { Controller, Get } from '@nestjs/common';",
          '',
          "@Controller('gate-probe')",
          'export class GateProbeController {',
          '  @Get()',
          '  list(): void {}',
          '}',
          '',
        ].join('\n'),
      );

      const unannotated = runArchitectureCheck();
      expectExit(unannotated, 1);
      expect(unannotated.output).toContain('[tenant-access-route-metadata]');
      expect(unannotated.output).toContain('gate-probe.controller.ts');
      expect(unannotated.output).toContain('GateProbeController.list');

      writeFileSync(
        fixtureFile,
        [
          "import { Controller, Get } from '@nestjs/common';",
          '',
          "@Controller('gate-probe')",
          'export class GateProbeController {',
          '  @Get()',
          '  @NoFeatureGate()',
          "  @SuspensionAccess('DEFAULT_DENY')",
          '  list(): void {}',
          '}',
          '',
          'declare function NoFeatureGate(): MethodDecorator;',
          "declare function SuspensionAccess(policy: 'DEFAULT_DENY'): MethodDecorator;",
          '',
        ].join('\n'),
      );

      const annotated = runArchitectureCheck();
      expectExit(annotated, 0);
      expect(annotated.output).not.toContain('GateProbeController.list');
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  }, 180_000);
});

describe('M25-S33: the BFF is out of the tenant-access scan', () => {
  it('exits 0 for an unannotated BFF controller (the backend is the only enforcement point)', () => {
    const fixtureDir = mkdtempSync(join(bffFeaturesDir, '__m25s33-fixture-'));

    try {
      writeFileSync(
        join(fixtureDir, 'gate-probe.controller.ts'),
        [
          "import { Controller, Get } from '@nestjs/common';",
          '',
          "@Controller('gate-probe')",
          'export class BffGateProbeController {',
          '  @Get()',
          '  list(): void {}',
          '}',
          '',
        ].join('\n'),
      );

      const result = runArchitectureCheck();
      expectExit(result, 0);
      expect(result.output).not.toContain('BffGateProbeController');
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  }, 180_000);
});
