// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import ptBR from '@ikaro/i18n/locales/pt-BR/web.json';
import type { HotsiteServiceResourceOptionsRequirement } from '@ikaro/types';
import type { RecurringScheduleDraft } from '@/features/booking/model/recurring-schedule-form';
import {
  autoRequirement,
  choiceRequirement,
  hotsiteServiceBookingDefaults,
  makeHotsiteService,
  optionsEntryOf,
  storedLocationRequirement,
} from '@/test-utils';
import { buildResourceRecap } from './resource-recap';
import { useRequirementText } from './use-requirement-text';

const STAFF = choiceRequirement('STAFF');
const STAFF_NAMES = [
  { resourceId: 'staff-1', name: 'Dr. Paulo' },
  { resourceId: 'staff-2', name: 'Dra. Lia' },
];
const OPTIONS: HotsiteServiceResourceOptionsRequirement[] = [optionsEntryOf(STAFF, STAFF_NAMES)];

const DRAFT: RecurringScheduleDraft = {
  serviceId: 'svc',
  resourceIds: ['staff-2'],
  daysOfWeek: ['monday'],
  startTime: '10:00',
  startsOn: '2026-10-12',
  endsOn: '2026-11-09',
};

function service(resourceRequirements: ReturnType<typeof choiceRequirement>[]) {
  return makeHotsiteService({
    bookingPolicy: { ...hotsiteServiceBookingDefaults.bookingPolicy, recurrenceEligible: true },
    resourceRequirements,
  });
}

function recap(
  target: ReturnType<typeof service>,
  options: HotsiteServiceResourceOptionsRequirement[] | undefined,
) {
  const wrapper = ({ children }: { readonly children: React.ReactNode }) => (
    <NextIntlClientProvider locale="pt-BR" messages={ptBR as never}>
      {children}
    </NextIntlClientProvider>
  );
  const { result } = renderHook(
    () => buildResourceRecap(target, DRAFT, options, useRequirementText()),
    { wrapper },
  );
  return result.current;
}

describe('buildResourceRecap', () => {
  it('lists a service with no requirement with no row', () => {
    expect(recap(service([]), undefined)).toEqual([]);
  });

  it('lists the default location, which never had a row, with no row either', () => {
    expect(recap(service([storedLocationRequirement()]), undefined)).toEqual([]);
  });

  it('names the picked resource under the single "Recurso" title', () => {
    expect(recap(service([STAFF]), OPTIONS)).toEqual([
      { key: `choice-${STAFF.requirementId}`, label: 'Recurso', value: 'Dra. Lia' },
    ]);
  });

  it('lists nothing for a pick whose options have not loaded', () => {
    expect(recap(service([STAFF]), undefined)).toEqual([]);
  });

  it('does not list a lone automatic requirement: it never had a row on the form', () => {
    expect(recap(service([autoRequirement('ROOM')]), OPTIONS)).toEqual([]);
  });

  it('in a bundle lists the pick by its requirement and the automatic one as chosen every week', () => {
    const room = autoRequirement('ROOM');
    const rows = recap(service([STAFF, room]), OPTIONS);

    expect(rows.map((row) => row.key)).toEqual([
      `choice-${STAFF.requirementId}`,
      `auto-${room.requirementId}`,
    ]);
    expect(rows[0]).toMatchObject({ value: 'Dra. Lia' });
    expect(rows[1]!.label).not.toBe('Recurso');
    expect(rows[1]!.value.length).toBeGreaterThan(0);
  });

  describe('two requirements of the same type (TD72)', () => {
    const kit = choiceRequirement('EQUIPMENT', 'Lighting kit');
    const camera = choiceRequirement('EQUIPMENT', 'Studio camera');
    const left = autoRequirement('EQUIPMENT', 'AUTO_ANY', 'Left rig');
    const right = autoRequirement('EQUIPMENT', 'AUTO_ANY', 'Right rig');
    const studio = service([kit, left, camera, right]);
    const studioOptions = [
      optionsEntryOf(camera, [{ resourceId: 'camera-1', name: 'Camera A' }]),
      optionsEntryOf(kit, [{ resourceId: 'kit-1', name: 'Softbox' }]),
    ];
    const studioDraft: RecurringScheduleDraft = { ...DRAFT, resourceIds: ['kit-1', 'camera-1'] };

    function studioRecap() {
      const wrapper = ({ children }: { readonly children: React.ReactNode }) => (
        <NextIntlClientProvider locale="pt-BR" messages={ptBR as never}>
          {children}
        </NextIntlClientProvider>
      );
      return renderHook(
        () => buildResourceRecap(studio, studioDraft, studioOptions, useRequirementText()),
        { wrapper },
      ).result.current;
    }

    it('gives every line a unique key and a "{type} · {label}" title, in the service order', () => {
      const rows = studioRecap();

      expect(new Set(rows.map((row) => row.key)).size).toBe(4);
      expect(rows.map((row) => [row.label, row.value])).toEqual([
        ['Equipamento · Lighting kit', 'Softbox'],
        ['Equipamento · Left rig', 'Escolhido automaticamente'],
        ['Equipamento · Studio camera', 'Camera A'],
        ['Equipamento · Right rig', 'Escolhido automaticamente'],
      ]);
    });

    it('keeps one line per requirement within the 8-unit limit of a service', () => {
      expect(studioRecap().length).toBeLessThanOrEqual(8);
    });
  });
});
