import type { TenantPurgeFlag } from '../../contexts/billing/application/ports/tenant-purge-flag.port';

/** The tenant purge rollout flags (M27), set per spec. Both off unless a spec turns them on. */
export class InMemoryTenantPurgeFlag implements TenantPurgeFlag {
  constructor(
    private purge = false,
    private automatic = false,
  ) {}

  /** Both flags on: what a discard and `canDiscard` need. */
  static allOn(): InMemoryTenantPurgeFlag {
    return new InMemoryTenantPurgeFlag(true, true);
  }

  set(purge: boolean, automatic: boolean): void {
    this.purge = purge;
    this.automatic = automatic;
  }

  isEnabled(): boolean {
    return this.purge;
  }

  isAutomaticEnabled(): boolean {
    return this.automatic;
  }
}
