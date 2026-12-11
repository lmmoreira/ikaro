import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type {
  BillingKpiReading,
  BillingKpiWindow,
  IBillingKpiRepository,
} from '../../application/ports/billing-kpi-repository.port';
import { ChargeEntity } from '../entities/charge.entity';

// One round trip, six scalar subqueries; each is served by an existing standalone index:
//  - active: `(status, past_due_since)` or the partial `reminders` index, whichever the planner picks;
//  - suspended: `(suspended_at) WHERE status = 'SUSPENDED'`;
//  - provider events: `(received_at)`;
//  - stale creations: `(provider_creation_status, provider_creation_last_attempt_at) WHERE provider_charge_id IS NULL`;
//  - stale cancels: `(status, due_date) WHERE provider_cancel_pending`.
// `$1` is the trailing-window start, `$2` the "older than 24 h" cutoff.
export const READ_KPI_SQL = `
  SELECT
    (SELECT count(*) FROM "billing"."subscriptions"
      WHERE "status" IN ('ACTIVE', 'PAST_DUE') AND NOT "exempt") AS "active_subscriptions",
    (SELECT count(*) FROM "billing"."subscriptions"
      WHERE "status" = 'SUSPENDED' AND "suspension_reason" = 'NON_PAYMENT'
        AND "suspended_at" >= $1) AS "involuntarily_suspended",
    (SELECT count(*) FROM "billing"."provider_events"
      WHERE "received_at" >= $1) AS "webhook_events",
    (SELECT percentile_cont(0.95) WITHIN GROUP (
        ORDER BY EXTRACT(EPOCH FROM ("processed_at" - "received_at")) * 1000)
       FROM "billing"."provider_events"
      WHERE "received_at" >= $1) AS "webhook_p95_ms",
    (SELECT count(*) FROM "billing"."charges"
      WHERE "status" IN ('PENDING', 'OVERDUE') AND "provider_creation_status" = 'PENDING'
        AND "provider_charge_id" IS NULL AND "created_at" < $2) AS "stale_creations",
    (SELECT count(*) FROM "billing"."charges"
      WHERE "provider_cancel_pending" AND "updated_at" < $2) AS "stale_provider_cancels"
`;

interface KpiRow {
  active_subscriptions: string;
  involuntarily_suspended: string;
  webhook_events: string;
  webhook_p95_ms: number | string | null;
  stale_creations: string;
  stale_provider_cancels: string;
}

/** Platform-wide, read-only counts for the daily KPI line: no tenant predicate by design. */
@Injectable()
export class TypeOrmBillingKpiRepository implements IBillingKpiRepository {
  constructor(
    @InjectRepository(ChargeEntity)
    private readonly repo: Repository<ChargeEntity>,
  ) {}

  async read(window: BillingKpiWindow): Promise<BillingKpiReading> {
    const manager = getActiveEntityManager() ?? this.repo.manager;
    const [row] = (await manager.query(READ_KPI_SQL, [window.since, window.staleBefore])) as [
      KpiRow,
    ];
    return {
      activeSubscriptions: Number(row.active_subscriptions),
      involuntarilySuspended: Number(row.involuntarily_suspended),
      webhookEvents: Number(row.webhook_events),
      webhookProcessingP95Ms: row.webhook_p95_ms === null ? null : Number(row.webhook_p95_ms),
      staleCreations: Number(row.stale_creations),
      staleProviderCancels: Number(row.stale_provider_cancels),
    };
  }
}
