// @tier standard
// @area booking, catalog

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { ResourceSelectionQueryItem } from '@ikaro/types';
import { loginAsStaff } from './helpers/auth';
import { deactivateResource } from './helpers/booking';
import {
  bodySelections,
  bookAsGuest,
  confirmBooking,
  fillGuestContact,
  findFirstSlot,
  MANAGER_EMAIL,
  nextButton,
  openBooking,
  pickFirstSlot,
  SAME_TYPE_LABELS,
  seedChoiceService,
  seedResource,
  seedSameTypeService,
  type SeededResource,
  selectService,
  slotsOnDate,
  stepIndicator,
  TENANT_SLUG,
} from './helpers/booking-form';
import { createService, deactivateService, makeUniqueServiceName } from './helpers/services';
import { requirementIdOf, setResourceRequirements } from './helpers/services';

// M23-S11a — UC-061/064/066: the customer chooses the resource(s) of a service. Seeded with
// freshly created resources restricted into the requirement's pool, so the shared tenant's other
// resources never reach the picker. The manager seeds on `page`; the guest uses its own context.

async function newGuestPage(browser: Browser): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
  });
  return { page: await context.newPage(), close: () => context.close() };
}

const pickOf = (
  serviceId: string,
  requirementId: string,
  resourceId: string,
): ResourceSelectionQueryItem => ({ serviceId, requirementId, resourceId });

test.describe('M23-S11a — chosen resource', () => {
  test('guest picks a staff member: nothing pre-selected, only that staff member’s slots, details box names the pick', async ({
    page,
    browser,
  }) => {
    await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
    const seeded = await seedChoiceService(page);
    const [staffA, staffB] = seeded.resourceIds as [string, string];
    const staffAPick = pickOf(seeded.serviceId, seeded.requirementId, staffA);
    const slot = await findFirstSlot(page, seeded.serviceId, [staffAPick]);
    expect(
      await bookAsGuest(page, {
        serviceIds: [seeded.serviceId],
        scheduledAt: slot.startsAt,
        resourceSelections: bodySelections([staffAPick]),
      }),
    ).toBe(201);
    const guest = await newGuestPage(browser);

    try {
      await openBooking(guest.page);
      await selectService(guest.page, seeded.serviceId);
      await nextButton(guest.page).click();

      await expect(stepIndicator(guest.page, 2, 5)).toBeVisible();
      await expect(guest.page.getByTestId('resource-picker')).toBeVisible();
      await expect(guest.page.getByRole('radio', { checked: true })).toHaveCount(0);
      await expect(nextButton(guest.page)).toBeDisabled();

      await test.step('the resource picker step has no axe violations', async () => {
        const results = await new AxeBuilder({ page: guest.page })
          .include('[data-testid="step-resource-picker"]')
          .analyze();
        expect(results.violations).toEqual([]);
      });

      await guest.page.locator(`[data-resource-id="${staffA}"]`).click();
      await nextButton(guest.page).click();
      await guest.page.locator(`[data-testid="day-option"][data-date="${slot.date}"]`).click();
      await expect(guest.page.getByTestId('time-slot').first()).toBeVisible();
      const slotsForA = await guest.page.getByTestId('time-slot').count();

      await guest.page.getByRole('button', { name: 'Voltar' }).click();
      await expect(guest.page.locator(`[data-resource-id="${staffA}"] input`)).toBeChecked();
      await guest.page.locator(`[data-resource-id="${staffB}"]`).click();
      await nextButton(guest.page).click();
      await guest.page.locator(`[data-testid="day-option"][data-date="${slot.date}"]`).click();
      await expect(guest.page.getByTestId('time-slot').first()).toBeVisible();
      const slotsForB = await guest.page.getByTestId('time-slot').count();
      expect(slotsForB).toBeGreaterThan(slotsForA);

      await guest.page.getByTestId('time-slot').first().click();
      await nextButton(guest.page).click();
      await fillGuestContact(guest.page);
      await nextButton(guest.page).click();
      await confirmBooking(guest.page);

      await expect(guest.page.getByTestId('booking-success')).toBeVisible();
      await expect(guest.page.getByTestId('submitted-resource')).toBeVisible();
      await expect(guest.page.getByTestId('booking-submitted-details')).toContainText(seeded.name);
    } finally {
      await guest.close();
      await deactivateService(page, seeded.serviceId);
      for (const id of seeded.resourceIds) await deactivateResource(page, id);
    }
  });

  test('an inactive staff member is not offered', async ({ page, browser }) => {
    await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
    const seeded = await seedChoiceService(page);
    const [active, inactive] = seeded.resourceIds as [string, string];
    await deactivateResource(page, inactive);
    const guest = await newGuestPage(browser);

    try {
      await openBooking(guest.page);
      await selectService(guest.page, seeded.serviceId);
      await nextButton(guest.page).click();

      await expect(guest.page.getByTestId('picker-option')).toHaveCount(1);
      await expect(guest.page.locator(`[data-resource-id="${active}"]`)).toBeVisible();
      await expect(guest.page.locator(`[data-resource-id="${inactive}"]`)).toHaveCount(0);

      await test.step('a service with no active resource to offer stays on Step 1 as unavailable', async () => {
        await deactivateResource(page, active);
        await openBooking(guest.page);
        await selectService(guest.page, seeded.serviceId);
        await nextButton(guest.page).click();

        await expect(guest.page.getByTestId('service-unavailable')).toContainText(
          'Este serviço não está disponível para reserva no momento.',
        );
        await expect(stepIndicator(guest.page, 1, 4)).toBeVisible();
        await expect(nextButton(guest.page)).toBeDisabled();
        await expect(guest.page.getByTestId('resource-picker')).toHaveCount(0);
      });
    } finally {
      await guest.close();
      await deactivateService(page, seeded.serviceId);
      await deactivateResource(page, active);
    }
  });

  test('a pick that stops being offered after the picker re-prompts it with the pick cleared', async ({
    page,
    browser,
  }) => {
    await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
    const seeded = await seedChoiceService(page);
    const [picked, other] = seeded.resourceIds as [string, string];
    const guest = await newGuestPage(browser);

    try {
      await openBooking(guest.page);
      await selectService(guest.page, seeded.serviceId);
      await nextButton(guest.page).click();
      await guest.page.locator(`[data-resource-id="${picked}"]`).click();
      await nextButton(guest.page).click();
      await pickFirstSlot(guest.page);
      await nextButton(guest.page).click();
      await fillGuestContact(guest.page);
      await nextButton(guest.page).click();

      await deactivateResource(page, picked);
      await confirmBooking(guest.page);

      await expect(guest.page.getByTestId('picker-reselect-error')).toContainText(
        'Não há recursos ativos do tipo selecionado.',
      );
      await expect(guest.page.getByRole('radio', { checked: true })).toHaveCount(0);
      await expect(guest.page.locator(`[data-resource-id="${other}"]`)).toBeVisible();
      await expect(nextButton(guest.page)).toBeDisabled();
    } finally {
      await guest.close();
      await deactivateService(page, seeded.serviceId);
      await deactivateResource(page, other);
    }
  });

  test('a flat service with staff and room choices shows both sections on one screen and lists only slots where both picks are free', async ({
    page,
    browser,
  }) => {
    await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
    const staffA = await seedResource(page, 'STAFF');
    const staffB = await seedResource(page, 'STAFF');
    const room = await seedResource(page, 'ROOM');
    const service = await createService(page, {
      name: makeUniqueServiceName('e2e-bundle'),
      priceAmount: 150,
      durationMinutes: 60,
      loyaltyPointsValue: 10,
    });
    const saved = await setResourceRequirements(page, service.serviceId, [
      { type: 'STAFF', selectionMode: 'CUSTOMER_CHOICE', resourcePoolIds: [staffA.id, staffB.id] },
      { type: 'ROOM', selectionMode: 'CUSTOMER_CHOICE', resourcePoolIds: [room.id] },
    ]);
    const picksFor = (staffId: string): ResourceSelectionQueryItem[] => [
      pickOf(service.serviceId, requirementIdOf(saved, 'STAFF'), staffId),
      pickOf(service.serviceId, requirementIdOf(saved, 'ROOM'), room.id),
    ];
    const slot = await findFirstSlot(page, service.serviceId, picksFor(staffA.id));
    // Staff A takes the room for that slot: staff B is free but the room is not, so the
    // intersection must hide it for staff B too.
    expect(
      await bookAsGuest(page, {
        serviceIds: [service.serviceId],
        scheduledAt: slot.startsAt,
        resourceSelections: bodySelections(picksFor(staffA.id)),
      }),
    ).toBe(201);
    const expected = await slotsOnDate(page, service.serviceId, slot.date, picksFor(staffB.id));
    const guest = await newGuestPage(browser);

    try {
      await openBooking(guest.page);
      await selectService(guest.page, service.serviceId);
      await nextButton(guest.page).click();

      await expect(stepIndicator(guest.page, 2, 5)).toBeVisible();
      await expect(guest.page.getByTestId('picker-section')).toHaveCount(2);
      await guest.page.locator(`[data-resource-id="${staffB.id}"]`).click();
      await expect(nextButton(guest.page)).toBeDisabled();
      await guest.page.locator(`[data-resource-id="${room.id}"]`).click();
      await nextButton(guest.page).click();

      await guest.page.locator(`[data-testid="day-option"][data-date="${slot.date}"]`).click();
      await expect(guest.page.getByTestId('time-slot').first()).toBeVisible();
      await expect(guest.page.getByTestId('time-slot')).toHaveCount(expected.length);
      expect(expected.some((s) => s.startsAt === slot.startsAt)).toBe(false);
    } finally {
      await guest.close();
      await deactivateService(page, service.serviceId);
      for (const id of [staffA.id, staffB.id, room.id]) await deactivateResource(page, id);
    }
  });

  test('a service with two equipment requirements shows a labelled section each; a held item moves, and the booking names both', async ({
    page,
    browser,
  }) => {
    await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
    const seeded = await seedSameTypeService(page);
    const [itemA, itemB] = seeded.equipments as [SeededResource, SeededResource];
    const guest = await newGuestPage(browser);

    try {
      await openBooking(guest.page);
      await selectService(guest.page, seeded.service.serviceId);
      await nextButton(guest.page).click();

      await expect(stepIndicator(guest.page, 2, 5)).toBeVisible();
      const sections = guest.page.getByTestId('picker-section');
      await expect(sections).toHaveCount(2);
      const first = sections.filter({ hasText: SAME_TYPE_LABELS.first });
      const second = sections.filter({ hasText: SAME_TYPE_LABELS.second });
      await expect(first).toHaveCount(1);
      await expect(second).toHaveCount(1);

      // Both sections are required, and the same item is offered in each, named when held.
      await first.locator(`[data-resource-id="${itemA.id}"]`).click();
      await expect(nextButton(guest.page)).toBeDisabled();
      await expect(second.locator(`[data-resource-id="${itemA.id}"]`)).toContainText(
        `Já escolhida em ${SAME_TYPE_LABELS.first}`,
      );

      // Choosing it in the second section moves it: the first section needs a pick again.
      await second.locator(`[data-resource-id="${itemA.id}"]`).click();
      await expect(first).toHaveAttribute('aria-describedby', /-repick$/);
      await expect(nextButton(guest.page)).toBeDisabled();

      await first.locator(`[data-resource-id="${itemB.id}"]`).click();
      await expect(nextButton(guest.page)).toBeEnabled();
      await nextButton(guest.page).click();

      await pickFirstSlot(guest.page);
      await nextButton(guest.page).click();
      await fillGuestContact(guest.page);
      await nextButton(guest.page).click();
      await confirmBooking(guest.page);

      await expect(guest.page.getByTestId('booking-success')).toBeVisible();
      const rows = guest.page.getByTestId('submitted-resource');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText(`${SAME_TYPE_LABELS.first}`);
      await expect(rows.nth(0)).toContainText(seeded.equipments[1]!.name);
      await expect(rows.nth(1)).toContainText(`${SAME_TYPE_LABELS.second}`);
      await expect(rows.nth(1)).toContainText(seeded.equipments[0]!.name);
    } finally {
      await guest.close();
      await deactivateService(page, seeded.service.serviceId);
      for (const id of seeded.resourceIds) await deactivateResource(page, id);
    }
  });
});
