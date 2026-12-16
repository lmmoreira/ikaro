import { Injectable } from '@nestjs/common';
import { PURGE_BATCH_SIZE, PURGE_MAX_PASSES } from './tenant-purge-kit.constants';
import {
  TenantPurgeEraserExhaustedError,
  TenantPurgeInvalidBatchResultError,
} from './tenant-purge-work.errors';

export interface EraseInBatchesOptions {
  batchSize?: number;
  maxPasses?: number;
}

/**
 * The pure loop of the participant kit: calls a caller-supplied bounded `deleteBatch(limit)` until
 * it returns 0 and sums what it deleted. It touches no database and opens no transaction, so
 * `TenantPurgeWorkService` wraps each call in the one transaction that also records progress. A
 * table that still deletes after `maxPasses` calls fails loudly instead of looping forever.
 */
@Injectable()
export class BatchEraser {
  async eraseInBatches(
    deleteBatch: (limit: number) => Promise<number>,
    options: EraseInBatchesOptions = {},
  ): Promise<number> {
    const batchSize = options.batchSize ?? PURGE_BATCH_SIZE;
    const maxPasses = options.maxPasses ?? PURGE_MAX_PASSES;
    let total = 0;
    for (let pass = 0; pass < maxPasses; pass++) {
      const deleted = await deleteBatch(batchSize);
      if (!Number.isInteger(deleted) || deleted < 0) {
        throw new TenantPurgeInvalidBatchResultError(deleted);
      }
      if (deleted === 0) return total;
      total += deleted;
    }
    throw new TenantPurgeEraserExhaustedError(maxPasses);
  }
}
