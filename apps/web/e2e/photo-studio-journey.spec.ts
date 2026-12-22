import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { loginAsStaff } from './helpers/auth';
import { approveBookingAsStaff, bookAsNewCustomer, deactivateResource } from './helpers/booking';
import {
  bodySelections,
  confirmBooking,
  fillGuestContact,
  slotsOnDate,
  MANAGER_EMAIL,
  nextButton,
  openBooking,
  pickFirstSlot,
  seedResource,
  selectService,
  stepIndicator,
  TENANT_SLUG,
  type SeededResource,
} from './helpers/booking-form';
import { newLoggedInCustomerPage } from './helpers/availability-alert';
import { markScheduleEnded } from './helpers/db/e2e-db';
import {
  approveScheduleViaApi,
  chooseRecurringService,
  desktopPane,
  endScheduleViaApi,
  fillRecurringForm,
  listMySchedules,
  NEW_SCHEDULE_PATH,
  readMySchedule,
  resourceGroup,
  tenantDate,
  termDate,
  type FormPattern,
} from './helpers/recurring-schedule';
import {
  chooseCustomerForRecurrence,
  createStaffThroughForm,
  endAllSchedules,
  outcome,
  startRecurrenceFromMenu,
} from './helpers/recurring-staff-create';
import {
  createPendingRequest,
  decide,
  openRequestFromAgenda,
  endApprovedSchedule,
} from './helpers/recurring-approval';
import {
  createService,
  deactivateService,
  makeUniqueServiceName,
  readSavedRequirements,
  requirementIdOf,
  setBookingPolicy,
} from './helpers/services';

// TD72-S07 — one service that needs two pieces of the same resource type (a lighting kit and a
// camera, both EQUIPMENT), end to end in the browser. The manager configures the two requirements
// through the Serviços form (no API seed); then a customer and a guest book with a pick for each,
// the details, the customer's reschedule, a recurring request and a bulk "Reatribuir" all name the
// two requirements by their labels. TD72-S08 adds the same-type flows of the recurring form (a
// customer's request, its renewal, a staff member's recurrence) and the empty-pool state.

const KIT_LABEL = 'Kit de iluminação';
const CAMERA_LABEL = 'Câmera do estúdio';
const KIT_ROW = `Equipamento · ${KIT_LABEL}`;
const CAMERA_ROW = `Equipamento · ${CAMERA_LABEL}`;

interface Studio {
  readonly serviceId: string;
  readonly serviceName: string;
  readonly kits: readonly [SeededResource, SeededResource];
  readonly cameras: readonly [SeededResource, SeededResource];
  readonly kitRequirementId: string;
  readonly cameraRequirementId: string;
}

// The manager adds the two EQUIPMENT rows in the Recursos tab of a brand-new service, each with its
// own label and its own pool of two pieces of equipment, and saves (the Story 5 form).
async function configureThroughForm(
  page: Page,
  serviceId: string,
  kits: readonly SeededResource[],
  cameras: readonly SeededResource[],
): Promise<void> {
  await page.goto(`/dashboard/services/${serviceId}/edit`);
  await page.getByRole('tab', { name: 'Recursos' }).click();
  await page
    .locator(
      '[data-testid="resource-type-checkbox"][data-scope="flat"][data-resource-type="EQUIPMENT"]',
    )
    .click();
  await page.getByTestId('requirement-add').click();
  const blocks = page.getByTestId('requirement-block');
  await expect(blocks).toHaveCount(2);

  const labels = page.getByTestId('requirement-label');
  await labels.nth(0).fill(KIT_LABEL);
  await labels.nth(1).fill(CAMERA_LABEL);
  for (const [index, pool] of [kits, cameras].entries()) {
    // The customer chooses each piece of equipment.
    await blocks.nth(index).getByTestId('resource-selection-mode-customer-choice').check();
    for (const resource of pool) {
      await blocks.nth(index).getByTestId('resource-type-add-eligible').selectOption(resource.id);
    }
  }
  const save = page.getByTestId('service-desktop-tab-action');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByTestId('form-feedback')).toBeVisible();
}

async function seedStudio(page: Page): Promise<Studio> {
  const kits = [
    await seedResource(page, 'EQUIPMENT'),
    await seedResource(page, 'EQUIPMENT'),
  ] as const;
  const cameras = [
    await seedResource(page, 'EQUIPMENT'),
    await seedResource(page, 'EQUIPMENT'),
  ] as const;
  const service = await createService(page, {
    name: makeUniqueServiceName('e2e-estudio'),
    description: 'Serviço de teste TD72-S07',
    priceAmount: 200,
    durationMinutes: 60,
    loyaltyPointsValue: 10,
    requiresPickupAddress: false,
    isActive: true,
  });
  await configureThroughForm(page, service.serviceId, kits, cameras);
  const saved = await readSavedRequirements(page, service.serviceId);
  expect(saved.map((requirement) => requirement.label)).toEqual([KIT_LABEL, CAMERA_LABEL]);
  // A recurring request waits for a manager's decision; the policy is set through the API since
  // the Políticas tab is another spec's subject.
  await setBookingPolicy(page, service.serviceId, {
    recurrenceEligible: true,
    defaultApprovalMode: 'MANUAL_APPROVAL',
  });
  return {
    serviceId: service.serviceId,
    serviceName: service.name,
    kits,
    cameras,
    kitRequirementId: requirementIdOf(saved, 'EQUIPMENT', KIT_LABEL),
    cameraRequirementId: requirementIdOf(saved, 'EQUIPMENT', CAMERA_LABEL),
  };
}

// An approved booking can only be rescheduled well ahead of time (48 hours), so the customer's
// booking is made about a week out, on the first day from then that still has a slot.
async function firstSlotFromDay(
  page: Page,
  serviceId: string,
  picks: Parameters<typeof slotsOnDate>[3],
  fromDay: number,
): Promise<{ readonly startsAt: string }> {
  for (let offset = fromDay; offset < fromDay + 10; offset += 1) {
    const [slot] = await slotsOnDate(page, serviceId, tenantDate(offset), picks);
    if (slot) return { startsAt: slot.startsAt };
  }
  throw new Error(`no slot found for service ${serviceId} from day +${fromDay}`);
}

// The term of the schedules the steps below create: Tuesdays over three weeks (the tenant is
// closed on Sundays), far enough out to clear the booking window. The kit and the camera picked are the SECOND of each pool, so a form
// that fell back to the first option of a group (what a lost requirement id would do) fails.
const TERM_START = termDate(5);
const TERM_END = termDate(19);

function formPattern(studio: Studio, picks: readonly string[]): Omit<FormPattern, 'startTime'> {
  return {
    service: { serviceId: studio.serviceId, name: studio.serviceName },
    weekdays: ['tuesday'],
    startsOn: TERM_START,
    endsOn: TERM_END,
    picks,
  };
}

// A recap row (a `dl` row of the review or of the staff result) holds the labelled requirement and
// the item picked for it side by side; asserting the pair is what tells two same-type rows apart.
async function expectRecapRow(recap: Locator, rowLabel: string, itemName: string): Promise<void> {
  await expect(recap.locator('dl > div').filter({ hasText: rowLabel })).toContainText(itemName);
}

async function expectGroupTitles(page: Page): Promise<void> {
  await expect(resourceGroup(page, 0).getByRole('radiogroup', { name: KIT_ROW })).toBeVisible();
  await expect(resourceGroup(page, 1).getByRole('radiogroup', { name: CAMERA_ROW })).toBeVisible();
}

// The item checked in the group of a requirement.
async function expectChecked(page: Page, choiceIndex: number, resourceId: string): Promise<void> {
  await expect(
    resourceGroup(page, choiceIndex).locator(
      '[data-testid="new-schedule-resource-option"][aria-checked="true"]',
    ),
  ).toHaveAttribute('data-value', resourceId);
}

// The camera group has no resource to offer, so it says so; the kit group still has its pick.
async function expectOnlyCameraGroupEmpty(page: Page): Promise<void> {
  await expect(resourceGroup(page, 1).getByTestId('new-schedule-resource-empty')).toBeVisible();
  await expect(resourceGroup(page, 0).getByTestId('new-schedule-resource-empty')).toHaveCount(0);
  await expect(resourceGroup(page, 0).getByRole('radio').first()).toBeVisible();
}

async function newGuestPage(browser: Browser): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
  });
  return { page: await context.newPage(), close: () => context.close() };
}

test.describe('TD72-S07 — a photo studio with a lighting kit and a camera', () => {
  test('configure, book (customer and guest), read the details, reschedule, recur and reassign', async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
    const studio = await seedStudio(page);
    const [kitA, kitB] = studio.kits;
    const [cameraA, cameraB] = studio.cameras;
    let customer: Awaited<ReturnType<typeof bookAsNewCustomer>> | undefined;
    // The two customers of the recurring-form steps, and the schedule the first one asks for.
    let formCustomer: Awaited<ReturnType<typeof newLoggedInCustomerPage>> | undefined;
    let staffCustomer: Awaited<ReturnType<typeof newLoggedInCustomerPage>> | undefined;
    let formScheduleId = '';

    try {
      // The customer takes kit A and camera A.
      const picks = [
        {
          serviceId: studio.serviceId,
          requirementId: studio.kitRequirementId,
          resourceId: kitA.id,
        },
        {
          serviceId: studio.serviceId,
          requirementId: studio.cameraRequirementId,
          resourceId: cameraA.id,
        },
      ];
      const slot = await firstSlotFromDay(page, studio.serviceId, picks, 6);
      customer = await bookAsNewCustomer(browser, 'photo-studio', TENANT_SLUG, {
        scheduledAt: slot.startsAt,
        serviceIds: [studio.serviceId],
        resourceSelections: bodySelections(picks),
      });
      await approveBookingAsStaff(page, customer.bookingId, MANAGER_EMAIL);

      await test.step('staff and customer details show both labelled rows', async () => {
        await page.goto(`/dashboard/bookings/${customer!.bookingId}`);
        const staffCard = page.getByTestId('booking-resources-card');
        await expect(staffCard).toContainText(KIT_ROW);
        await expect(staffCard).toContainText(kitA.name);
        await expect(staffCard).toContainText(CAMERA_ROW);
        await expect(staffCard).toContainText(cameraA.name);

        await customer!.page.goto(`/${TENANT_SLUG}/my-account/bookings/${customer!.bookingId}`);
        const customerCard = customer!.page.getByTestId('booking-resources-card');
        await expect(customerCard).toContainText(KIT_ROW);
        await expect(customerCard).toContainText(CAMERA_ROW);
      });

      await test.step('the customer reschedules; the kept picks stay under their labels', async () => {
        const reschedule = `/${TENANT_SLUG}/my-account/bookings/${customer!.bookingId}/reschedule`;
        await customer!.page.goto(reschedule);
        const kept = customer!.page.getByTestId('reschedule-kept-picks');
        await expect(kept).toContainText(KIT_ROW);
        await expect(kept).toContainText(kitA.name);
        await expect(kept).toContainText(CAMERA_ROW);
        await expect(kept).toContainText(cameraA.name);
        // One flat service: the title is the labelled row alone, never prefixed by the service.
        await expect(kept).not.toContainText(studio.serviceName);

        const newSlot = customer!.page.getByTestId('time-slot').first();
        await expect(newSlot).toBeVisible();
        await newSlot.click();
        await customer!.page
          .getByTestId('action-pane-desktop')
          .getByRole('button', { name: 'Confirmar novo horário' })
          .click();
        await expect(customer!.page.getByTestId('reschedule-success')).toBeVisible();
      });

      await test.step('a customer requests a recurring schedule through the form, one group per requirement', async () => {
        formCustomer = await newLoggedInCustomerPage(browser);
        const customerPage = formCustomer.page;
        await customerPage.goto(NEW_SCHEDULE_PATH);
        await fillRecurringForm(customerPage, {
          ...formPattern(studio, [kitB.id, cameraB.id]),
          startTime: '11:00',
        });
        await expectGroupTitles(customerPage);
        await expectChecked(customerPage, 0, kitB.id);
        await expectChecked(customerPage, 1, cameraB.id);

        await desktopPane(customerPage).getByTestId('new-schedule-review').click();
        const review = customerPage.getByTestId('new-schedule-review');
        await expectRecapRow(review, KIT_ROW, kitB.name);
        await expectRecapRow(review, CAMERA_ROW, cameraB.name);
        await desktopPane(customerPage).getByTestId('new-schedule-confirm').click();
        await expect(customerPage.getByTestId('recurring-schedule-pending')).toBeVisible();

        const schedule = (await listMySchedules(customerPage)).find(
          (candidate) => candidate.serviceId === studio.serviceId,
        );
        expect(schedule, 'the request is on the customer list').toBeDefined();
        formScheduleId = schedule!.id;
      });

      await test.step('the renewal opens with each pick in its own group', async () => {
        const customerPage = formCustomer!.page;
        await approveScheduleViaApi(page, formScheduleId);
        // What the backend stored once approved: each pick against its own requirement id.
        const approved = await readMySchedule(customerPage, formScheduleId);
        expect(approved.resourceAssignments).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              requirementId: studio.kitRequirementId,
              resourceId: kitB.id,
            }),
            expect.objectContaining({
              requirementId: studio.cameraRequirementId,
              resourceId: cameraB.id,
            }),
          ]),
        );
        // Ending releases the kit and the camera; the product marks a schedule ENDED only after its
        // last day, so the status is flipped in the database, as the renewal spec does.
        await endScheduleViaApi(customerPage, formScheduleId);
        await markScheduleEnded(formScheduleId);

        await customerPage.goto(`${NEW_SCHEDULE_PATH}?renewFrom=${formScheduleId}`);
        await expect(customerPage.getByTestId('new-schedule-renewal-banner')).toBeVisible();
        await expectGroupTitles(customerPage);
        await expectChecked(customerPage, 0, kitB.id);
        await expectChecked(customerPage, 1, cameraB.id);
      });

      await test.step('a staff member creates a recurrence; the result names both labelled lines', async () => {
        staffCustomer = await newLoggedInCustomerPage(browser);
        await startRecurrenceFromMenu(page);
        await chooseCustomerForRecurrence(page, staffCustomer.email);
        await chooseRecurringService(page, studio.serviceName);
        await expectGroupTitles(page);

        await createStaffThroughForm(page, formPattern(studio, [kitB.id, cameraB.id]));
        await expect(outcome(page, 'ACTIVE')).toBeVisible();
        const result = page.getByTestId('staff-schedule-result');
        await expectRecapRow(result, KIT_ROW, kitB.name);
        await expectRecapRow(result, CAMERA_ROW, cameraB.name);
        // Release the kit and the camera: the next steps book and reassign the same pools.
        await endAllSchedules(staffCustomer.page);
      });

      await test.step('a recurring request names one labelled line per requirement and is approved', async () => {
        const request = await createPendingRequest(browser, studio.serviceId, {
          resourceSelections: [
            { requirementId: studio.kitRequirementId, resourceId: kitB.id },
            { requirementId: studio.cameraRequirementId, resourceId: cameraB.id },
          ],
        });
        const { id } = request.schedule;
        try {
          await openRequestFromAgenda(page, id);
          const rows = page.getByTestId('recurring-request-rows');
          await expect(rows).toContainText(KIT_ROW);
          await expect(rows).toContainText(kitB.name);
          await expect(rows).toContainText(CAMERA_ROW);
          await expect(rows).toContainText(cameraB.name);
          await decide(page, 'approve');
          await expect(page.getByTestId(/^recurring-outcome-approved/)).toBeVisible();
          await endApprovedSchedule(request, id);
        } finally {
          await request.close();
        }
      });

      await test.step('deactivating kit A and bulk-reassigning moves the booking to the other kit only', async () => {
        await deactivateResource(page, kitA.id);
        await page.goto('/dashboard/scheduling-exceptions');
        const group = page
          .getByTestId('scheduling-exceptions-group')
          .filter({ hasText: `${kitA.name} ficou` });
        await expect(group).toBeVisible();
        await group.getByRole('button', { name: 'Selecionar todos' }).click();
        await page
          .getByTestId('scheduling-exceptions-bulk-bar')
          .getByRole('button', { name: 'Reatribuir' })
          .click();
        const sheet = page.getByRole('dialog');
        await expect(sheet.getByRole('radio', { name: /Qualquer recurso livre/ })).toBeChecked();
        await sheet.getByRole('button', { name: /Reatribuir 1 reserva/ }).click();
        await expect(page.getByTestId('scheduling-exceptions-result')).toContainText(
          /1 reserva.* resolvida/,
        );

        await page.goto(`/dashboard/bookings/${customer!.bookingId}`);
        const card = page.getByTestId('booking-resources-card');
        await expect(card).toContainText(KIT_ROW);
        await expect(card).toContainText(kitB.name);
        // The camera is untouched: reassigning the kit never moves the other requirement.
        await expect(card).toContainText(CAMERA_ROW);
        await expect(card).toContainText(cameraA.name);
      });

      await test.step('a guest books through the form, one section per requirement', async () => {
        const guest = await newGuestPage(browser);
        try {
          await openBooking(guest.page);
          await selectService(guest.page, studio.serviceId);
          await nextButton(guest.page).click();
          await expect(stepIndicator(guest.page, 2, 5)).toBeVisible();

          const sections = guest.page.getByTestId('picker-section');
          await expect(sections).toHaveCount(2);
          const kitSection = sections.filter({ hasText: KIT_LABEL });
          const cameraSection = sections.filter({ hasText: CAMERA_LABEL });
          await kitSection.locator(`[data-resource-id="${kitB.id}"]`).click();
          await cameraSection.locator(`[data-resource-id="${cameraB.id}"]`).click();
          await nextButton(guest.page).click();

          await pickFirstSlot(guest.page);
          await nextButton(guest.page).click();
          await fillGuestContact(guest.page);
          await nextButton(guest.page).click();
          await confirmBooking(guest.page);

          await expect(guest.page.getByTestId('booking-success')).toBeVisible();
          const rows = guest.page.getByTestId('submitted-resource');
          await expect(rows).toHaveCount(2);
          await expect(rows.nth(0)).toContainText(KIT_ROW);
          await expect(rows.nth(0)).toContainText(kitB.name);
          await expect(rows.nth(1)).toContainText(CAMERA_ROW);
          await expect(rows.nth(1)).toContainText(cameraB.name);
        } finally {
          await guest.close();
        }
      });

      await test.step('with the cameras gone, the camera group says so and blocks while the kit group stays usable', async () => {
        for (const camera of studio.cameras) await deactivateResource(page, camera.id);

        await startRecurrenceFromMenu(page);
        await chooseCustomerForRecurrence(page, staffCustomer!.email);
        await chooseRecurringService(page, studio.serviceName);
        await expectOnlyCameraGroupEmpty(page);
        await expect(desktopPane(page).getByTestId('new-schedule-create')).toBeDisabled();

        const customerPage = formCustomer!.page;
        await customerPage.goto(NEW_SCHEDULE_PATH);
        await chooseRecurringService(customerPage, studio.serviceName);
        await expectOnlyCameraGroupEmpty(customerPage);
        await expect(desktopPane(customerPage).getByTestId('new-schedule-review')).toBeDisabled();
      });
    } finally {
      for (const recurrenceCustomer of [formCustomer, staffCustomer]) {
        if (recurrenceCustomer === undefined) continue;
        await endAllSchedules(recurrenceCustomer.page).catch(() => undefined);
        await recurrenceCustomer.close();
      }
      await customer?.close();
      await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
      await deactivateService(page, studio.serviceId);
      for (const resource of [...studio.kits, ...studio.cameras]) {
        await deactivateResource(page, resource.id).catch(() => undefined);
      }
    }
  });
});
