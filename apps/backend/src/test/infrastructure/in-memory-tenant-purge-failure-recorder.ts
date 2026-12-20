import type {
  ITenantPurgeFailureRecorder,
  TenantPurgeFailure,
} from '../../shared/ports/tenant-purge-failure-recorder.port';

/** Records what it was asked and succeeds, until told to fail. */
export class InMemoryTenantPurgeFailureRecorder implements ITenantPurgeFailureRecorder {
  readonly failures: TenantPurgeFailure[] = [];
  private failure: Error | null = null;

  failWith(error: Error): void {
    this.failure = error;
  }

  async record(failure: TenantPurgeFailure): Promise<void> {
    if (this.failure) throw this.failure;
    this.failures.push(failure);
  }
}
