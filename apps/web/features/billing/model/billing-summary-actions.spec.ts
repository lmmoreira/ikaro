import { describe, expect, it, vi } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import { buildSummaryButtons, type SummaryActionLabels } from './billing-summary-actions';
import { buildBillingView } from './billing-view-model';

const labels: SummaryActionLabels = {
  confirmPlan: 'Confirmar plano',
  viewPlan: 'Ver plano',
  talkToUs: 'Falar com a gente',
  cancel: 'Cancelar assinatura',
};

const TALK = '/ikaro/booking';

function buttonsFor(
  summary: Partial<BillingSummaryReadyResponse>,
  talkToUsHref: string | null = TALK,
) {
  return buildSummaryButtons(buildBillingView(makeBillingSummary(summary)), {
    labels,
    onSelectTab: vi.fn(),
    talkToUsHref,
  });
}

const labelsOf = (buttons: ReturnType<typeof buttonsFor>) => buttons.map((b) => b.label);

describe('buildSummaryButtons', () => {
  // One row per state: the order is always primary, Ver plano, Falar com a gente, destructives.
  it.each([
    ['active, nothing open', {}, ['Ver plano', 'Falar com a gente', 'Cancelar assinatura']],
    [
      'trial, plan not confirmed',
      { status: 'TRIALING' as const, planConfirmationRequired: true, hasEverPaid: false },
      ['Confirmar plano', 'Falar com a gente', 'Cancelar assinatura'],
    ],
    [
      'trial, plan not confirmed, invoice already issued: Ver plano returns, the primary is S28',
      {
        status: 'TRIALING' as const,
        planConfirmationRequired: true,
        openCharge: makeOpenCharge(),
      },
      ['Ver plano', 'Falar com a gente', 'Cancelar assinatura'],
    ],
    [
      'trial, plan confirmed',
      { status: 'TRIALING' as const },
      ['Ver plano', 'Falar com a gente', 'Cancelar assinatura'],
    ],
    [
      'past due',
      { status: 'PAST_DUE' as const, openCharge: makeOpenCharge({ status: 'OVERDUE' }) },
      ['Ver plano', 'Falar com a gente', 'Cancelar assinatura'],
    ],
    [
      'suspended: no cancel (canCancel is false)',
      { status: 'SUSPENDED' as const, canCancel: false, suspensionReason: 'NON_PAYMENT' as const },
      ['Ver plano', 'Falar com a gente'],
    ],
    [
      'suspended by Ikaro',
      { status: 'SUSPENDED' as const, canCancel: false, suspensionReason: 'OPERATOR' as const },
      ['Ver plano', 'Falar com a gente'],
    ],
    [
      'cancel already scheduled: no cancel button',
      { cancelAt: '2026-11-09T02:59:59.999Z', canCancel: false },
      ['Ver plano', 'Falar com a gente'],
    ],
    ['exempt: no action at all', { exempt: true, canCancel: false }, []],
  ])('%s', (_name, summary, expected) => {
    expect(labelsOf(buttonsFor(summary))).toEqual(expected);
  });

  it('hides "Falar com a gente" without an owner slug', () => {
    expect(labelsOf(buttonsFor({}, null))).toEqual(['Ver plano', 'Cancelar assinatura']);
  });

  it('draws the cancel button red and the rest outlined, the primary filled', () => {
    const buttons = buttonsFor({ status: 'TRIALING', planConfirmationRequired: true });

    expect(buttons.map((b) => b.variant)).toEqual(['default', 'outline', 'destructive-outline']);
  });

  it('opens the Plano tab from "Confirmar plano" and "Ver plano", and links the other two', () => {
    const onSelectTab = vi.fn();
    const trial = makeBillingSummary({ status: 'TRIALING', planConfirmationRequired: true });
    const [confirm] = buildSummaryButtons(buildBillingView(trial), {
      labels,
      onSelectTab,
      talkToUsHref: TALK,
    });
    const active = buildSummaryButtons(buildBillingView(makeBillingSummary()), {
      labels,
      onSelectTab,
      talkToUsHref: TALK,
    });

    confirm?.onClick?.();
    active[0]?.onClick?.();

    expect(onSelectTab).toHaveBeenCalledTimes(2);
    expect(onSelectTab).toHaveBeenNthCalledWith(1, 'plano');
    expect(onSelectTab).toHaveBeenNthCalledWith(2, 'plano');
    expect(active[1]?.href).toBe(TALK);
    expect(active[2]?.href).toBe('/dashboard/billing/cancel');
  });

  it('never mounts the payment or reactivation buttons (S28 and S31 register them)', () => {
    const states = [
      { openCharge: makeOpenCharge() },
      { openCharge: makeOpenCharge({ hasPaymentLink: false }) },
      { cancelAt: '2026-11-09T02:59:59.999Z', canCancel: false },
      { status: 'SUSPENDED' as const, suspensionReason: 'CANCELED' as const, canCancel: false },
    ];
    for (const summary of states) {
      expect(labelsOf(buttonsFor(summary))).not.toContain('Pagar agora');
      expect(labelsOf(buttonsFor(summary))).not.toContain('Reativar assinatura');
    }
  });

  it('has no label with an arrow and no loose text link (every entry is a button)', () => {
    const all = [
      ...buttonsFor({ status: 'TRIALING', planConfirmationRequired: true }),
      ...buttonsFor({}),
    ];

    for (const button of all) {
      expect(button.label).not.toMatch(/[→←↗↘»«]|->|<-/);
      expect(['default', 'outline', 'destructive-outline']).toContain(button.variant);
    }
  });
});
