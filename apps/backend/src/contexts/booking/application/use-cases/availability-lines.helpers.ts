import {
  BookingInvalidMultipleVariableServicesError,
  BookingServiceResourceTypeUnavailableError,
} from '../../domain/errors/booking-domain.error';
import { Resource } from '../../domain/resource.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { Service } from '../../domain/service.aggregate';
import { IResourceRepository } from '../ports/resource-repository.port';
import { BookingQuoteService } from '../services/booking-quote.service';
import { isInResourcePool } from './resource-pool.helpers';
import { ResourceSelectionInput } from './resource-occupancy.types';
import {
  ExternalResourceSelection,
  LocatedRequirement,
  locateRequirements,
  resolveResourceSelections,
} from './resource-selection-resolution.helpers';

// One requested service as the availability read engine sees it: the quoted duration (equal to
// service.durationMinutes unless the service is CUSTOMER_SELECTED) and the customer's validated
// CUSTOMER_CHOICE picks, keyed by requirement id — the same key the booking write path groups
// selections by.
export interface AvailabilityLine {
  service: Service;
  durationMinutes: number;
  pins: Map<string, Resource[]>;
}

export interface AvailabilityLineOverrides {
  resourceSelections?: ExternalResourceSelection[];
  durationMinutes?: number;
}

export interface AvailabilityLineDeps {
  quoteService: BookingQuoteService;
  resourceRepo: IResourceRepository;
}

export function toPlainAvailabilityLines(services: Service[]): AvailabilityLine[] {
  return services.map((service) => ({
    service,
    durationMinutes: service.durationMinutes,
    pins: new Map(),
  }));
}

// Absent both overrides the result is today's exact plain lines (byte-identical availability).
// With either present, every duration/pick is validated against the same rules POST /bookings
// enforces, so an answer of "available" is one the booking itself would accept.
export async function buildAvailabilityLines(
  deps: AvailabilityLineDeps,
  tenantId: string,
  services: Service[],
  overrides: AvailabilityLineOverrides,
): Promise<AvailabilityLine[]> {
  const selections = overrides.resourceSelections ?? [];
  if (selections.length === 0 && overrides.durationMinutes === undefined) {
    return toPlainAvailabilityLines(services);
  }

  const durations = resolveDurations(deps.quoteService, services, overrides.durationMinutes);
  const pinsByServiceId = await resolvePins(deps.resourceRepo, tenantId, services, selections);
  return services.map((service) => ({
    service,
    // A legged service's length is fixed by its legs, and booking creation builds every leg window
    // from the leg durations alone — so the chosen duration is still validated above (as
    // POST /bookings does) but never changes a legged line's window.
    durationMinutes: service.legs
      ? service.durationMinutes
      : (durations.get(service.id) ?? service.durationMinutes),
    pins: pinsByServiceId.get(service.id) ?? new Map(),
  }));
}

function resolveDurations(
  quoteService: BookingQuoteService,
  services: Service[],
  durationMinutes: number | undefined,
): Map<string, number> {
  const variable = services.filter(
    (service) => service.bookingPolicy.durationPolicy === 'CUSTOMER_SELECTED',
  );
  if (durationMinutes !== undefined && variable.length > 1) {
    throw new BookingInvalidMultipleVariableServicesError();
  }
  return new Map(
    variable.map((service) => [
      service.id,
      quoteService.quote(service, durationMinutes).durationMinutes,
    ]),
  );
}

// A pick is only meaningful against a CUSTOMER_CHOICE requirement of a requested service — the
// read path is stricter than POST /bookings, which ignores an extraneous entry (its replay of
// existing assignments needs that), because here a silently-ignored pick would show the customer
// availability for a resource they never constrained.
function findPinnableRequirement(
  requirementsById: Map<string, LocatedRequirement>,
  selection: ResourceSelectionInput,
): ResourceRequirement {
  const located = requirementsById.get(selection.requirementId);
  if (located?.requirement.selectionMode !== 'CUSTOMER_CHOICE') {
    throw new BookingServiceResourceTypeUnavailableError(
      located?.requirement.type ?? 'resource',
      located?.requirement.label,
    );
  }
  return located.requirement;
}

function assertPinnableResource(
  resource: Resource | undefined,
  requirement: ResourceRequirement,
): Resource {
  if (
    !resource?.isActive ||
    resource.type !== requirement.type ||
    !isInResourcePool(requirement.resourcePoolIds, resource.id)
  ) {
    throw new BookingServiceResourceTypeUnavailableError(requirement.type, requirement.label);
  }
  return resource;
}

async function resolvePins(
  resourceRepo: IResourceRepository,
  tenantId: string,
  services: Service[],
  externalSelections: ExternalResourceSelection[],
): Promise<Map<string, Map<string, Resource[]>>> {
  const selections = resolveResourceSelections(externalSelections, services, {
    unmatchedLegacy: 'reject',
  });
  const requirementsById = new Map<string, LocatedRequirement>();
  const serviceIdByRequirementId = new Map<string, string>();
  for (const service of services) {
    for (const located of locateRequirements(service)) {
      requirementsById.set(located.requirement.id, located);
      serviceIdByRequirementId.set(located.requirement.id, service.id);
    }
  }
  // One concurrent round of lookups for every distinct picked resource; validation then runs
  // synchronously against the loaded rows.
  const resourceIds = [...new Set(selections.map((selection) => selection.resourceId))];
  const loaded = await Promise.all(resourceIds.map((id) => resourceRepo.findById(id, tenantId)));
  const resourceById = new Map(
    loaded.flatMap((resource) => (resource ? [[resource.id, resource] as const] : [])),
  );
  const pinsByServiceId = new Map<string, Map<string, Resource[]>>();

  for (const selection of selections) {
    const requirement = findPinnableRequirement(requirementsById, selection);
    const resource = assertPinnableResource(resourceById.get(selection.resourceId), requirement);

    const serviceId = serviceIdByRequirementId.get(selection.requirementId)!;
    const pins = pinsByServiceId.get(serviceId) ?? new Map<string, Resource[]>();
    const picked = pins.get(selection.requirementId) ?? [];
    if (!picked.some((existing) => existing.id === resource.id)) picked.push(resource);
    pins.set(selection.requirementId, picked);
    pinsByServiceId.set(serviceId, pins);
  }
  return pinsByServiceId;
}
