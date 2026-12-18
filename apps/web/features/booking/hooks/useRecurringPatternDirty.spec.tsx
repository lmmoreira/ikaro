// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HotsiteServiceResourceOptionsRequirement } from '@ikaro/types';
import { choiceRequirement, makeHotsiteService } from '@/test-utils';
import type { RecurringScheduleDraft } from '@/features/booking/model/recurring-schedule-form';
import { useRecurringPatternDirty } from './useRecurringPatternDirty';

const SERVICE = makeHotsiteService({
  id: 's-1',
  resourceRequirements: [choiceRequirement('ROOM')],
});

const INITIAL: RecurringScheduleDraft = {
  serviceId: 's-1',
  resourceIds: [],
  daysOfWeek: [],
  startTime: '09:00',
  startsOn: '2026-10-12',
  endsOn: '',
};

function options(ids: readonly string[]): HotsiteServiceResourceOptionsRequirement[] {
  return [
    {
      requirementId: 'requirement-1',
      label: null,
      serviceId: 's-1',
      legIndex: null,
      resourceType: 'ROOM',
      selectionMode: 'CUSTOMER_CHOICE',
      requiredQuantity: 1,
      options: ids.map((resourceId) => ({ resourceId, name: resourceId })),
    },
  ];
}

interface Props {
  readonly draft: RecurringScheduleDraft;
  readonly offered: readonly string[] | undefined;
  readonly initialDraft?: RecurringScheduleDraft;
}

function render(initial: Props) {
  return renderHook(
    ({ draft, offered, initialDraft = INITIAL }: Props) =>
      useRecurringPatternDirty({
        service: SERVICE,
        options: offered === undefined ? undefined : options(offered),
        draft,
        initialDraft,
      }),
    { initialProps: initial },
  );
}

describe('useRecurringPatternDirty', () => {
  it('is clean before the options arrive and while the form picks its own resource', () => {
    const { result, rerender } = render({ draft: INITIAL, offered: undefined });
    expect(result.current).toBe(false);

    rerender({ draft: { ...INITIAL, resourceIds: ['room-a'] }, offered: ['room-a', 'room-b'] });
    expect(result.current).toBe(false);
  });

  it('a_refetch_that_reorders_options_does_not_change_the_baseline', () => {
    const { result, rerender } = render({ draft: INITIAL, offered: ['room-a', 'room-b'] });
    rerender({ draft: { ...INITIAL, resourceIds: ['room-b'] }, offered: ['room-a', 'room-b'] });
    expect(result.current).toBe(true);

    // The user's own pick would become "first offered" after a reorder: it must stay an edit.
    rerender({ draft: { ...INITIAL, resourceIds: ['room-b'] }, offered: ['room-b', 'room-a'] });
    expect(result.current).toBe(true);
  });

  it('an_option_loss_that_forces_a_repick_may_prompt', () => {
    const { result, rerender } = render({ draft: INITIAL, offered: ['room-a', 'room-b'] });
    rerender({ draft: { ...INITIAL, resourceIds: ['room-a'] }, offered: ['room-a', 'room-b'] });
    expect(result.current).toBe(false);

    // room-a is gone, so the form re-picks room-b by itself: the baseline stays room-a, so it asks.
    rerender({ draft: { ...INITIAL, resourceIds: ['room-b'] }, offered: ['room-b'] });
    expect(result.current).toBe(true);
  });

  it('measures_a_renewal_against_its_own_prefilled_pick', () => {
    const renewal = { ...INITIAL, resourceIds: ['room-b'] };
    const { result, rerender } = render({
      draft: renewal,
      offered: undefined,
      initialDraft: renewal,
    });
    expect(result.current).toBe(false);

    rerender({ draft: renewal, offered: ['room-a', 'room-b'], initialDraft: renewal });
    expect(result.current).toBe(false);

    rerender({
      draft: { ...renewal, resourceIds: ['room-a'] },
      offered: ['room-a', 'room-b'],
      initialDraft: renewal,
    });
    expect(result.current).toBe(true);
  });
});
