import { withClient } from '../db/e2e-db';

// A price change the owner schedules from the dashboard adds a `feature_price_versions` row to the
// shared catalogue, and the product has no way to cancel a pending version (a non-goal of M26-S42).
// So a spec that applies one reads what the backend saved, and removes exactly its own rows, found by
// the reason it typed, so it never leaves a pending price for the next run or another spec.

export interface PriceKey {
  readonly featureKey: string;
  readonly countryCode: string;
  readonly tier: string;
}

export interface ScheduledVersion {
  readonly amountMinor: number;
  readonly effectiveFrom: string;
}

const VERSIONS_OF_PRICE = `
  FROM billing.feature_price_versions v
  JOIN billing.feature_prices p ON p.id = v.feature_price_id
 WHERE p.feature_key = $1 AND p.country_code = $2 AND p.tier = $3 AND p.cycle = 'MONTHLY'
   AND v.reason = $4`;

export function readScheduledVersions(
  price: PriceKey,
  reason: string,
): Promise<ScheduledVersion[]> {
  return withClient(async (client) => {
    const result = await client.query(
      `SELECT v.amount_minor, to_char(v.effective_from, 'YYYY-MM-DD') AS effective_from
       ${VERSIONS_OF_PRICE} ORDER BY v.created_at`,
      [price.featureKey, price.countryCode, price.tier, reason],
    );
    return result.rows.map((row) => ({
      amountMinor: Number(row.amount_minor),
      effectiveFrom: String(row.effective_from),
    }));
  });
}

export async function deleteScheduledVersions(price: PriceKey, reason: string): Promise<void> {
  await withClient(async (client) => {
    await client.query(
      `DELETE FROM billing.feature_price_versions
        WHERE id IN (SELECT v.id ${VERSIONS_OF_PRICE})`,
      [price.featureKey, price.countryCode, price.tier, reason],
    );
  });
}
