import { BatchEraser } from './batch-eraser';
import {
  TenantPurgeEraserExhaustedError,
  TenantPurgeInvalidBatchResultError,
} from './tenant-purge-work.errors';

describe('BatchEraser', () => {
  const eraser = new BatchEraser();

  it('batch_eraser_sums_counts_until_a_batch_returns_zero', async () => {
    const batches = [500, 500, 120, 0];
    const limits: number[] = [];
    const total = await eraser.eraseInBatches(
      async (limit) => {
        limits.push(limit);
        return batches.shift() ?? 0;
      },
      { batchSize: 500 },
    );
    expect(total).toBe(1120);
    expect(limits).toEqual([500, 500, 500, 500]);
  });

  it('returns 0 without deleting when the first batch is empty', async () => {
    await expect(eraser.eraseInBatches(async () => 0)).resolves.toBe(0);
  });

  it('batch_eraser_fails_loudly_past_max_passes', async () => {
    let calls = 0;
    await expect(
      eraser.eraseInBatches(
        async () => {
          calls += 1;
          return 1;
        },
        { batchSize: 10, maxPasses: 3 },
      ),
    ).rejects.toBeInstanceOf(TenantPurgeEraserExhaustedError);
    expect(calls).toBe(3);
  });

  it.each([-1, 1.5, Number.NaN])('rejects a batch result of %p', async (value) => {
    await expect(eraser.eraseInBatches(async () => value)).rejects.toBeInstanceOf(
      TenantPurgeInvalidBatchResultError,
    );
  });
});
