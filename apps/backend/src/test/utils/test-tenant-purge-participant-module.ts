import { Global, Module } from '@nestjs/common';
import { SystemClock } from '../../shared/infrastructure/clock/system-clock.adapter';
import { CLOCK } from '../../shared/ports/clock.port';
import { TENANT_PURGE_DISPATCH_VALIDATOR } from '../../shared/ports/tenant-purge-dispatch-validator.port';
import { TENANT_PURGE_FAILURE_RECORDER } from '../../shared/ports/tenant-purge-failure-recorder.port';
import { InMemoryTenantPurgeDispatchValidator } from '../infrastructure/in-memory-tenant-purge-dispatch-validator';
import { InMemoryTenantPurgeFailureRecorder } from '../infrastructure/in-memory-tenant-purge-failure-recorder';

// A participant context's integration app does not import Billing, which provides the purge kit's
// admission validator and failure recorder (`BillingTenantPurgeDispatchValidator`, tested in
// M27-S04/S13). This stand-in admits every delivery and records failures in memory; the work row
// still needs a real `billing.tenant_purge_jobs` row (its composite FK), which the spec seeds.
@Global()
@Module({
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    { provide: TENANT_PURGE_DISPATCH_VALIDATOR, useClass: InMemoryTenantPurgeDispatchValidator },
    { provide: TENANT_PURGE_FAILURE_RECORDER, useClass: InMemoryTenantPurgeFailureRecorder },
  ],
  exports: [CLOCK, TENANT_PURGE_DISPATCH_VALIDATOR, TENANT_PURGE_FAILURE_RECORDER],
})
class TestTenantPurgeParticipantModule {}

export function testTenantPurgeParticipantModule() {
  return TestTenantPurgeParticipantModule;
}
