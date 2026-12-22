import { expect, type Locator, type Page } from '@playwright/test';
import type {
  RecurringBookingScheduleListItem,
  RequirementResourceSelectionItem,
} from '@ikaro/types';
import { TENANT_SLUG } from './booking-form';
import { setBookingPolicy, setResourceRequirements } from './services';
import { seedResource } from './booking-form/flow';
import {
  seedBundle,
  seedFixedService,
  type SeededBundle,
  type SeededService,
} from './booking-form/seeds';

const WEB_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const TENANT_TIMEZONE = 'America/Sao_Paulo';

// "YYYY-MM-DD" for `daysAhead` days from now on the TENANT's calendar (docs/ENGINEERING_RULES_TESTING.md
// § An E2E test that computes "today") — the runner's own clock and zone diverge from it for hours daily.
export function tenantDate(daysAhead: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TENANT_TIMEZONE }).format(
    new Date(Date.now() + daysAhead * 86_400_000),
  );
}

// A recurring term holds the tenant's single LOCATION on every day it covers (a weekday schedule
// holds it all week), and the one-off booking fixtures of the other specs book that same location
// within the next weeks. Terms start 14 weeks out instead, a multiple of seven so a weekday stays
// the weekday the spec names, where no one-off fixture goes: a schedule then cannot take a slot
// another spec is about to book, nor find every start time already taken.
export const TERM_SHIFT_DAYS = 98;

/** `tenantDate` for a recurring term: `daysAhead` counted from the start of the shifted window. */
export function termDate(daysAhead: number): string {
  return tenantDate(daysAhead + TERM_SHIFT_DAYS);
}

/** Where `createRecurringScheduleViaApi` starts a term that names no start of its own. */
export const DEFAULT_TERM_STARTS_IN = 5 + TERM_SHIFT_DAYS;

// M23-S12 — a fixed-duration service that accepts recurring schedules, seeded by a signed-in
// manager `page`. Recurrence needs a service without legs and with every requirement of quantity 1
// (a bundle qualifies, see `seedRecurringBundle`), and the policy flag is off by default. The service gets its own room in a fungible pool, which matches the
// RESOLVE_PER_OCCURRENCE policy the schedules are created with and keeps one test's occurrences
// from ever taking another test's slot.
export interface SeededRecurringService extends SeededService {
  /** The service's own room: a resource-scoped closure on it affects this service alone. */
  readonly roomId: string;
}

export async function seedRecurrenceEligibleService(
  page: Page,
  options: { readonly approvalMode?: 'AUTO_CONFIRM' | 'MANUAL_APPROVAL' } = {},
): Promise<SeededRecurringService> {
  const room = await seedResource(page, 'ROOM');
  const service = await seedFixedService(page, 'e2e-recorrencia');
  await setResourceRequirements(page, service.serviceId, [
    { type: 'ROOM', selectionMode: 'AUTO_FUNGIBLE_POOL', resourcePoolIds: [room.id] },
  ]);
  // AUTO_CONFIRM by default: an unset approval mode counts as manual, which would leave every
  // schedule PENDING_APPROVAL with no bookings to list.
  await setBookingPolicy(page, service.serviceId, {
    recurrenceEligible: true,
    defaultApprovalMode: options.approvalMode ?? 'AUTO_CONFIRM',
  });
  return { ...service, roomId: room.id };
}

// TD49-S03 — a recurrence-enabled service of the DEFAULT shape, booked against the tenant's single
// LOCATION: either with no resource requirement at all (what every new service has), or with the
// unrestricted LOCATION row the M22 backfill stored on older services (mode NONE).
export type DefaultServiceShape = 'NO_REQUIREMENT' | 'STORED_LOCATION';

export async function seedDefaultShapeRecurringService(
  page: Page,
  shape: DefaultServiceShape,
): Promise<SeededService> {
  const service = await seedFixedService(page, 'e2e-recorrencia-padrao');
  if (shape === 'STORED_LOCATION') {
    await setResourceRequirements(page, service.serviceId, [
      { type: 'LOCATION', selectionMode: 'NONE' },
    ]);
  }
  await setBookingPolicy(page, service.serviceId, {
    recurrenceEligible: true,
    defaultApprovalMode: 'AUTO_CONFIRM',
  });
  return service;
}

// A recurrence-enabled service that needs a staff member AND a room, both resolved by the system
// (AUTO_ANY): a bundle with nothing for the customer to pick (TD49 Story 2, state D of prototype 13h).
export async function seedBundleServiceWithRecurrenceOn(page: Page): Promise<SeededService> {
  const room = await seedResource(page, 'ROOM');
  const staff = await seedResource(page, 'STAFF');
  const service = await seedFixedService(page, 'e2e-recorrencia-pacote');
  await setResourceRequirements(page, service.serviceId, [
    { type: 'ROOM', selectionMode: 'AUTO_ANY', resourcePoolIds: [room.id] },
    { type: 'STAFF', selectionMode: 'AUTO_ANY', resourcePoolIds: [staff.id] },
  ]);
  await setBookingPolicy(page, service.serviceId, {
    recurrenceEligible: true,
    defaultApprovalMode: 'AUTO_CONFIRM',
  });
  return service;
}

// TD49 Story 2 — a recurrence-enabled bundle: a customer-chosen staff member (two to choose from)
// plus an automatic room of its own. Two staff members let a test hold the room with one of them
// and ask for the other, so a conflict can come from the room alone.
export type SeededRecurringBundle = SeededBundle;

export async function seedRecurringBundle(
  page: Page,
  options: { readonly approvalMode?: 'AUTO_CONFIRM' | 'MANUAL_APPROVAL' } = {},
): Promise<SeededRecurringBundle> {
  const bundle = await seedBundle(page, 'e2e-recorrencia-pacote');
  await setBookingPolicy(page, bundle.service.serviceId, {
    recurrenceEligible: true,
    defaultApprovalMode: options.approvalMode ?? 'AUTO_CONFIRM',
  });
  return bundle;
}

/** Turns recurrence on for a service the shared seeds created with it off. */
export async function enableRecurrence(page: Page, serviceId: string): Promise<void> {
  await setBookingPolicy(page, serviceId, {
    recurrenceEligible: true,
    defaultApprovalMode: 'AUTO_CONFIRM',
  });
}

/** Approves a pending schedule as the signed-in manager (what the staff queue will do). */
export async function approveScheduleViaApi(page: Page, scheduleId: string): Promise<void> {
  const res = await page.request.post(
    `${WEB_URL}/v1/recurring-booking-schedules/${scheduleId}/approve`,
  );
  expect(res.ok(), `approve schedule ${scheduleId}: ${res.status()}`).toBe(true);
}

/** Ends a schedule as the signed-in customer, releasing the location the test held. */
export async function endScheduleViaApi(page: Page, scheduleId: string): Promise<void> {
  const res = await page.request.post(
    `${WEB_URL}/v1/recurring-booking-schedules/${scheduleId}/end`,
  );
  expect(res.ok(), `end schedule ${scheduleId}: ${res.status()}`).toBe(true);
}

// Start times tried in turn: tests share the tenant's default staff pool, so a slot another worker's
// schedule already holds answers 409 and the next one is tried; hours the tenant is closed answer
// 409 too. Half-hour steps across a working day.
const CANDIDATE_START_TIMES: readonly string[] = Array.from({ length: 20 }, (_, i) => {
  const minutes = 8 * 60 + i * 30;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
});

export interface CreatedSchedule {
  readonly id: string;
  readonly status: string;
  /** The start time the backend accepted. */
  readonly startTime: string;
}

export interface ScheduleTerm {
  /** Days from today (tenant calendar) to the first day of the term. */
  readonly startsInDays?: number;
  readonly termDays?: number;
  /** Start times to try, in order; defaults to a working day in half-hour steps. */
  readonly startTimes?: readonly string[];
  /** The picks of a service with customer-chosen requirements (TD49 Story 2). */
  readonly resourceSelections?: readonly RequirementResourceSelectionItem[];
}

// A weekday schedule over a four-week term (about 20 occurrences — four pages of five), created
// straight through the API as the signed-in customer `page`. Returns once a start time is accepted.
export async function createRecurringScheduleViaApi(
  page: Page,
  serviceId: string,
  term: ScheduleTerm = {},
): Promise<CreatedSchedule> {
  const {
    startsInDays = DEFAULT_TERM_STARTS_IN,
    termDays = 27,
    startTimes = CANDIDATE_START_TIMES,
    resourceSelections,
  } = term;
  const failures: string[] = [];
  for (const startTime of startTimes) {
    const res = await page.request.post(`${WEB_URL}/v1/recurring-booking-schedules`, {
      data: {
        serviceId,
        recurrence: {
          frequency: 'WEEKLY',
          daysOfWeek: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
          startTime,
          durationMinutes: 30,
        },
        ...(resourceSelections === undefined ? {} : { resourceSelections }),
        startsOn: tenantDate(startsInDays),
        endsOn: tenantDate(startsInDays + termDays),
      },
    });
    if (res.status() === 201) {
      return { ...((await res.json()) as Omit<CreatedSchedule, 'startTime'>), startTime };
    }
    failures.push(`${startTime}: ${res.status()} ${await res.text()}`);
    if (res.status() !== 409) break;
  }
  throw new Error(`could not create a recurring schedule — ${failures.join(', ')}`);
}

// ── M23-S17: driving the customer's "new recurring reservation" form ──────────────────────────

export const NEW_SCHEDULE_PATH = `/${TENANT_SLUG}/my-account/recurring-schedules/new`;

const WEEKDAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
export type FormWeekday = (typeof WEEKDAY_NAMES)[number];

/** The weekday of a tenant-calendar day ("YYYY-MM-DD" has the same weekday in every timezone). */
export function weekdayOf(isoDate: string): FormWeekday {
  return WEEKDAY_NAMES[new Date(`${isoDate}T00:00:00Z`).getUTCDay()]!;
}

export interface FormPattern {
  readonly service: SeededService;
  readonly weekdays: readonly FormWeekday[];
  /** "HH:mm", 24h, picked with the shared TimePicker. */
  readonly startTime: string;
  readonly startsOn: string;
  readonly endsOn: string;
  /** The resources to pick, by id, in the groups of a service with customer-chosen requirements. */
  readonly picks?: readonly string[];
}

// The action pane is rendered twice (after the content on mobile, beside it on desktop); the
// specs run at desktop width, so the desktop copy is the one a person can click.
export function desktopPane(page: Page): Locator {
  return page.getByTestId('action-pane-desktop');
}

// The shared Calendar popover (shadcn, react-day-picker) is already open: walk to the day's month
// with its "next month" button, found by its accessible name because the shared primitive carries
// no test id (that one belongs to the public booking calendar), then click the day cell by its
// data-day. Without the walk a day outside the month the popover opens on is never reached, which
// only shows when "today + N days" crosses a month boundary. The name is matched in both shipped
// languages: today the label stays in English even on the pt-BR tenant (the primitive hands
// DayPicker a date-fns locale, which carries no labels), and this keeps the helper working if the
// library's own localized labels are ever wired in.
const NEXT_MONTH_BUTTON = /^(Go to the Next Month|Ir para o próximo mês)$/;

export async function pickCalendarDay(page: Page, isoDate: string): Promise<void> {
  const cell = page.locator(`[data-day="${isoDate}"] button`);
  for (let step = 0; step < 6 && !(await cell.isVisible()); step += 1) {
    await page.getByRole('button', { name: NEXT_MONTH_BUTTON }).click();
  }
  await cell.click();
}

// A day is picked from the shadcn Calendar popover: open the field, then pick the day.
async function pickFormDay(page: Page, fieldTestId: string, isoDate: string): Promise<void> {
  await page.getByTestId(fieldTestId).click();
  await pickCalendarDay(page, isoDate);
}

async function chooseTimePart(page: Page, testId: string, value: string): Promise<void> {
  await page.getByTestId(testId).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

/** Picks the service in the form's select, which loads that service's resource groups. */
export async function chooseRecurringService(page: Page, serviceName: string): Promise<void> {
  await page.getByTestId('new-schedule-service').click();
  await page.getByRole('option', { name: new RegExp(`^${serviceName}`) }).click();
}

/**
 * The pick group of the requirement at `choiceIndex` (customer-chosen requirements in the service's
 * order). Several groups of one type tell apart by this index, never by the resource type.
 */
export function resourceGroup(page: Page, choiceIndex: number): Locator {
  return page.locator(`[data-testid="new-schedule-resource"][data-index="${choiceIndex}"]`);
}

/** The group of the requirement at `choiceIndex` is titled `title` (the radio group's name). */
export async function expectGroupTitle(
  page: Page,
  choiceIndex: number,
  title: string,
): Promise<void> {
  await expect(resourceGroup(page, choiceIndex).getByRole('radiogroup')).toHaveAttribute(
    'aria-label',
    title,
  );
}

/** The resource checked in the group of the requirement at `choiceIndex`. */
export async function expectGroupChecked(
  page: Page,
  choiceIndex: number,
  resourceId: string,
): Promise<void> {
  await expect(
    resourceGroup(page, choiceIndex).locator(
      '[data-testid="new-schedule-resource-option"][aria-checked="true"]',
    ),
  ).toHaveAttribute('data-value', resourceId);
}

/** One group has no resource to offer and says so, while another still offers its picks. */
export async function expectOnlyGroupEmpty(
  page: Page,
  emptyIndex: number,
  usableIndex: number,
): Promise<void> {
  await expect(
    resourceGroup(page, emptyIndex).getByTestId('new-schedule-resource-empty'),
  ).toBeVisible();
  await expect(
    resourceGroup(page, usableIndex).getByTestId('new-schedule-resource-empty'),
  ).toHaveCount(0);
  await expect(resourceGroup(page, usableIndex).getByRole('radio').first()).toBeVisible();
}

/** Types the pattern into the form, leaving it on step 1 (the review is one click further). */
export async function fillRecurringForm(page: Page, pattern: FormPattern): Promise<void> {
  await chooseRecurringService(page, pattern.service.name);

  // Clear the weekdays left from a previous attempt, then press the wanted ones.
  for (const pill of await page.getByTestId('new-schedule-weekday').all()) {
    const value = await pill.getAttribute('data-value');
    const pressed = (await pill.getAttribute('aria-pressed')) === 'true';
    const wanted = pattern.weekdays.includes(value as FormWeekday);
    if (pressed !== wanted) await pill.click();
  }

  const [hour, minute] = pattern.startTime.split(':') as [string, string];
  await chooseTimePart(page, 'new-schedule-time-hour', hour);
  await chooseTimePart(page, 'new-schedule-time-minute', minute);

  for (const resourceId of pattern.picks ?? []) {
    await page
      .locator(`[data-testid="new-schedule-resource-option"][data-value="${resourceId}"]`)
      .click();
  }

  await pickFormDay(page, 'new-schedule-starts-on', pattern.startsOn);
  await pickFormDay(page, 'new-schedule-ends-on', pattern.endsOn);
}

/** Review, then confirm: leaves the page on whichever outcome the backend answered. */
export async function submitRecurringForm(page: Page): Promise<void> {
  await desktopPane(page).getByTestId('new-schedule-review').click();
  await desktopPane(page).getByTestId('new-schedule-confirm').click();
}

// Half-hour-aligned hours tried in turn, like the API helper: the tenant's working hours and the
// slots other workers' schedules already hold answer 409, and the conflict screen offers the way
// back with the pattern kept.
const FORM_START_TIMES: readonly string[] = ['11:00', '14:00', '09:00', '16:00', '10:00', '15:00'];

/**
 * Creates a schedule through the form, trying start times until the backend accepts one. Returns
 * the pattern that was accepted; leaves the page on the created or the pending state.
 */
export async function createThroughForm(
  page: Page,
  pattern: Omit<FormPattern, 'startTime'>,
  accepted: 'new-schedule-created' | 'recurring-schedule-pending',
): Promise<FormPattern> {
  const failures: string[] = [];
  for (const startTime of FORM_START_TIMES) {
    const attempt = { ...pattern, startTime };
    await fillRecurringForm(page, attempt);
    await submitRecurringForm(page);
    const outcome = page.getByTestId(accepted).or(page.getByTestId('new-schedule-conflict'));
    await expect(outcome).toBeVisible();
    if (await page.getByTestId(accepted).isVisible()) return attempt;
    failures.push(startTime);
    await desktopPane(page).getByTestId('new-schedule-change-pattern').click();
  }
  throw new Error(`no start time was accepted: ${failures.join(', ')}`);
}

/**
 * One schedule as the signed-in customer reads it. Unlike the list, the detail carries the stored
 * `resourceAssignments` (the list never hydrates them), which is where a renewal reads its picks.
 */
export async function readMySchedule(
  page: Page,
  scheduleId: string,
): Promise<RecurringBookingScheduleListItem> {
  const res = await page.request.get(`${WEB_URL}/v1/recurring-booking-schedules/${scheduleId}`);
  expect(res.ok(), `read schedule ${scheduleId}: ${res.status()}`).toBe(true);
  return (await res.json()) as RecurringBookingScheduleListItem;
}

export async function listMySchedules(page: Page): Promise<RecurringBookingScheduleListItem[]> {
  const res = await page.request.get(`${WEB_URL}/v1/recurring-booking-schedules?limit=100`);
  expect(res.ok(), `list schedules: ${res.status()}`).toBe(true);
  return ((await res.json()) as { items: RecurringBookingScheduleListItem[] }).items;
}
