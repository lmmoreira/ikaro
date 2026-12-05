import { describe, expect, it } from 'vitest';
import { BillingErrorCode } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { describePlanFailure, isRetryablePlanFailure } from './plan-errors';

const day = (iso: string): string => iso.split('-').reverse().join('/');

function refused(
  status: number,
  code: string,
  params?: Record<string, string | number>,
  extra: Record<string, unknown> = {},
) {
  return new ApiError(status, 'x', { code, ...(params ? { params } : {}), ...extra });
}

describe('describePlanFailure', () => {
  it.each([
    [BillingErrorCode.FEATURE_DEPENDENCY_UNMET, 'precisa de outro recurso'],
    [BillingErrorCode.FEATURE_HAS_DEPENDENTS, 'outro recurso do seu plano depende dele'],
    [BillingErrorCode.PLAN_EMPTY, 'pelo menos um recurso'],
    [BillingErrorCode.NO_PRICE_FOR_COUNTRY, 'não está disponível para o seu país'],
    [BillingErrorCode.PLAN_CHANGE_NOT_ALLOWED, 'Não é possível alterar o plano agora'],
    [BillingErrorCode.PLAN_ALREADY_CONFIRMED, 'já foi confirmado'],
    [BillingErrorCode.ADDRESS_REQUIRED, 'endereço de cobrança'],
  ])('maps %s to its catalog message', (code, text) => {
    const failure = describePlanFailure(refused(422, code), 'pt-BR', day);

    expect(failure.code).toBe(code);
    expect(failure.message).toContain(text);
  });

  it('flags the missing billing address so the pane can link to the Dados tab', () => {
    const failure = describePlanFailure(
      refused(422, BillingErrorCode.ADDRESS_REQUIRED),
      'pt-BR',
      day,
    );

    expect(failure.addressRequired).toBe(true);
    expect(
      describePlanFailure(refused(422, BillingErrorCode.PLAN_EMPTY), 'pt-BR', day).addressRequired,
    ).toBe(false);
  });

  it('renders the counts and the date of a removal blocked by live commitments', () => {
    const failure = describePlanFailure(
      refused(409, BillingErrorCode.FEATURE_IN_USE, {
        bookings: 3,
        recurringSchedules: 1,
        effectiveFrom: '2026-11-10',
      }),
      'pt-BR',
      day,
    );

    expect(failure.message).toContain('3 agendamento(s) e 1 recorrência(s) a partir de 10/11/2026');
    expect(failure.inUse).toEqual({
      bookings: 3,
      recurringSchedules: 1,
      effectiveFrom: '2026-11-10',
      blockers: [],
    });
  });

  it('carries the blockers that ride beside the params of a removal refused for live commitments', () => {
    const blockers = [
      { category: 'BOOKING', id: 'b-1', date: '2026-11-12' },
      { category: 'RECURRING_SCHEDULE', id: 'r-1', date: '2026-12-01' },
    ];
    const failure = describePlanFailure(
      refused(
        409,
        BillingErrorCode.FEATURE_IN_USE,
        { bookings: 1, recurringSchedules: 1, effectiveFrom: '2026-11-10' },
        { blockers },
      ),
      'pt-BR',
      day,
    );

    expect(failure.inUse?.blockers).toEqual(blockers);
  });

  it('has no message for a failure without a problem code, so the caller says the generic one', () => {
    const failure = describePlanFailure(new ApiError(500, 'boom'), 'pt-BR', day);

    expect(failure).toEqual({
      code: undefined,
      message: null,
      addressRequired: false,
      inUse: null,
    });
  });

  it('speaks the locale of the page', () => {
    const failure = describePlanFailure(refused(422, BillingErrorCode.PLAN_EMPTY), 'en', day);

    expect(failure.message).toMatch(/at least one/i);
  });
});

describe('isRetryablePlanFailure', () => {
  it('retries what never reached a verdict and not what the server refused', () => {
    expect(isRetryablePlanFailure(new ApiError(0, 'network'))).toBe(true);
    expect(isRetryablePlanFailure(new ApiError(503, 'down'))).toBe(true);
    expect(isRetryablePlanFailure(new ApiError(422, 'refused'))).toBe(false);
    expect(isRetryablePlanFailure(new Error('x'))).toBe(true);
  });
});
