// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BffErrorCode, BillingErrorCode } from '@ikaro/types';
import { axe } from 'jest-axe';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { billingPlanKey } from '../hooks/useBillingPlan';
import type { BillingTabAction } from '../model/billing-tab-action';
import {
  makeBillingPlan,
  makeBillingSummary,
  makeOpenCharge,
  makePlanPreview,
  makePlanSave,
} from '../test/billing-test-data';
import { BillingPlanTab } from './BillingPlanTab';

const getBillingPlan = vi.hoisted(() => vi.fn());
const previewBillingPlan = vi.hoisted(() => vi.fn());
const saveBillingPlan = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({
  getBillingPlan,
  previewBillingPlan,
  saveBillingPlan,
}));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

let client: QueryClient;
const onActionChange = vi.fn<(action: BillingTabAction | null) => void>();
const onSelectTab = vi.fn();

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderTab(summary = makeBillingSummary(), { locale = 'pt-BR', enabled = true } = {}) {
  return renderWithIntl(
    <BillingPlanTab
      summary={summary}
      enabled={enabled}
      onActionChange={onActionChange}
      onSelectTab={onSelectTab}
    />,
    { locale, contextWrapper: Providers },
  );
}

async function ready() {
  await screen.findByTestId('billing-plan-editor');
}

function pane(): BillingTabAction | null {
  return onActionChange.mock.calls.at(-1)?.[0] ?? null;
}

function button(key: string) {
  return pane()?.buttons.find((candidate) => candidate.key === key);
}

function row(featureKey: string): HTMLElement {
  const found = screen
    .getAllByTestId('billing-plan-row')
    .find((element) => element.dataset.feature === featureKey);
  if (!found) throw new Error(`no row for ${featureKey}`);
  return found;
}

async function toggle(featureKey: string) {
  await userEvent.click(within(row(featureKey)).getByRole('switch'));
}

async function save() {
  await act(async () => {
    await button('save')?.onClick?.();
  });
}

const REMOVE_FORM = makePlanPreview({
  newTotalMinor: 22600,
  changes: [
    {
      featureKey: 'LEAD_FORM',
      kind: 'REMOVE',
      fromTier: 'STANDARD',
      toTier: null,
      effectiveFrom: '2026-11-10',
    },
  ],
});

// A selection edit followed by its (debounced) quote.
async function removeFormAndQuote() {
  await toggle('LEAD_FORM');
  await waitFor(() => expect(button('save')?.disabled).toBe(false));
}

beforeEach(() => {
  client = makeTestQueryClient();
  vi.clearAllMocks();
  getBillingPlan.mockResolvedValue(makeBillingPlan());
  previewBillingPlan.mockResolvedValue(REMOVE_FORM);
  saveBillingPlan.mockResolvedValue(makePlanSave({ newTotalMinor: 22600 }));
});

describe('BillingPlanTab — reading', () => {
  it('shows a skeleton while the plan is read, and nothing is read until the tab is opened', () => {
    getBillingPlan.mockReturnValue(new Promise(() => undefined));
    renderTab();
    expect(screen.getByTestId('billing-plan-skeleton')).toBeTruthy();

    renderTab(makeBillingSummary(), { enabled: false });
    expect(getBillingPlan).toHaveBeenCalledTimes(1);
  });

  it('shows every feature with its country price, a switch, the chatbot level and the dependency hint', async () => {
    renderTab();
    await ready();

    expect(screen.getAllByTestId('billing-plan-row')).toHaveLength(5);
    const prices = screen.getAllByTestId('billing-plan-price').map((node) => node.textContent);
    expect(prices).toEqual([
      'R$ 49,00 por mês',
      'R$ 109,00 por mês',
      'R$ 29,00 por mês',
      'A partir de R$ 39,00 por mês',
      'R$ 19,00 por mês',
    ]);
    expect(within(row('HOTSITE')).getByRole('switch')).toBeChecked();
    expect(within(row('LOYALTY')).getByTestId('billing-plan-requires')).toHaveTextContent(
      'Precisa de Agendamento',
    );
    expect(within(row('CHATBOT')).getByRole('radio', { name: /Básico/ })).toBeChecked();
    expect(screen.getByTestId('billing-plan-changes')).toHaveTextContent('Nenhuma alteração');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 245,00');
  });

  it('shows the provisioning state, with a retry, while the account is being created', async () => {
    getBillingPlan.mockResolvedValue({ provisioning: true });
    renderTab();

    expect(await screen.findByTestId('billing-provisioning')).toBeTruthy();
    expect(screen.queryByTestId('billing-plan-editor')).toBeNull();
  });

  it('shows a retry when the first read fails, and recovers on retry', async () => {
    getBillingPlan.mockRejectedValueOnce(new Error('down'));
    renderTab();

    const error = await screen.findByTestId('billing-plan-error');
    expect(error.getAttribute('role')).toBe('alert');
    await userEvent.click(within(error).getByRole('button'));

    await ready();
  });

  it('keeps the form when a later read fails', async () => {
    client.setQueryData(billingPlanKey('t-1'), makeBillingPlan());
    getBillingPlan.mockRejectedValue(new Error('down'));
    renderTab();

    expect(await screen.findByTestId('billing-plan-refresh-error')).toBeTruthy();
    expect(screen.getByTestId('billing-plan-editor')).toBeTruthy();
  });

  it('draws nothing and reads nothing for an exempt account', () => {
    renderTab(makeBillingSummary({ exempt: true }));

    expect(getBillingPlan).not.toHaveBeenCalled();
    expect(screen.queryByTestId('billing-plan-editor')).toBeNull();
  });

  it('moves to a re-read baseline while clean, and keeps an edit when the plan is read again over it', async () => {
    renderTab();
    await ready();
    const next = makeBillingPlan({
      current: makeBillingPlan().current.filter((item) => item.featureKey !== 'LEAD_FORM'),
    });

    act(() => client.setQueryData(billingPlanKey('t-1'), next));
    await waitFor(() => expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked());

    await toggle('LOYALTY');
    act(() => client.setQueryData(billingPlanKey('t-1'), makeBillingPlan()));
    expect(within(row('LOYALTY')).getByRole('switch')).not.toBeChecked();
  });

  it('discards a later edit back to what was committed when the plan could not be read again after a save', async () => {
    renderTab();
    await ready();
    await removeFormAndQuote();
    getBillingPlan.mockRejectedValue(new ApiError(503, 'unavailable'));
    await save();
    await waitFor(() => expect(pane()?.feedback?.variant).toBe('success'));

    await toggle('LOYALTY');
    await waitFor(() => expect(button('revert')?.disabled).toBe(false));
    await act(async () => {
      await button('revert')?.onClick?.();
    });

    // The removal was committed: it stays removed, and the edit made after it is gone.
    expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked();
    expect(within(row('LOYALTY')).getByRole('switch')).toBeChecked();
    expect(button('revert')?.disabled).toBe(true);
  });
});

describe('BillingPlanTab — previewing', () => {
  it('asks for the quote again when the catalog prices change under a kept edit', async () => {
    renderTab();
    await ready();
    await removeFormAndQuote();
    expect(previewBillingPlan).toHaveBeenCalledTimes(1);

    // The plan is read again with other prices: the quote shown was priced over the old ones.
    let answer: (value: unknown) => void = () => undefined;
    previewBillingPlan.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const base = makeBillingPlan();
    act(() =>
      client.setQueryData(billingPlanKey('t-1'), {
        ...base,
        features: base.features.map((feature) => ({
          ...feature,
          tiers: feature.tiers.map((tier) => ({
            ...tier,
            unitPriceMinor: tier.unitPriceMinor === null ? null : tier.unitPriceMinor + 100,
          })),
        })),
      }),
    );
    await waitFor(() => expect(previewBillingPlan).toHaveBeenCalledTimes(2));

    // Nothing can be saved over the old quote while the new one is out.
    expect(button('save')?.disabled).toBe(true);
    await act(async () => answer(REMOVE_FORM));
    await waitFor(() => expect(button('save')?.disabled).toBe(false));
  });

  it('asks for no quote for the saved plan, and Salvar plano waits for a change', async () => {
    renderTab();
    await ready();
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(previewBillingPlan).not.toHaveBeenCalled();
    expect(button('save')).toMatchObject({ label: 'Salvar plano', disabled: true });
    expect(button('revert')).toMatchObject({ label: 'Descartar alterações', disabled: true });
  });

  it('quotes a changed selection once, shows its changes and total, and only then enables Salvar plano', async () => {
    let answer: (value: unknown) => void = () => undefined;
    previewBillingPlan.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderTab();
    await ready();

    await toggle('LEAD_FORM');

    expect(button('save')?.disabled).toBe(true);
    expect(button('revert')).toMatchObject({ label: 'Descartar alterações', disabled: false });
    expect(pane()?.dirty).toBe(true);
    await screen.findByTestId('billing-plan-loading');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('—');

    await act(async () => answer(REMOVE_FORM));

    await waitFor(() => expect(button('save')?.disabled).toBe(false));
    expect(previewBillingPlan).toHaveBeenCalledTimes(1);
    expect(previewBillingPlan.mock.calls[0][0]).toEqual({
      items: [
        { featureKey: 'HOTSITE', tier: 'STANDARD' },
        { featureKey: 'BOOKING', tier: 'STANDARD' },
        { featureKey: 'LOYALTY', tier: 'STANDARD' },
        { featureKey: 'CHATBOT', tier: 'BASIC' },
      ],
    });
    expect(screen.getByTestId('billing-plan-change')).toHaveTextContent('Sai em 10/11/2026');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 226,00');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('antes R$ 245,00');
  });

  it('quotes the new chatbot level', async () => {
    previewBillingPlan.mockResolvedValue(
      makePlanPreview({
        newTotalMinor: 28500,
        changes: [
          {
            featureKey: 'CHATBOT',
            kind: 'TIER_CHANGE',
            fromTier: 'BASIC',
            toTier: 'PLUS',
            effectiveFrom: '2026-11-10',
          },
        ],
      }),
    );
    renderTab();
    await ready();

    await userEvent.click(within(row('CHATBOT')).getByRole('radio', { name: /Plus/ }));

    await waitFor(() => expect(button('save')?.disabled).toBe(false));
    expect(screen.getByTestId('billing-plan-change')).toHaveTextContent(
      'Muda de Básico para Plus em 10/11/2026',
    );
  });

  it('explains an empty selection, sends no quote and blocks the save (A5)', async () => {
    getBillingPlan.mockResolvedValue(
      makeBillingPlan({
        current: [{ featureKey: 'HOTSITE', tier: 'STANDARD', endsAt: null }],
      }),
    );
    renderTab();
    await ready();

    await toggle('HOTSITE');
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(screen.getByTestId('billing-plan-changes-empty')).toBeTruthy();
    expect(button('save')?.disabled).toBe(true);
    expect(previewBillingPlan).not.toHaveBeenCalled();
  });

  it('names the feature that cannot leave while another needs it, with no quote and no save (A1)', async () => {
    renderTab();
    await ready();

    await toggle('BOOKING');
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(screen.getByTestId('billing-plan-unmet')).toHaveTextContent(
      'Fidelidade precisa de Agendamento',
    );
    expect(button('save')?.disabled).toBe(true);
    expect(previewBillingPlan).not.toHaveBeenCalled();
  });

  it('keeps the selection and offers a retry when the quote is refused or fails', async () => {
    previewBillingPlan.mockRejectedValueOnce(new ApiError(503, 'down'));
    previewBillingPlan.mockRejectedValueOnce(new ApiError(503, 'down'));
    renderTab();
    await ready();

    await toggle('LEAD_FORM');

    const error = await screen.findByTestId('billing-plan-preview-error', undefined, {
      timeout: 3000,
    });
    expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked();
    expect(button('save')?.disabled).toBe(true);

    previewBillingPlan.mockResolvedValue(REMOVE_FORM);
    await userEvent.click(within(error).getByRole('button'));
    await waitFor(() => expect(button('save')?.disabled).toBe(false));
  });

  it('a quote the server refuses shows the page message and is not retried', async () => {
    previewBillingPlan.mockRejectedValue(
      new ApiError(422, 'x', { code: BillingErrorCode.NO_PRICE_FOR_COUNTRY }),
    );
    renderTab();
    await ready();

    await toggle('LEAD_FORM');

    const refusal = await screen.findByTestId('billing-plan-preview-error');
    expect(refusal).toHaveTextContent(
      'Uma das opções selecionadas não está disponível para o seu país no momento.',
    );
    expect(within(refusal).queryByRole('button')).toBeNull();
    expect(previewBillingPlan).toHaveBeenCalledTimes(1);
    expect(button('save')?.disabled).toBe(true);
  });

  it('disables Descartar alterações while a save is pending', async () => {
    saveBillingPlan.mockReturnValue(new Promise(() => undefined));
    renderTab();
    await ready();
    await removeFormAndQuote();
    expect(button('revert')?.disabled).toBe(false);

    act(() => void button('save')?.onClick?.());

    await waitFor(() => expect(saveBillingPlan).toHaveBeenCalledOnce());
    await waitFor(() => expect(button('revert')?.disabled).toBe(true));
  });

  it('lists no Descartar alterações while loading, after a failed read or while provisioning', async () => {
    const registered = (): readonly string[] =>
      onActionChange.mock.calls.flatMap(([action]) =>
        action ? action.buttons.map((candidate) => candidate.key) : [],
      );

    getBillingPlan.mockReturnValue(new Promise(() => undefined));
    const loading = renderTab();
    expect(screen.getByTestId('billing-plan-skeleton')).toBeTruthy();
    expect(registered()).not.toContain('revert');
    loading.unmount();

    // Each state needs its own cache: a read still pending in the shared one would be reused.
    client = makeTestQueryClient();
    getBillingPlan.mockRejectedValue(new Error('down'));
    const failed = renderTab();
    await screen.findByTestId('billing-plan-error');
    expect(registered()).not.toContain('revert');
    failed.unmount();

    client = makeTestQueryClient();
    getBillingPlan.mockResolvedValue({ provisioning: true });
    renderTab();
    await screen.findByTestId('billing-provisioning');
    expect(registered()).not.toContain('revert');
  });

  it('Descartar alterações returns to the saved plan and clears the dirty state', async () => {
    renderTab();
    await ready();
    await removeFormAndQuote();

    act(() => button('revert')?.onClick?.());

    expect(within(row('LEAD_FORM')).getByRole('switch')).toBeChecked();
    expect(pane()?.dirty).toBe(false);
    expect(button('revert')?.disabled).toBe(true);
  });
});

describe('BillingPlanTab — saving', () => {
  it('sends the selection, says when it applies and the new total, and ends clean', async () => {
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    expect(saveBillingPlan).toHaveBeenCalledOnce();
    expect(
      saveBillingPlan.mock.calls[0][0].items.map((item: { featureKey: string }) => item.featureKey),
    ).toEqual(['HOTSITE', 'BOOKING', 'LOYALTY', 'CHATBOT']);
    await waitFor(() => expect(pane()?.feedback?.variant).toBe('success'));
    expect(pane()?.feedback).toMatchObject({
      title: 'Plano atualizado',
      body: 'Formulário de contato: Sai em 10/11/2026. Novo total: R$ 226,00 por mês.',
    });
    expect(pane()?.feedback?.hint).toBeUndefined();
    expect(pane()?.dirty).toBe(false);
    expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked();
  });

  it('re-reads the plan, the summary and the charges after a save, never patching the summary', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() => {
      const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
      expect(keys).toEqual(
        expect.arrayContaining([
          JSON.stringify(['billing', 'plan', 't-1']),
          JSON.stringify(['billing', 'summary', 't-1']),
          JSON.stringify(['billing', 'charges', 't-1']),
        ]),
      );
    });
  });

  it('keeps the submitted rows and the committed total when the plan cannot be read again after a save', async () => {
    renderTab();
    await ready();
    const oldTotal = screen.getByTestId('billing-plan-total').textContent;
    await removeFormAndQuote();
    getBillingPlan.mockRejectedValue(new ApiError(503, 'unavailable'));

    await save();

    await waitFor(() => expect(pane()?.feedback?.variant).toBe('success'));
    // Neither the old rows nor the old plan total come back: the save committed R$ 226,00.
    expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked();
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 226,00');
    expect(oldTotal).not.toContain('226,00');
  });

  it('lists every saved change with its date, then the new total, in the pane message', async () => {
    previewBillingPlan.mockResolvedValue(
      makePlanPreview({
        newTotalMinor: 26600,
        changes: [
          {
            featureKey: 'CHATBOT',
            kind: 'TIER_CHANGE',
            fromTier: 'BASIC',
            toTier: 'PLUS',
            effectiveFrom: '2026-11-10',
          },
          {
            featureKey: 'LEAD_FORM',
            kind: 'REMOVE',
            fromTier: 'STANDARD',
            toTier: null,
            effectiveFrom: '2026-11-10',
          },
        ],
      }),
    );
    saveBillingPlan.mockResolvedValue(makePlanSave({ newTotalMinor: 26600 }));
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() =>
      expect(pane()?.feedback?.body).toBe(
        'Chatbot: Muda de Básico para Plus em 10/11/2026. ' +
          'Formulário de contato: Sai em 10/11/2026. Novo total: R$ 266,00 por mês.',
      ),
    );
  });

  it('points to the Resumo only when a charge was re-issued, and carries no way to pay in the pane', async () => {
    saveBillingPlan.mockResolvedValue(
      makePlanSave({
        newTotalMinor: 22600,
        openCharge: { ...makeOpenCharge(), hasPaymentLink: true },
      }),
    );
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() =>
      expect(pane()?.feedback?.hint).toBe(
        'A cobrança em aberto foi emitida de novo com o novo valor. Pague na aba Resumo.',
      ),
    );
    expect(pane()?.buttons.map((candidate) => candidate.key)).toEqual(['save', 'revert']);
  });

  it('says the changes moved to the following period when a payment won the race at the save (A12)', async () => {
    // The quote said 10/11/2026; the committed save moved every date to the following period.
    saveBillingPlan.mockResolvedValue(
      makePlanSave({
        effectiveFrom: '2026-12-10',
        deferredBecauseNextInvoicePaid: true,
        newTotalMinor: 22600,
      }),
    );
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() => expect(pane()?.feedback?.body).toContain('Sai em 10/12/2026'));
    expect(pane()?.feedback?.body).not.toContain('10/11/2026');
    expect(pane()?.feedback?.body).toContain('A próxima fatura já foi paga');
  });

  it('keeps the selection and says nothing changed when a refusal came back with no reason', async () => {
    saveBillingPlan.mockRejectedValue(new ApiError(400, 'bad'));
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() => expect(pane()?.feedback?.variant).toBe('error'));
    expect(pane()?.feedback).toMatchObject({
      title: 'Não foi possível salvar o plano',
      body: 'Algo deu errado do nosso lado e nada foi alterado. Sua seleção foi mantida; tente novamente em instantes.',
    });
    expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked();
    expect(pane()?.dirty).toBe(true);
  });

  it.each([
    ['a lost response', new TypeError('network')],
    ['a gateway timeout', new ApiError(504, 'timeout')],
    ['a server error after the commit (the response reads run after it)', new ApiError(500, 'x')],
    [
      'a coded gateway failure (the BFF answers 503 BFF_UPSTREAM_UNAVAILABLE on a backend timeout)',
      new ApiError(503, 'x', { code: BffErrorCode.UPSTREAM_UNAVAILABLE }),
    ],
    [
      'a coded server error',
      new ApiError(500, 'x', { code: BillingErrorCode.FEATURE_HAS_DEPENDENTS }),
    ],
  ])('does not claim nothing changed when the outcome is unknown (%s)', async (_name, failure) => {
    saveBillingPlan.mockRejectedValue(failure);
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() => expect(pane()?.feedback?.variant).toBe('error'));
    expect(pane()?.feedback?.body).toBe(
      'Não conseguimos confirmar se o plano foi salvo. Sua seleção foi mantida: confira o plano em instantes ou salve de novo.',
    );
    expect(pane()?.dirty).toBe(true);
  });

  it('shows the catalog message of a refused save and keeps the selection (A9)', async () => {
    saveBillingPlan.mockRejectedValue(
      new ApiError(422, 'x', { code: BillingErrorCode.FEATURE_HAS_DEPENDENTS }),
    );
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() => expect(pane()?.feedback?.body).toContain('depende dele'));
    expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked();
  });

  it('names what blocks the removal of Agendamento beside its switch (A11, 08i)', async () => {
    saveBillingPlan.mockRejectedValue(
      new ApiError(409, 'x', {
        code: BillingErrorCode.FEATURE_IN_USE,
        params: { bookings: 3, recurringSchedules: 1, effectiveFrom: '2026-11-10' },
        blockers: [{ category: 'BOOKING', id: 'b-1', date: '2026-11-12' }],
      }),
    );
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    const notice = await within(row('BOOKING')).findByTestId('billing-plan-in-use');
    expect(notice).toHaveTextContent('3 agendamento(s) e 1 recorrência(s) a partir de 10/11/2026');
    expect(notice).toHaveTextContent('Agendamento até 12/11/2026');
    expect(pane()?.feedback?.body).toContain('3 agendamento(s)');
  });

  it('links a missing billing address to the Dados tab (A10)', async () => {
    saveBillingPlan.mockRejectedValue(
      new ApiError(422, 'x', { code: BillingErrorCode.ADDRESS_REQUIRED }),
    );
    renderTab();
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() => expect(button('identity')).toBeDefined());
    expect(button('identity')?.label).toBe('Ir para Dados de cobrança');
    act(() => button('identity')?.onClick?.());
    expect(onSelectTab).toHaveBeenCalledWith('details');
  });

  it('clears the message about the last attempt once the selection changes again', async () => {
    saveBillingPlan.mockRejectedValue(new ApiError(500, 'boom'));
    renderTab();
    await ready();
    await removeFormAndQuote();
    await save();
    await waitFor(() => expect(pane()?.feedback).not.toBeNull());

    await toggle('LOYALTY');

    expect(pane()?.feedback).toBeNull();
  });
});

describe('BillingPlanTab — the trial', () => {
  const TRIAL = makeBillingPlan({ trial: { active: true, planConfirmed: false } });
  const TRIAL_SUMMARY = makeBillingSummary({
    status: 'TRIALING',
    planConfirmationRequired: true,
    planConfirmationFallbackAt: '2026-11-01',
  });

  it('asks to confirm the plan, says what happens if nothing is done, and labels the action Confirmar plano', async () => {
    getBillingPlan.mockResolvedValue(TRIAL);
    renderTab(TRIAL_SUMMARY);
    await ready();

    expect(screen.getByTestId('billing-plan-confirm-prompt')).toHaveTextContent(
      'Se você não confirmar até 01/11/2026',
    );
    expect(button('save')).toMatchObject({ label: 'Confirmar plano', disabled: false });
  });

  it('confirms the untouched default with one PUT and no quote, and never calls the confirm endpoint', async () => {
    getBillingPlan.mockResolvedValue(TRIAL);
    saveBillingPlan.mockResolvedValue(
      makePlanSave({ planConfirmedAt: '2026-10-20T12:00:00.000Z', newTotalMinor: 24500 }),
    );
    renderTab(TRIAL_SUMMARY);
    await ready();

    await save();

    expect(previewBillingPlan).not.toHaveBeenCalled();
    expect(saveBillingPlan).toHaveBeenCalledOnce();
    expect(saveBillingPlan.mock.calls[0][0].items).toHaveLength(5);
    await waitFor(() => expect(pane()?.feedback?.title).toBe('Plano confirmado'));
    expect(pane()?.feedback?.body).toContain('A primeira cobrança será gerada com esta seleção');
  });

  it('uses Salvar plano, disabled until a change, once the trial plan is confirmed', async () => {
    getBillingPlan.mockResolvedValue(
      makeBillingPlan({ trial: { active: true, planConfirmed: true } }),
    );
    renderTab(TRIAL_SUMMARY);
    await ready();

    expect(screen.queryByTestId('billing-plan-confirm-prompt')).toBeNull();
    expect(button('save')).toMatchObject({ label: 'Salvar plano', disabled: true });
  });
});

describe('BillingPlanTab — states', () => {
  it.each([
    ['PAST_DUE', 'Pagamento em atraso — plano em modo leitura', 'Pague a cobrança em aberto'],
    ['OPERATOR_SUSPENDED', 'Plano em modo leitura', 'A suspensão foi feita pela Ikaro'],
    ['CANCEL_SCHEDULED', 'Plano em modo leitura', 'Cancelamento agendado'],
    ['EXEMPT', 'Plano em modo leitura', null],
  ] as const)(
    'is read-only for %s: its notice, disabled controls and no save button',
    async (reason, title, body) => {
      getBillingPlan.mockResolvedValue(makeBillingPlan({ readOnly: { reason } }));
      renderTab();
      await ready();

      const notice = screen.getByTestId('billing-plan-read-only');
      expect(notice).toHaveTextContent(title);
      if (body !== null) expect(notice).toHaveTextContent(body);
      for (const node of screen.getAllByRole('switch')) expect(node).toBeDisabled();
      for (const node of screen.getAllByRole('radio')) expect(node).toBeDisabled();
      expect(pane()).toBeNull();
    },
  );

  it('is read-only while the payment waits for confirmation (01i)', async () => {
    renderTab(makeBillingSummary({ paymentConfirmationPending: true }));
    await ready();

    expect(screen.getByTestId('billing-plan-payment-pending')).toHaveTextContent(
      'Plano bloqueado por enquanto',
    );
    for (const node of screen.getAllByRole('switch')) expect(node).toBeDisabled();
    expect(pane()).toBeNull();
  });

  it('keeps reporting a draft made before the plan locked for payment confirmation, with no buttons', async () => {
    previewBillingPlan.mockReturnValue(new Promise(() => undefined));
    const { rerender } = renderTab();
    await ready();
    await toggle('LEAD_FORM');
    expect(pane()?.dirty).toBe(true);

    rerender(
      <BillingPlanTab
        summary={makeBillingSummary({ paymentConfirmationPending: true })}
        enabled
        onActionChange={onActionChange}
        onSelectTab={onSelectTab}
      />,
    );

    await waitFor(() => expect(pane()).toEqual({ buttons: [], feedback: null, dirty: true }));
  });

  it.each(['TRIALING', 'ACTIVE', 'PAST_DUE'] as const)(
    'does not talk about reactivating the account while the payment is confirmed for a %s tenant',
    async (status) => {
      renderTab(makeBillingSummary({ status, paymentConfirmationPending: true }));
      await ready();

      const notice = screen.getByTestId('billing-plan-payment-pending');
      expect(notice).toHaveTextContent('Estamos confirmando o seu pagamento. Quando terminar');
      expect(notice).not.toHaveTextContent('reativar');
    },
  );

  it('says the payment reactivates the account only while it is suspended (01i)', async () => {
    renderTab(makeBillingSummary({ status: 'SUSPENDED', paymentConfirmationPending: true }));
    await ready();

    expect(screen.getByTestId('billing-plan-payment-pending')).toHaveTextContent(
      'Estamos confirmando o seu pagamento para reativar a conta.',
    );
  });

  it.each(['NON_PAYMENT', 'PAYMENT_REVERSED', 'CANCELED'] as const)(
    'is editable for a suspension by %s: the plan applies from the payment and the quote is the recovery total',
    async (suspensionReason) => {
      getBillingPlan.mockResolvedValue(makeBillingPlan());
      previewBillingPlan.mockResolvedValue(
        makePlanPreview({
          newTotalMinor: 22600,
          effectiveFrom: null,
          changes: [
            {
              featureKey: 'LEAD_FORM',
              kind: 'REMOVE',
              fromTier: 'STANDARD',
              toTier: null,
              effectiveFrom: null,
            },
          ],
        }),
      );
      saveBillingPlan.mockResolvedValue(
        makePlanSave({ effectiveFrom: null, newTotalMinor: 22600, openCharge: null }),
      );
      renderTab(makeBillingSummary({ status: 'SUSPENDED', suspensionReason }));
      await ready();

      expect(screen.getByTestId('billing-plan-payment-suspended')).toHaveTextContent(
        'Escolha o plano antes de pagar',
      );
      await removeFormAndQuote();
      expect(screen.getByTestId('billing-plan-change')).toHaveTextContent(
        'Fica fora do plano reativado',
      );
      expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 226,00');

      await save();

      await waitFor(() => expect(pane()?.feedback?.variant).toBe('success'));
      expect(pane()?.feedback?.body).toBe(
        'Formulário de contato: Fica fora do plano reativado. Novo total: R$ 226,00 por mês.',
      );
      // No charge is open after a save of a cancelled account, so there is nothing to pay.
      expect(pane()?.feedback?.hint).toBeUndefined();
    },
  );

  it('says when the changes start when the recovery charge was paid during the save of a suspension (A14)', async () => {
    // The quote had no date ("with the payment"); the committed save reactivated the paid plan and
    // moved the edited selection to the following period.
    getBillingPlan.mockResolvedValue(makeBillingPlan());
    previewBillingPlan.mockResolvedValue(
      makePlanPreview({
        newTotalMinor: 22600,
        effectiveFrom: null,
        changes: [
          {
            featureKey: 'LEAD_FORM',
            kind: 'REMOVE',
            fromTier: 'STANDARD',
            toTier: null,
            effectiveFrom: null,
          },
        ],
      }),
    );
    saveBillingPlan.mockResolvedValue(
      makePlanSave({
        effectiveFrom: '2026-12-10',
        deferredBecauseNextInvoicePaid: true,
        newTotalMinor: 22600,
        openCharge: null,
      }),
    );
    renderTab(makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'NON_PAYMENT' }));
    await ready();
    await removeFormAndQuote();

    await save();

    await waitFor(() => expect(pane()?.feedback?.variant).toBe('success'));
    expect(pane()?.feedback?.body).toContain('Sai em 10/12/2026');
    expect(pane()?.feedback?.body).not.toContain('Fica fora do plano reativado');
    expect(pane()?.feedback?.body).toContain('A próxima fatura já foi paga');
  });

  it('names the chatbot level in force beside the one scheduled to take over (08g)', async () => {
    getBillingPlan.mockResolvedValue(
      makeBillingPlan({
        scheduled: [{ featureKey: 'CHATBOT', tier: 'PLUS', startsAt: '2026-11-10' }],
      }),
    );
    renderTab();
    await ready();

    expect(within(row('CHATBOT')).getByTestId('billing-plan-scheduled-note')).toHaveTextContent(
      'Hoje: Básico. Passa para Plus em 10/11/2026',
    );
    expect(within(row('CHATBOT')).getByRole('radio', { name: /Plus/ })).toBeChecked();
  });

  it('shows what is already scheduled, beside the rows, and lets it be replaced (08g)', async () => {
    const base = makeBillingPlan();
    getBillingPlan.mockResolvedValue(
      makeBillingPlan({
        current: base.current.map((item) =>
          item.featureKey === 'LEAD_FORM' ? { ...item, endsAt: '2026-11-10' } : item,
        ),
        scheduled: [{ featureKey: 'LEAD_FORM', tier: null, startsAt: '2026-11-10' }],
      }),
    );
    renderTab();
    await ready();

    expect(screen.getByTestId('billing-plan-scheduled')).toHaveTextContent(
      'A seleção salva passa a valer em 10/11/2026; até lá, você pode substituí-la.',
    );
    expect(within(row('LEAD_FORM')).getByTestId('billing-plan-scheduled-note')).toHaveTextContent(
      'Sai em 10/11/2026',
    );
    expect(within(row('LEAD_FORM')).getByRole('switch')).not.toBeChecked();
    expect(screen.getByText(/antes de sua cobrança ser paga/)).toBeTruthy();

    await toggle('LEAD_FORM');
    expect(within(row('LEAD_FORM')).getByRole('switch')).toBeChecked();
    expect(pane()?.dirty).toBe(true);
  });

  it('shows the dated list-price change of a feature (01k)', async () => {
    const base = makeBillingPlan();
    getBillingPlan.mockResolvedValue(
      makeBillingPlan({
        features: base.features.map((feature) =>
          feature.featureKey === 'CHATBOT'
            ? {
                ...feature,
                tiers: feature.tiers.map((tier) =>
                  tier.tier === 'BASIC'
                    ? { ...tier, upcoming: { amountMinor: 4900, effectiveFrom: '2026-12-10' } }
                    : tier,
                ),
              }
            : feature,
        ),
      }),
    );
    renderTab();
    await ready();

    expect(screen.getByTestId('billing-plan-upcoming')).toHaveTextContent(
      'Novo valor a partir de 10/12/2026: R$ 49,00 por mês',
    );
  });
});

describe('BillingPlanTab — language and accessibility', () => {
  it('draws the English copy for an English locale', async () => {
    renderTab(makeBillingSummary(), { locale: 'en' });
    await ready();

    expect(screen.getByTestId('billing-plan-changes')).toHaveTextContent('No changes');
    expect(button('save')?.label).toBe('Save plan');
    expect(within(row('HOTSITE')).getByTestId('billing-plan-price')).toHaveTextContent('$');
  });

  it('gives every switch and tier choice an accessible name and has no violations', async () => {
    const { container } = renderTab();
    await ready();

    for (const node of screen.getAllByRole('switch')) expect(node).toHaveAccessibleName();
    for (const node of screen.getAllByRole('radio')) expect(node).toHaveAccessibleName();
    expect(await axe(container)).toHaveNoViolations();
  });
});
