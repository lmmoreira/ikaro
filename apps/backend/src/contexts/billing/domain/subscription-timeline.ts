import { FEATURE_KEYS, type FeatureKey } from '@ikaro/validation';
import { SubscriptionInvariantError } from './errors/billing-domain.error';
import type { FeatureTier } from './feature-price.aggregate';
import type { SelectionEntry } from './plan-selection';
import { SubscriptionItem } from './subscription-item';

/** What a plan change did to the plan going forward, relative to what it was before the change. */
export interface SelectionDelta {
  readonly added: SelectionEntry[];
  readonly removed: SelectionEntry[];
}

export interface TimelineResult {
  readonly items: SubscriptionItem[];
  readonly changed: boolean;
}

/** The plan with no end date: what the subscription is heading for once every scheduled change has happened. */
export function openSelection(items: readonly SubscriptionItem[]): SelectionEntry[] {
  return items
    .filter((item) => item.endsAt === null)
    .map((item) => ({ featureKey: item.featureKey, tier: item.tier }));
}

/** The features and tiers whose rows are active at `instant`. */
export function selectionActiveAt(
  items: readonly SubscriptionItem[],
  instant: Date,
): SelectionEntry[] {
  return items
    .filter((item) => item.isActiveAt(instant))
    .map((item) => ({ featureKey: item.featureKey, tier: item.tier }));
}

/** Per entry: appears in `after` with a tier `before` does not have (added), or the reverse (removed). A tier change is both. */
export function diffSelections(
  before: readonly SelectionEntry[],
  after: readonly SelectionEntry[],
): SelectionDelta {
  const has = (list: readonly SelectionEntry[], entry: SelectionEntry): boolean =>
    list.some((e) => e.featureKey === entry.featureKey && e.tier === entry.tier);
  return {
    added: after.filter((entry) => !has(before, entry)),
    removed: before.filter((entry) => !has(after, entry)),
  };
}

/** The same features at the same tiers, in any order. */
export function sameSelection(a: readonly SelectionEntry[], b: readonly SelectionEntry[]): boolean {
  const delta = diffSelections(a, b);
  return delta.added.length === 0 && delta.removed.length === 0;
}

/** No two windows of one feature overlap (touching windows `[a,b) [b,c)` are fine); the database exclusion is the backstop. */
export function assertNoOverlap(items: readonly SubscriptionItem[]): void {
  items.forEach((item, index) => {
    if (items.slice(index + 1).some((other) => item.overlaps(other))) {
      throw new SubscriptionInvariantError(
        `Item windows of feature ${item.featureKey} must not overlap`,
      );
    }
  });
}

interface FeatureOutcome {
  /** Rows of the feature replaced by a changed copy (same id: the repository updates the window). */
  readonly replaced: SubscriptionItem[];
  /** Rows of the feature that no longer exist (the repository deletes them). */
  readonly dropped: SubscriptionItem[];
  readonly inserted: SubscriptionItem[];
}

const UNCHANGED: FeatureOutcome = { replaced: [], dropped: [], inserted: [] };

/**
 * One feature's rows after "from `from` on, the plan holds this feature at `tier` (or not at all)".
 * - The row that covers `from` stays when it already holds the tier (re-opened if it was set to end),
 *   otherwise it ends at `from`. Rows that ended before `from` are history and are never touched.
 * - Rows that start at or after `from` were scheduled by an earlier save: they are dropped, except a
 *   single open-ended row at `from` that already holds the tier, which stays (no churn).
 * - A tier no row covers at `from` gets a new open-ended row from `from`.
 */
function reshapeFeature(
  rows: readonly SubscriptionItem[],
  from: Date,
  tier: FeatureTier | undefined,
  actor: string,
  featureKey: FeatureKey,
): FeatureOutcome {
  const covering = rows.find(
    (row) =>
      row.startsAt.getTime() < from.getTime() &&
      (row.endsAt === null || row.endsAt.getTime() > from.getTime()),
  );
  const later = rows.filter((row) => row.startsAt.getTime() >= from.getTime());

  if (tier !== undefined && covering?.tier === tier) {
    return {
      replaced: covering.endsAt === null ? [] : [covering.reopened()],
      dropped: later,
      inserted: [],
    };
  }
  const replaced = covering === undefined ? [] : [covering.endedAt(from)];
  if (tier === undefined) return { replaced, dropped: later, inserted: [] };

  const [only] = later;
  const alreadyThere =
    later.length === 1 &&
    only.startsAt.getTime() === from.getTime() &&
    only.endsAt === null &&
    only.tier === tier;
  if (alreadyThere) return { replaced, dropped: [], inserted: [] };
  return {
    replaced,
    dropped: later,
    inserted: [
      SubscriptionItem.create({ featureKey, tier, startsAt: from, endsAt: null, createdBy: actor }),
    ],
  };
}

/**
 * The one rule behind every plan change (UC-136): after the call the plan from `from` on is exactly
 * `selection`, and nothing before `from` has moved. Pure and idempotent: applying the same selection
 * at the same instant again changes nothing (`changed: false`, the same rows). The item order is the
 * input's, with new rows appended, so a repository that diffs by id writes only what moved.
 */
export function applySelectionTimeline(
  items: readonly SubscriptionItem[],
  from: Date,
  selection: readonly SelectionEntry[],
  actor: string,
): TimelineResult {
  const wanted = new Map<FeatureKey, FeatureTier>(
    selection.map((entry) => [entry.featureKey, entry.tier]),
  );
  const replaced = new Map<string, SubscriptionItem>();
  const dropped = new Set<string>();
  const inserted: SubscriptionItem[] = [];
  for (const featureKey of FEATURE_KEYS) {
    const rows = items.filter((item) => item.featureKey === featureKey);
    const outcome =
      rows.length === 0 && !wanted.has(featureKey)
        ? UNCHANGED
        : reshapeFeature(rows, from, wanted.get(featureKey), actor, featureKey);
    outcome.replaced.forEach((row) => replaced.set(row.id, row));
    outcome.dropped.forEach((row) => dropped.add(row.id));
    inserted.push(...outcome.inserted);
  }
  const changed = replaced.size > 0 || dropped.size > 0 || inserted.length > 0;
  const kept = items
    .filter((item) => !dropped.has(item.id))
    .map((item) => replaced.get(item.id) ?? item);
  return { items: [...kept, ...inserted], changed };
}
