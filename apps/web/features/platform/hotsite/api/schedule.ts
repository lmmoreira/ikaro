import type {
  AvailabilityResponse,
  AvailabilitySummaryResponse,
  ResourceSelectionItem,
} from '@ikaro/types';
import { bffClient } from '@/shared/lib/api/bff-client';

// One pick as the availability query names it: the requirement it fills, the chosen resource and
// the service the requirement belongs to (the grammar carries it, the backend ignores it).
export interface AvailabilitySelection {
  readonly serviceId: string;
  readonly requirementId: string;
  readonly resourceId: string;
}

// The pick the customer reschedule page replays from the booking: it names the requirement when
// the assignment has one (`requirementId` null for a booking that predates ids) and always carries
// the legacy type fields. Story 7 moves that page over and removes this shape.
type RescheduleAvailabilitySelection = ResourceSelectionItem & {
  readonly requirementId?: string | null;
};

export type AvailabilityPick = AvailabilitySelection | RescheduleAvailabilitySelection;

// The booking flow's pinned picks and chosen duration (M23-S29). Both are optional: absent, the
// request is byte-identical to the one the staff reschedule page sends.
export interface AvailabilityFlowParams {
  readonly resourceSelections?: readonly AvailabilityPick[];
  readonly durationMinutes?: number;
}

function isRequirementKeyed(pick: AvailabilityPick): pick is AvailabilitySelection {
  return typeof pick.requirementId === 'string';
}

// One comma-joined param, `<serviceId>:<requirementId>:<resourceId>` per pick — the same
// convention as `serviceIds` (docs/API_CONTRACTS.md § Schedule & Availability). The two grammars
// never mix in one list, so a list holding any pick without a requirement id (a reschedule of an
// old booking) is sent in the legacy four-part form until Story 7 removes it.
function encodeResourceSelections(selections: readonly AvailabilityPick[]): string {
  if (selections.every(isRequirementKeyed)) {
    return selections
      .map((pick) => `${pick.serviceId}:${pick.requirementId}:${pick.resourceId}`)
      .join(',');
  }
  return selections
    .map((pick) => {
      const legacy = pick as RescheduleAvailabilitySelection;
      return `${legacy.serviceId}:${legacy.legIndex ?? '-'}:${legacy.resourceType}:${legacy.resourceId}`;
    })
    .join(',');
}

function flowQuery(flow: AvailabilityFlowParams | undefined): Record<string, string> {
  return {
    ...(flow?.resourceSelections && flow.resourceSelections.length > 0
      ? { resourceSelections: encodeResourceSelections(flow.resourceSelections) }
      : {}),
    ...(flow?.durationMinutes === undefined
      ? {}
      : { durationMinutes: String(flow.durationMinutes) }),
  };
}

// bffClient's baseURL is a hardcoded '/v1' literal — a structural same-origin guarantee, immune
// to NEXT_PUBLIC_BFF_URL ever being misconfigured as an absolute host — matching this directory's
// services.ts sibling for the identical public-hotsite-read shape.
export async function fetchAvailabilitySummary(
  slug: string,
  from: string,
  to: string,
  serviceIds: readonly string[],
  flow?: AvailabilityFlowParams,
): Promise<AvailabilitySummaryResponse> {
  const params = new URLSearchParams({
    from,
    to,
    serviceIds: serviceIds.join(','),
    ...flowQuery(flow),
  });
  const res = await bffClient.get<AvailabilitySummaryResponse>(
    `/schedule/availability/summary?${params}`,
    { headers: { 'X-Tenant-Slug': slug } },
  );
  return res.data;
}

export async function fetchAvailability(
  slug: string,
  date: string,
  serviceIds: readonly string[],
  flow?: AvailabilityFlowParams,
): Promise<AvailabilityResponse> {
  const params = new URLSearchParams({
    date,
    serviceIds: serviceIds.join(','),
    ...flowQuery(flow),
  });
  const res = await bffClient.get<AvailabilityResponse>(`/schedule/availability?${params}`, {
    headers: { 'X-Tenant-Slug': slug },
  });
  return res.data;
}
