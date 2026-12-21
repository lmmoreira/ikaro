import { expect, type APIResponse, type Locator, type Page } from '@playwright/test';
import type {
  AvailabilityResponse,
  AvailabilitySummaryResponse,
  ResourceSelectionItem,
} from '@ikaro/types';
import { BFF_URL, WEB_INTERNAL_KEY } from '../auth/shared';
import { createService, makeUniqueServiceName, setResourceRequirements } from '../services';
import { createResource } from '../booking/resource-api';
import { uniqueTestEmail } from '../auth';
import { inviteStaff } from '../staff';
import { gotoBookingPage } from './goto';

export const TENANT_SLUG = 'lavacar-beloauto';
export const MANAGER_EMAIL = 'admin@lavacar.com.br';

export function serviceCard(page: Page, serviceId: string): Locator {
  return page.locator(`[data-testid="service-card"][data-service-id="${serviceId}"]`);
}

export const nextButton = (page: Page): Locator => page.getByTestId('step-next');

export async function openBooking(page: Page, slug = TENANT_SLUG): Promise<void> {
  await gotoBookingPage(page, `/${slug}/booking`);
  await expect(page.getByTestId('step-service-selection')).toBeVisible();
}

export async function selectService(page: Page, serviceId: string): Promise<void> {
  await serviceCard(page, serviceId).getByRole('checkbox').check();
}

export function stepIndicator(page: Page, step: number, total: number): Locator {
  return page.getByText(`Passo ${step} de ${total}`, { exact: true });
}

const MAX_DAYS_TRIED = 14;
const MAX_MONTHS_TRIED = 3;
const SLOTS_LOAD_TIMEOUT_MS = 5_000;

type DayPicker = 'day-option' | 'calendar-day';

// Tries the enabled days of the picker as it is now; returns the first one that lists a slot.
async function openFirstDayWithSlotsInView(
  page: Page,
  dayTestId: DayPicker,
): Promise<{ readonly date: string | null; readonly firstDate: string; readonly tried: number }> {
  const days = page.locator(`[data-testid="${dayTestId}"]:not([disabled])`);
  await expect(days.first()).toBeVisible();
  const firstDate = (await days.first().getAttribute('data-date')) ?? '';
  const tried = Math.min(await days.count(), MAX_DAYS_TRIED);
  for (let index = 0; index < tried; index += 1) {
    const day = days.nth(index);
    const date = (await day.getAttribute('data-date')) ?? '';
    await day.click();
    const hasSlot = await page
      .getByTestId('time-slot')
      .first()
      .waitFor({ state: 'visible', timeout: SLOTS_LOAD_TIMEOUT_MS })
      .then(
        () => true,
        () => false,
      );
    if (hasSlot) return { date, firstDate, tried };
  }
  return { date: null, firstDate, tried };
}

// Opens the first enabled day that lists at least one slot and returns it (YYYY-MM-DD). The first
// enabled day is not enough: the tenant's today stays enabled after the business hours have passed,
// with every slot already behind it, and the booking page hides those.
//
// The month grid (`calendar-day`) shows one month at a time, so on the last evening of a month the
// only enabled day is today and none of its slots is left: the helper then moves to the next month
// instead of failing on a calendar date (the carousel spans the month boundary by itself).
export async function openFirstDayWithSlots(
  page: Page,
  dayTestId: DayPicker = 'day-option',
): Promise<string> {
  const months = dayTestId === 'calendar-day' ? MAX_MONTHS_TRIED : 1;
  let tried = 0;
  for (let month = 0; month < months; month += 1) {
    const view = await openFirstDayWithSlotsInView(page, dayTestId);
    if (view.date !== null) return view.date;
    tried += view.tried;
    if (month < months - 1) {
      await page.getByTestId('calendar-next-month').click();
      const viewedMonth = view.firstDate.slice(0, 7);
      await expect(
        page.locator(`[data-testid="${dayTestId}"]:not([disabled])`).first(),
      ).toHaveAttribute('data-date', new RegExp(`^(?!${viewedMonth})`));
    }
  }
  throw new Error(`none of the ${tried} enabled days tried lists a bookable slot`);
}

// Picks the first bookable day then its first slot; returns the day (YYYY-MM-DD).
export async function pickFirstSlot(page: Page): Promise<string> {
  const date = await openFirstDayWithSlots(page);
  await page.getByTestId('time-slot').first().click();
  return date;
}

export async function fillGuestContact(page: Page): Promise<void> {
  await page.getByTestId('input-name').fill('E2E Teste');
  await page.getByTestId('input-email').fill('e2e@teste.com.br');
  await page.getByTestId('input-phone').fill('31999999999');
}

export async function confirmBooking(page: Page): Promise<void> {
  await page.getByTestId('step-confirm').click();
}

// A STAFF resource wraps a real staff member (refId); rooms and equipment stand alone.
export async function seedResource(
  page: Page,
  type: 'STAFF' | 'ROOM' | 'EQUIPMENT',
  name = makeUniqueServiceName(`e2e-${type.toLowerCase()}`),
): Promise<{ readonly id: string; readonly name: string }> {
  if (type !== 'STAFF') {
    const resource = await createResource(page, { type, name });
    return { id: resource.id, name };
  }
  const staff = await inviteStaff(page, {
    email: uniqueTestEmail('e2e-pick'),
    firstName: 'Pick',
    lastName: name,
    role: 'STAFF',
  });
  const resource = await createResource(page, { type, name, refId: staff.staffId });
  return { id: resource.id, name };
}

export interface SeededChoiceService {
  readonly serviceId: string;
  readonly name: string;
  readonly resourceIds: readonly string[];
}

// A fixed-duration service whose single STAFF requirement is CUSTOMER_CHOICE, restricted to
// freshly created resources so other tests' resources never leak into the picker.
export async function seedChoiceService(
  page: Page,
  staffCount = 2,
  type: 'STAFF' | 'ROOM' | 'EQUIPMENT' = 'STAFF',
): Promise<SeededChoiceService> {
  const resources = [];
  for (let i = 0; i < staffCount; i += 1) {
    resources.push(await seedResource(page, type));
  }
  const service = await createService(page, {
    name: makeUniqueServiceName('e2e-escolha'),
    description: 'Serviço de teste M23-S11a',
    priceAmount: 150,
    durationMinutes: 60,
    loyaltyPointsValue: 10,
    requiresPickupAddress: false,
    isActive: true,
  });
  await setResourceRequirements(page, service.serviceId, [
    {
      type,
      selectionMode: 'CUSTOMER_CHOICE',
      resourcePoolIds: resources.map((resource) => resource.id),
      requiredQuantity: 1,
    },
  ]);
  return {
    serviceId: service.serviceId,
    name: service.name,
    resourceIds: resources.map((resource) => resource.id),
  };
}

// A pick as the availability query names it: the requirement it fills (TD72). A spec that still
// pins a pick by service, leg and type sends the legacy form until Story 7 removes it; the two
// forms never mix in one list.
export interface RequirementAvailabilityPick {
  readonly serviceId: string;
  readonly requirementId: string;
  readonly resourceId: string;
}

type AvailabilityPick = ResourceSelectionItem | RequirementAvailabilityPick;

const isRequirementPick = (pick: AvailabilityPick): pick is RequirementAvailabilityPick =>
  'requirementId' in pick && typeof pick.requirementId === 'string';

function encodeSelections(picks: readonly AvailabilityPick[]): string {
  const selections = picks
    .map((pick) =>
      isRequirementPick(pick)
        ? `${pick.serviceId}:${pick.requirementId}:${pick.resourceId}`
        : `${pick.serviceId}:${pick.legIndex ?? '-'}:${pick.resourceType}:${pick.resourceId}`,
    )
    .join(',');
  return selections ? `&resourceSelections=${encodeURIComponent(selections)}` : '';
}

async function readAvailability<T>(res: APIResponse, action: string): Promise<T> {
  if (!res.ok()) throw new Error(`${action} failed: ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
}

const startsAfterNow = (slot: { readonly startsAt: string }): boolean =>
  Date.parse(slot.startsAt) > Date.now();

export interface FoundSlot {
  readonly date: string;
  readonly startsAt: string;
}

// Booking a slot also blocks the ones its duration and the service buffer overlap, and the specs
// then expect other slots to remain for the same resource. A day with only the end of its hours
// left cannot show that, so it is skipped for the next one.
const MIN_SLOTS_LEFT_ON_DAY = 8;

// The first bookable slot in the next two weeks, on a day with enough of it left, for a service
// with the given picks pinned, read straight from the public availability API (the same one the
// booking form calls). The API lists a day's slots untrimmed, including hours already behind the
// clock; booking one of those is rejected, so only slots that start after now count.
export async function findFirstSlot(
  page: Page,
  serviceId: string,
  picks: readonly AvailabilityPick[] = [],
): Promise<FoundSlot> {
  const headers = { 'X-Tenant-Slug': TENANT_SLUG, 'X-Web-Internal-Key': WEB_INTERNAL_KEY! };
  const extra = encodeSelections(picks);
  const from = new Date();
  const to = new Date(from.getTime() + 13 * 24 * 60 * 60 * 1000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const summaryRes = await page.request.get(
    `${BFF_URL}/schedule/availability/summary?from=${iso(from)}&to=${iso(to)}&serviceIds=${serviceId}${extra}`,
    { headers },
  );
  const days = await readAvailability<AvailabilitySummaryResponse>(
    summaryRes,
    'availability summary',
  );
  let roomiest: (FoundSlot & { readonly slotsLeft: number }) | null = null;
  for (const day of days.filter((d) => d.available)) {
    const res = await page.request.get(
      `${BFF_URL}/schedule/availability?date=${day.date}&serviceIds=${serviceId}${extra}`,
      { headers },
    );
    const body = await readAvailability<AvailabilityResponse>(res, 'availability');
    const upcoming = body.slots.filter(startsAfterNow);
    const [slot] = upcoming;
    if (!slot) continue;
    if (upcoming.length >= MIN_SLOTS_LEFT_ON_DAY) {
      return { date: day.date, startsAt: slot.startsAt };
    }
    // A long service (a multi-leg journey) never lists that many: settle for the roomiest day.
    if (!roomiest || upcoming.length > roomiest.slotsLeft) {
      roomiest = { date: day.date, startsAt: slot.startsAt, slotsLeft: upcoming.length };
    }
  }
  if (roomiest) return { date: roomiest.date, startsAt: roomiest.startsAt };
  throw new Error(`no available slot found for service ${serviceId}`);
}

// The slots the booking page offers on a day: the availability API lists today's hours that are
// already behind the clock too, and the page hides them.
export async function slotsOnDate(
  page: Page,
  serviceId: string,
  date: string,
  picks: readonly AvailabilityPick[] = [],
): Promise<AvailabilityResponse['slots']> {
  const extra = encodeSelections(picks);
  const res = await page.request.get(
    `${BFF_URL}/schedule/availability?date=${date}&serviceIds=${serviceId}${extra}`,
    { headers: { 'X-Tenant-Slug': TENANT_SLUG, 'X-Web-Internal-Key': WEB_INTERNAL_KEY! } },
  );
  return (await readAvailability<AvailabilityResponse>(res, 'availability')).slots.filter(
    startsAfterNow,
  );
}

// The slot the booking page selects when it takes the first slot of `date`: the same day, read
// from the availability API the page calls, with the slots already behind the clock dropped as the
// page does. A spec that books "the guest's slot" from outside the page must use this, not
// findFirstSlot(): that one skips a day with too little of it left, so late in the tenant's day it
// names tomorrow while the page still offers today.
export async function firstSlotOnDate(
  page: Page,
  serviceId: string,
  date: string,
  picks: readonly AvailabilityPick[] = [],
): Promise<FoundSlot> {
  const [slot] = await slotsOnDate(page, serviceId, date, picks);
  if (!slot) throw new Error(`no upcoming slot on ${date} for service ${serviceId}`);
  return { date, startsAt: slot.startsAt };
}

// Books a slot directly as a guest through the BFF (test setup for conflicts); returns the status.
export async function bookAsGuest(
  page: Page,
  body: {
    readonly serviceIds: readonly string[];
    readonly scheduledAt: string;
    readonly resourceSelections?: readonly ResourceSelectionItem[];
  },
): Promise<number> {
  const res = await page.request.post(`${BFF_URL}/bookings`, {
    headers: { 'X-Tenant-Slug': TENANT_SLUG, 'X-Web-Internal-Key': WEB_INTERNAL_KEY! },
    data: {
      contactName: 'E2E Conflito',
      contactEmail: `conflito-${Date.now()}@e2e.example.com`,
      contactPhone: '+5531999999999',
      ...body,
    },
  });
  return res.status();
}
