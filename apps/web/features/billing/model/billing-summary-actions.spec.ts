import { describe, expect, it, vi } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import {
  buildSummaryButtons,
  summaryHintKey,
  type SummaryActionLabels,
} from './billing-summary-actions';
import type { BillingTab } from './billing-tabs';
import { buildBillingView, type BillingPaymentFlow } from './billing-view-model';

const labels: SummaryActionLabels = {
  confirmPlan: 'Confirmar plano',
  talkToUs: 'Falar com a gente',
  pay: 'Pagar agora',
  generateLink: 'Gerar novo link',
  retry: 'Tentar pagar novamente',
  preparing: 'Preparando o link…',
  refresh: 'Atualizar agora',
  identity: 'Dados de cobrança',
};

const TALK = '/ikaro/booking';
const POLLING: BillingPaymentFlow = { confirming: false, windowEnded: false };
const ENDED: BillingPaymentFlow = { confirming: false, windowEnded: true };

interface Options {
  readonly talkToUsHref?: string | null;
  readonly flow?: BillingPaymentFlow;
  readonly offerIdentity?: boolean;
  readonly onPay?: () => void;
  readonly onRefresh?: () => void;
  readonly onSelectTab?: (tab: BillingTab) => void;
  readonly payPending?: boolean;
}

function buttonsFor(summary: Partial<BillingSummaryReadyResponse>, options: Options = {}) {
  return buildSummaryButtons(buildBillingView(makeBillingSummary(summary), options.flow), {
    labels,
    onSelectTab: options.onSelectTab ?? vi.fn(),
    talkToUsHref: options.talkToUsHref === undefined ? TALK : options.talkToUsHref,
    onPay: options.onPay ?? vi.fn(),
    payPending: options.payPending ?? false,
    onRefresh: options.onRefresh ?? vi.fn(),
    refreshing: false,
    offerIdentity: options.offerIdentity ?? false,
  });
}

const labelsOf = (buttons: ReturnType<typeof buttonsFor>) => buttons.map((b) => b.label);

const OPEN = { openCharge: makeOpenCharge() };
const WAITING = { openCharge: makeOpenCharge(), paymentConfirmationPending: true };
const NO_LINK = { openCharge: makeOpenCharge({ hasPaymentLink: false }) };
const PREPARING = {
  openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }),
};

describe('buildSummaryButtons', () => {
  // One row per state: the order is always primary, "Atualizar agora", then "Falar com a gente".
  it.each([
    ['active, nothing open', {}, undefined, ['Falar com a gente']],
    [
      'trial, plan not confirmed',
      { status: 'TRIALING' as const, planConfirmationRequired: true, hasEverPaid: false },
      undefined,
      ['Confirmar plano', 'Falar com a gente'],
    ],
    ['trial, plan confirmed', { status: 'TRIALING' as const }, undefined, ['Falar com a gente']],
    [
      'an open charge with a live link (01, 01c, 01d, 01m)',
      OPEN,
      undefined,
      ['Pagar agora', 'Falar com a gente'],
    ],
    [
      'an open charge whose link expired (01j)',
      NO_LINK,
      undefined,
      ['Gerar novo link', 'Falar com a gente'],
    ],
    [
      'past due',
      { status: 'PAST_DUE' as const, openCharge: makeOpenCharge({ status: 'OVERDUE' }) },
      undefined,
      ['Pagar agora', 'Falar com a gente'],
    ],
    [
      'suspended, non-payment, with the recovery charge',
      {
        status: 'SUSPENDED' as const,
        canCancel: false,
        suspensionReason: 'NON_PAYMENT' as const,
        openCharge: makeOpenCharge({ kind: 'RECOVERY' }),
      },
      undefined,
      ['Pagar agora', 'Falar com a gente'],
    ],
    [
      'suspended by Ikaro: nothing to press',
      {
        status: 'SUSPENDED' as const,
        canCancel: false,
        suspensionReason: 'OPERATOR' as const,
        ...OPEN,
      },
      undefined,
      ['Falar com a gente'],
    ],
    [
      'cancel already scheduled',
      { cancelAt: '2026-11-09T02:59:59.999Z', canCancel: false },
      undefined,
      ['Falar com a gente'],
    ],
    ['exempt: no action at all', { exempt: true, canCancel: false }, undefined, []],
    [
      'a link still being created: the disabled button only',
      PREPARING,
      undefined,
      ['Preparando o link…', 'Falar com a gente'],
    ],
    [
      'waiting for the confirmation, polling: no button of its own',
      WAITING,
      POLLING,
      ['Falar com a gente'],
    ],
    [
      'waiting, the wait is over (01o)',
      WAITING,
      ENDED,
      ['Tentar pagar novamente', 'Atualizar agora', 'Falar com a gente'],
    ],
    [
      'a link still being created, the wait is over',
      PREPARING,
      ENDED,
      ['Preparando o link…', 'Atualizar agora', 'Falar com a gente'],
    ],
  ])('%s', (_name, summary, flow, expected) => {
    expect(labelsOf(buttonsFor(summary, { flow }))).toEqual(expected);
  });

  it('has no "Ver plano" in any state (named: the Plano tab is one click away)', () => {
    const states = [
      {},
      OPEN,
      NO_LINK,
      WAITING,
      PREPARING,
      { status: 'TRIALING' as const },
      { status: 'TRIALING' as const, planConfirmationRequired: true },
      { status: 'PAST_DUE' as const },
      { status: 'SUSPENDED' as const, suspensionReason: 'NON_PAYMENT' as const },
    ];
    for (const summary of states) {
      for (const flow of [POLLING, ENDED]) {
        expect(labelsOf(buttonsFor(summary, { flow }))).not.toContain('Ver plano');
      }
    }
  });

  it('shows "Atualizar agora" only after the wait, never while it runs or with nothing pending (named)', () => {
    expect(labelsOf(buttonsFor(WAITING, { flow: POLLING }))).not.toContain('Atualizar agora');
    expect(labelsOf(buttonsFor(OPEN, { flow: ENDED }))).not.toContain('Atualizar agora');
    expect(labelsOf(buttonsFor({}, { flow: ENDED }))).not.toContain('Atualizar agora');
  });

  it('hides "Falar com a gente" without an owner slug', () => {
    expect(labelsOf(buttonsFor({}, { talkToUsHref: null }))).toEqual([]);
    expect(labelsOf(buttonsFor(OPEN, { talkToUsHref: null }))).toEqual(['Pagar agora']);
  });

  it('draws the primary filled and the rest outlined', () => {
    const buttons = buttonsFor(WAITING, { flow: ENDED });

    expect(buttons.map((b) => b.variant)).toEqual(['default', 'outline', 'outline']);
  });

  it('opens the hosted page from the three payment buttons, and the Plano tab from "Confirmar plano"', () => {
    const onPay = vi.fn();
    const onSelectTab = vi.fn();

    for (const [summary, flow] of [
      [OPEN, POLLING],
      [NO_LINK, POLLING],
      [WAITING, ENDED],
    ] as const) {
      buttonsFor(summary, { flow, onPay, onSelectTab })[0]?.onClick?.();
    }
    const trial = { status: 'TRIALING' as const, planConfirmationRequired: true };
    buttonsFor(trial, { onSelectTab })[0]?.onClick?.();

    expect(onPay).toHaveBeenCalledTimes(3);
    expect(onSelectTab).toHaveBeenCalledOnce();
    expect(onSelectTab).toHaveBeenCalledWith('plano');
  });

  it('marks the payment primary as pending while its call runs', () => {
    const [primary] = buttonsFor(OPEN, { payPending: true });

    expect(primary?.pending).toBe(true);
  });

  it('disables the button of a link still being created and gives it no action (named)', () => {
    const [primary] = buttonsFor(PREPARING);

    expect(primary?.disabled).toBe(true);
    expect(primary?.onClick).toBeUndefined();
  });

  it('refreshes from "Atualizar agora" and links "Falar com a gente"', () => {
    const onRefresh = vi.fn();
    const buttons = buttonsFor(WAITING, { flow: ENDED, onRefresh });

    buttons.find((b) => b.key === 'refresh')?.onClick?.();

    expect(onRefresh).toHaveBeenCalledOnce();
    expect(buttons.at(-1)?.href).toBe(TALK);
  });

  it('offers the Dados tab only after a refusal that asked for the billing address', () => {
    const onSelectTab = vi.fn();

    expect(labelsOf(buttonsFor(OPEN))).not.toContain('Dados de cobrança');
    const buttons = buttonsFor(OPEN, { offerIdentity: true, onSelectTab });
    buttons.find((b) => b.key === 'identity')?.onClick?.();

    expect(labelsOf(buttons)).toEqual(['Pagar agora', 'Dados de cobrança', 'Falar com a gente']);
    expect(onSelectTab).toHaveBeenCalledWith('dados');
  });

  // Its page is built by S31, which adds the button with it: a link to a page that does not exist
  // yet is a 404 for the manager, so an account that can cancel still gets no cancel button here.
  it('never mounts "Cancelar assinatura" while the cancel page is not built, even when a cancel is possible', () => {
    const cancellable = [{}, { status: 'TRIALING' as const }, { status: 'PAST_DUE' as const }];
    for (const summary of cancellable) {
      expect(buildBillingView(makeBillingSummary({ ...summary, canCancel: true })).showCancel).toBe(
        true,
      );
      const buttons = buttonsFor({ ...summary, canCancel: true });
      expect(labelsOf(buttons)).not.toContain('Cancelar assinatura');
      expect(buttons.some((b) => b.href?.includes('/cancel'))).toBe(false);
    }
  });

  it('never mounts the reactivation button (S31 registers it)', () => {
    const states = [
      { cancelAt: '2026-11-09T02:59:59.999Z', canCancel: false },
      { status: 'SUSPENDED' as const, suspensionReason: 'CANCELED' as const, canCancel: false },
    ];
    for (const summary of states) {
      expect(labelsOf(buttonsFor(summary))).not.toContain('Reativar assinatura');
    }
  });

  it('has no label with an arrow and no loose text link (every entry is a button)', () => {
    const all = [
      ...buttonsFor({ status: 'TRIALING', planConfirmationRequired: true }),
      ...buttonsFor(WAITING, { flow: ENDED, offerIdentity: true }),
      ...buttonsFor(OPEN),
    ];

    for (const button of all) {
      expect(button.label).not.toMatch(/[→←↗↘»«]|->|<-/);
      expect(['default', 'outline', 'destructive-outline']).toContain(button.variant);
    }
  });
});

describe('summaryHintKey', () => {
  it.each([
    ['a live link', OPEN, POLLING, 'PAY'],
    ['an expired link', NO_LINK, POLLING, 'GENERATE_LINK'],
    ['the wait is over', WAITING, ENDED, 'RETRY'],
    ['waiting for the confirmation', WAITING, POLLING, 'PENDING'],
    ['nothing open', {}, POLLING, null],
    ['a link still being created', PREPARING, POLLING, null],
    ['an exempt tenant', { exempt: true, canCancel: false, ...WAITING }, POLLING, null],
    [
      'an operator suspension',
      { status: 'SUSPENDED' as const, suspensionReason: 'OPERATOR' as const, ...OPEN },
      POLLING,
      null,
    ],
  ])('%s', (_name, summary, flow, expected) => {
    expect(summaryHintKey(buildBillingView(makeBillingSummary(summary), flow))).toBe(expected);
  });
});

describe('buildSummaryButtons — the billing address', () => {
  const NO_LINK = { hasPaymentLink: false, paymentLinkExpiresAt: null };

  it('replaces the disabled "Preparando o link…" with the Dados button, and makes no payment call', () => {
    const onSelectTab = vi.fn();
    const onPay = vi.fn();
    const buttons = buttonsFor(
      { addressRequired: true, openCharge: makeOpenCharge(NO_LINK) },
      { onSelectTab, onPay },
    );

    const primary = buttons[0];
    expect(primary).toMatchObject({
      key: 'identity',
      label: 'Dados de cobrança',
      variant: 'default',
    });
    expect(primary?.disabled).toBeUndefined();
    primary?.onClick?.();
    expect(onSelectTab).toHaveBeenCalledWith('dados');
    expect(onPay).not.toHaveBeenCalled();
    expect(buttons.map((button) => button.key)).not.toContain('preparing');
  });

  it('does not draw the Dados button twice after a payment-link refusal for the address', () => {
    const buttons = buttonsFor(
      { addressRequired: true, openCharge: makeOpenCharge(NO_LINK) },
      { offerIdentity: true },
    );

    expect(buttons.filter((button) => button.key === 'identity')).toHaveLength(1);
  });

  it('keeps the payment button of a ready or expired link whatever the address', () => {
    const ready = buttonsFor({ addressRequired: true, openCharge: makeOpenCharge() });
    const expired = buttonsFor({
      addressRequired: true,
      openCharge: makeOpenCharge({
        hasPaymentLink: false,
        paymentLinkExpiresAt: '2026-11-09T12:00:00.000Z',
      }),
    });

    expect(ready[0]?.key).toBe('pay');
    expect(expired[0]?.key).toBe('generate-link');
  });

  it('keeps the disabled "Preparando o link…" when the address is complete (named)', () => {
    const buttons = buttonsFor({ addressRequired: false, openCharge: makeOpenCharge(NO_LINK) });

    expect(buttons[0]).toMatchObject({ key: 'preparing', disabled: true });
  });
});
