import { Inject, Injectable } from '@nestjs/common';
import { IStorageService, STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import { PURGE_MAX_PASSES } from '../../../../shared/purge/tenant-purge-kit.constants';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import {
  tenantStoragePrefixes,
  type TenantStoragePrefix,
} from '../../domain/tenant-storage-prefixes';

export interface PurgeTenantStorageUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeTenantStorageUseCaseResult = ExecuteTenantPurgeWorkResult;

/** Objects one `deletePrefix` call may delete: GCS's listing page size. */
export const STORAGE_BATCH_SIZE = 1000;
/** `deletePrefix` calls per folder before the use case fails loudly (1000 x 2000 = 2M objects). */
export const STORAGE_MAX_BATCHES = PURGE_MAX_PASSES;
/**
 * A batch starts only with this much of the delivery's time budget left. The kit checks the budget
 * before it records a batch, so a batch that ran past the deadline would be deleted but not
 * counted; the margin (a batch of 1000 deletions takes a few seconds) makes that a rare overrun
 * instead of the normal way a delivery ends.
 */
export const STORAGE_BATCH_MARGIN_MS = 10_000;
/** Extra full passes over the three folders that may still find an object before it fails. */
export const STORAGE_VERIFY_MAX_PASSES = 3;

const PAIR_INDEX_KEY = 'pairIndex';

/**
 * The STORAGE step of a tenant purge (UC-132 step 3, M27-S05): erases every object of the tenant
 * in the three folders `tenantStoragePrefixes` names, then lists them again until nothing is found.
 * It runs through the kit (`TenantPurgeWorkService`: admission, durable replay, lease, time budget
 * and the completion event), like the PLATFORM root step.
 *
 * Each batch is deleted through `IStorageService.deletePrefix` **outside any transaction**; only
 * afterwards does `session.eraseTable` record it, with a callback that does no I/O and returns the
 * number just deleted. A crash between the two loses that batch's count (at most
 * `STORAGE_BATCH_SIZE`) and never overcounts: the counts are a lower bound, and the verification
 * pass, not the counts, proves the folders are empty (decided 2026-12-23, plan/M27-TENANT-PURGE.md
 * § M27-S05). `eraseTable` starts a fresh inner cap on every call, so the use case bounds its own
 * outer loop with `STORAGE_MAX_BATCHES`.
 */
@Injectable()
export class PurgeTenantStorageUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-storage';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(STORAGE_SERVICE) private readonly storage: IStorageService,
  ) {}

  execute(input: PurgeTenantStorageUseCaseInput): Promise<PurgeTenantStorageUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'STORAGE',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    const folders = tenantStoragePrefixes(tenantId);
    const stored = session.checkpoint[PAIR_INDEX_KEY];
    const resumeAt = typeof stored === 'number' && stored >= 0 ? stored : 0;
    for (let index = resumeAt; index < folders.length; index++) {
      await this.drain(folders[index], session);
      await session.saveCheckpoint({ [PAIR_INDEX_KEY]: index + 1 });
    }
    await this.verify(folders, session);
  }

  /** Lists every folder again; any object found is deleted and the pass repeats, up to the cap. */
  private async verify(
    folders: readonly TenantStoragePrefix[],
    session: TenantPurgeWorkSession,
  ): Promise<void> {
    for (let pass = 0; pass < STORAGE_VERIFY_MAX_PASSES; pass++) {
      let found = 0;
      for (const folder of folders) found += await this.drain(folder, session);
      if (found === 0) return;
    }
    throw new TenantPurgeEraserExhaustedError(STORAGE_VERIFY_MAX_PASSES);
  }

  /** Deletes the folder batch by batch until a call finds nothing; returns the objects it deleted. */
  private async drain(
    folder: TenantStoragePrefix,
    session: TenantPurgeWorkSession,
  ): Promise<number> {
    let total = 0;
    for (let batch = 0; batch < STORAGE_MAX_BATCHES; batch++) {
      // Ends this delivery with the checkpoint as it stands and enqueues the continuation.
      if (session.remainingMs() < STORAGE_BATCH_MARGIN_MS)
        session.continueWith({ ...session.checkpoint });
      const { listed, deleted } = await this.storage.deletePrefix(
        folder.prefix,
        folder.bucket,
        STORAGE_BATCH_SIZE,
      );
      // Empty is what the listing says; the count is only what this call removed.
      if (listed === 0) return total;
      total += deleted;
      await this.record(folder.countKey, deleted, session);
    }
    throw new TenantPurgeEraserExhaustedError(STORAGE_MAX_BATCHES);
  }

  /** Commits a batch that already happened: the callback returns its count once, then 0. */
  private async record(
    countKey: string,
    deleted: number,
    session: TenantPurgeWorkSession,
  ): Promise<void> {
    let pending = deleted;
    await session.eraseTable(countKey, async () => {
      const count = pending;
      pending = 0;
      return count;
    });
  }
}
