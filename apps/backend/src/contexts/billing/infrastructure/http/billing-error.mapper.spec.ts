import { HttpException, HttpStatus } from '@nestjs/common';
import {
  BillingErrorCode,
  CountryCodeErrorCode,
  PlatformErrorCode,
  SignupErrorCode,
} from '@ikaro/types';
import { CountryCodeValidationError } from '../../../../shared/value-objects/country-code.vo';
import { TaxIdValidationError } from '../../../../shared/value-objects/tax-id.vo';
import { GenericErrorCode } from '@ikaro/types/protocol/errors';
import {
  BillingAddressRequiredError,
  BillingIdentityEmailInvalidError,
  BillingIdentityTaxIdInvalidError,
  BillingProviderUnavailableError,
  BillingProvisioningError,
  BillingTenantNotFoundError,
  ChargeNotFoundError,
  ChargeNotPayableError,
  ExemptProtectedError,
  FeatureDependencyUnmetError,
  FeatureHasDependentsError,
  FeatureInUseError,
  FeaturePriceInvariantError,
  FeaturePriceNotFoundError,
  GraceNotAllowedError,
  MinorAmountValidationError,
  NoPriceForCountryError,
  PlanAlreadyConfirmedError,
  PlanChangeNotAllowedError,
  PlanEmptyError,
  SignupTermsNotAcceptedError,
  SubscriptionConcurrentModificationError,
  UnsuspendNotAllowedError,
} from '../../domain/errors/billing-domain.error';
import {
  DiscardNotAllowedError,
  PurgeInProgressError,
  PurgeNotAllowedError,
  PurgeProtectedError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import {
  PriceAlreadyExistsError,
  PriceBatchChangedError,
  PriceCurrencyMismatchError,
  PriceCycleNotAvailableError,
  PriceNoticeTooShortError,
  PriceUnchangedError,
} from '../../domain/errors/feature-price-change.errors';
import {
  AlreadyCancellingError,
  CancelNotAllowedError,
  ReactivateNotAllowedError,
} from '../../domain/errors/subscription-lifecycle.errors';
import {
  MerchantProfileKeyNotAllowedError,
  ProviderApiKeyNotAllowedError,
  ProviderNotSupportedError,
} from '../../domain/errors/billing-provider.errors';
import { ChargeAlreadyExistsError } from '../../domain/errors/charge-already-exists.error';
import { ChargeConcurrentModificationError } from '../../domain/errors/charge-concurrent-modification.error';
import { IllegalChargeTransitionError } from '../../domain/errors/illegal-charge-transition.error';
import { IllegalPurgeJobTransitionError } from '../../domain/errors/purge.errors';
import { RecoveryChargeAlreadyOpenError } from '../../domain/errors/recovery-charge-already-open.error';
import { mapBillingError } from './billing-error.mapper';

function call(err: unknown): unknown {
  try {
    mapBillingError(err);
  } catch (thrown) {
    return thrown;
  }
  throw new Error('mapBillingError should have thrown');
}

describe('mapBillingError', () => {
  it('maps a TaxIdValidationError to 422 with its signup code', () => {
    const thrown = call(
      new TaxIdValidationError('bad tax id', SignupErrorCode.TAX_ID_INVALID),
    ) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(thrown.getResponse()).toMatchObject({ code: SignupErrorCode.TAX_ID_INVALID });
  });

  it('maps SignupTermsNotAcceptedError to 422 SIGNUP_TERMS_NOT_ACCEPTED', () => {
    const thrown = call(new SignupTermsNotAcceptedError()) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(thrown.getResponse()).toMatchObject({ code: SignupErrorCode.TERMS_NOT_ACCEPTED });
  });

  it('maps BillingTenantNotFoundError to 404 with Platform TENANT_NOT_FOUND', () => {
    const thrown = call(new BillingTenantNotFoundError('t-1')) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(thrown.getResponse()).toMatchObject({ code: PlatformErrorCode.TENANT_NOT_FOUND });
  });

  it.each([
    [
      new FeatureDependencyUnmetError('LOYALTY', 'BOOKING'),
      BillingErrorCode.FEATURE_DEPENDENCY_UNMET,
    ],
    [new FeatureHasDependentsError('BOOKING', 'LOYALTY'), BillingErrorCode.FEATURE_HAS_DEPENDENTS],
    [new PlanEmptyError(), BillingErrorCode.PLAN_EMPTY],
    [new NoPriceForCountryError('CHATBOT', 'PLUS'), BillingErrorCode.NO_PRICE_FOR_COUNTRY],
  ])('maps the plan refusal %p to 422 with its code (UC-136 A1, A5, A6)', (error, code) => {
    const thrown = call(error) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(thrown.getResponse()).toMatchObject({ code });
  });

  // Paying a charge (M26-S15, UC-119): the four codes the two payment routes answer.
  it.each([
    [
      'a charge the tenant does not own',
      new ChargeNotFoundError('c-1'),
      HttpStatus.NOT_FOUND,
      BillingErrorCode.CHARGE_NOT_FOUND,
    ],
    [
      'a charge that can no longer be paid',
      new ChargeNotPayableError('c-1', 'CANCELED'),
      HttpStatus.CONFLICT,
      BillingErrorCode.CHARGE_NOT_PAYABLE,
    ],
    [
      'a charge held for the billing address',
      new BillingAddressRequiredError(),
      HttpStatus.UNPROCESSABLE_ENTITY,
      BillingErrorCode.ADDRESS_REQUIRED,
    ],
    [
      'a provider that cannot issue a link',
      new BillingProviderUnavailableError('UNAVAILABLE'),
      HttpStatus.SERVICE_UNAVAILABLE,
      BillingErrorCode.PROVIDER_UNAVAILABLE,
    ],
    [
      'a tax id the billing country refuses (UC-118 A1)',
      new BillingIdentityTaxIdInvalidError('not a valid CPF or CNPJ'),
      HttpStatus.UNPROCESSABLE_ENTITY,
      BillingErrorCode.IDENTITY_TAX_ID_INVALID,
    ],
    [
      'an invalid billing email (UC-118 A2)',
      new BillingIdentityEmailInvalidError('not an email'),
      HttpStatus.UNPROCESSABLE_ENTITY,
      BillingErrorCode.IDENTITY_EMAIL_INVALID,
    ],
    [
      'the provisioning window, with no billing account to save onto',
      new BillingProvisioningError(),
      HttpStatus.SERVICE_UNAVAILABLE,
      BillingErrorCode.PROVISIONING,
    ],
  ])('maps %s to its status and code', (_name, error, status, code) => {
    const thrown = call(error) as HttpException;
    expect(thrown.getStatus()).toBe(status);
    expect(thrown.getResponse()).toMatchObject({ code });
  });

  it('maps a merchant profile with no adapter to the same retryable 503, without naming the key', () => {
    const thrown = call(
      new ProviderNotSupportedError('merchant profile key BRL_ASAAS_SANDBOX'),
    ) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(thrown.getResponse()).toMatchObject({ code: BillingErrorCode.PROVIDER_UNAVAILABLE });
    expect(JSON.stringify(thrown.getResponse())).not.toContain('BRL_ASAAS_SANDBOX');
  });

  it('keeps a key not allowed in this environment a loud error, never a 503', () => {
    const err = new MerchantProfileKeyNotAllowedError('BRL_FAKE', 'production');
    expect(call(err)).toBe(err);
  });

  it('keeps a provider API key of the wrong mode a loud error, never a 503', () => {
    const err = new ProviderApiKeyNotAllowedError('STRIPE', 'LIVE', 'staging');
    expect(call(err)).toBe(err);
  });

  it('maps ExemptProtectedError to 403 BILLING_EXEMPT_PROTECTED (UC-111 A3)', () => {
    const thrown = call(new ExemptProtectedError('exempt')) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(thrown.getResponse()).toMatchObject({ code: BillingErrorCode.EXEMPT_PROTECTED });
  });

  it('maps GraceNotAllowedError to 409 BILLING_GRACE_NOT_ALLOWED (UC-111 A1)', () => {
    const thrown = call(new GraceNotAllowedError('not past due')) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(thrown.getResponse()).toMatchObject({ code: BillingErrorCode.GRACE_NOT_ALLOWED });
  });

  it('maps UnsuspendNotAllowedError to 409 BILLING_UNSUSPEND_NOT_ALLOWED (UC-111 A2)', () => {
    const thrown = call(new UnsuspendNotAllowedError('payment based')) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(thrown.getResponse()).toMatchObject({ code: BillingErrorCode.UNSUSPEND_NOT_ALLOWED });
  });

  it.each([
    [new AlreadyCancellingError(), BillingErrorCode.ALREADY_CANCELLING],
    [new CancelNotAllowedError('SUSPENDED'), BillingErrorCode.CANCEL_NOT_ALLOWED],
    [new CancelNotAllowedError('EXEMPT'), BillingErrorCode.CANCEL_NOT_ALLOWED],
    [new ReactivateNotAllowedError('OPERATOR_SUSPENSION'), BillingErrorCode.REACTIVATE_NOT_ALLOWED],
    [
      new ReactivateNotAllowedError('NOTHING_TO_REACTIVATE'),
      BillingErrorCode.REACTIVATE_NOT_ALLOWED,
    ],
  ])('maps %s to a 409 with its own code (UC-133, UC-134)', (err, code) => {
    const thrown = call(err) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(thrown.getResponse()).toMatchObject({ code });
  });

  it.each([
    [new PurgeInProgressError(), HttpStatus.CONFLICT, BillingErrorCode.PURGE_IN_PROGRESS],
    [new PurgeNotAllowedError(), HttpStatus.CONFLICT, BillingErrorCode.PURGE_NOT_ALLOWED],
    // Ikaro's own tenant is protected, not in conflict: 403, never the 409 of the other two.
    [new PurgeProtectedError(), HttpStatus.FORBIDDEN, BillingErrorCode.PURGE_PROTECTED],
    // UC-141: a refused discard is a state conflict; a mistyped slug is the caller's input, 400.
    [new DiscardNotAllowedError(), HttpStatus.CONFLICT, BillingErrorCode.DISCARD_NOT_ALLOWED],
    [
      new SlugConfirmationMismatchError(),
      HttpStatus.BAD_REQUEST,
      BillingErrorCode.SLUG_CONFIRMATION_MISMATCH,
    ],
  ])('maps %s to its status and code (UC-147, UC-148, M27-S01)', (err, status, code) => {
    const thrown = call(err) as HttpException;
    expect(thrown.getStatus()).toBe(status);
    expect(thrown.getResponse()).toMatchObject({ code });
  });

  it('maps a not-yet-eligible PurgeNotAllowedError to a 409 that carries the instant it becomes available (UC-147 A3)', () => {
    const availableAt = new Date('2026-12-11T12:00:00.000Z');
    const thrown = call(new PurgeNotAllowedError('too young', availableAt)) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(thrown.getResponse()).toMatchObject({
      code: BillingErrorCode.PURGE_NOT_ALLOWED,
      params: { availableAt: '2026-12-11T12:00:00.000Z' },
    });
    // No date to give: no `params` at all.
    const plain = call(new PurgeNotAllowedError()) as HttpException;
    expect(plain.getResponse()).not.toHaveProperty('params');
  });

  it('maps SubscriptionConcurrentModificationError to a retryable 409 BILLING_CONCURRENT_MODIFICATION', () => {
    const thrown = call(new SubscriptionConcurrentModificationError()) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(thrown.getResponse()).toMatchObject({ code: BillingErrorCode.CONCURRENT_MODIFICATION });
  });

  it.each([
    ['IllegalChargeTransitionError', new IllegalChargeTransitionError('PAID', 'be cancelled')],
    ['IllegalPurgeJobTransitionError', new IllegalPurgeJobTransitionError('COMPLETED', 'retry')],
    ['ChargeConcurrentModificationError', new ChargeConcurrentModificationError()],
    ['ChargeAlreadyExistsError', new ChargeAlreadyExistsError()],
    ['RecoveryChargeAlreadyOpenError', new RecoveryChargeAlreadyOpenError()],
  ])(
    'maps %s to the generic 409 BILLING_CONCURRENT_MODIFICATION (no code of its own)',
    (_n, err) => {
      const thrown = call(err) as HttpException;
      expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(thrown.getResponse()).toMatchObject({
        code: BillingErrorCode.CONCURRENT_MODIFICATION,
      });
    },
  );

  it('maps a CountryCodeValidationError to 400 (shared address branch)', () => {
    const thrown = call(
      new CountryCodeValidationError('bad', CountryCodeErrorCode.UNSUPPORTED),
    ) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.BAD_REQUEST);
  });

  it.each([
    [
      'PlanChangeNotAllowedError',
      new PlanChangeNotAllowedError('PAST_DUE'),
      'BILLING_PLAN_CHANGE_NOT_ALLOWED',
    ],
    [
      'PlanAlreadyConfirmedError',
      new PlanAlreadyConfirmedError(),
      'BILLING_PLAN_ALREADY_CONFIRMED',
    ],
  ])('maps %s to 409 with its own code (UC-136 A2, A13)', (_name, err, code) => {
    const thrown = call(err) as HttpException;
    expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(thrown.getResponse()).toMatchObject({ code });
  });

  it('maps FeatureInUseError to 409 with the counts in params and the blockers beside them', () => {
    const blockers = [{ category: 'BOOKING' as const, id: 'b-1', date: '2026-04-20' }];
    const thrown = call(
      new FeatureInUseError({
        effectiveFrom: '2026-04-01',
        bookings: 3,
        recurringSchedules: 1,
        blockers,
      }),
    ) as HttpException;

    expect(thrown.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(thrown.getResponse()).toMatchObject({
      status: 409,
      code: BillingErrorCode.FEATURE_IN_USE,
      params: { effectiveFrom: '2026-04-01', bookings: 3, recurringSchedules: 1 },
      blockers,
    });
  });

  describe('operator price changes (UC-112)', () => {
    it('maps PriceNoticeTooShortError to 422 with the minimum in params', () => {
      const thrown = call(new PriceNoticeTooShortError(40)) as HttpException;

      expect(thrown.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(thrown.getResponse()).toMatchObject({
        status: 422,
        code: BillingErrorCode.PRICE_NOTICE_TOO_SHORT,
        params: { minNoticeDays: 40 },
      });
    });

    it.each([
      [new PriceUnchangedError(), BillingErrorCode.PRICE_UNCHANGED, 422],
      [new PriceCurrencyMismatchError('USD for BR'), BillingErrorCode.PRICE_CURRENCY_MISMATCH, 422],
      [new PriceCycleNotAvailableError('ANNUAL'), BillingErrorCode.CYCLE_NOT_AVAILABLE, 422],
      [new PriceBatchChangedError(), BillingErrorCode.PRICE_BATCH_CHANGED, 409],
      [new PriceAlreadyExistsError(), BillingErrorCode.PRICE_ALREADY_EXISTS, 409],
    ])('maps %p to its own code and status', (error, code, status) => {
      const thrown = call(error) as HttpException;

      expect(thrown.getStatus()).toBe(status);
      expect(thrown.getResponse()).toMatchObject({ status, code });
    });

    it('maps the aggregate’s own refusals to 400, never a server fault', () => {
      const invariant = call(new FeaturePriceInvariantError('tier not sold')) as HttpException;
      const amount = call(new MinorAmountValidationError('negative')) as HttpException;

      expect(invariant.getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect(invariant.getResponse()).toMatchObject({ code: GenericErrorCode.VALUE_INVALID });
      expect(amount.getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect(amount.getResponse()).toMatchObject({ code: GenericErrorCode.VALUE_OUT_OF_RANGE });
    });
  });

  it('rethrows an unmapped error unchanged', () => {
    const err = new FeaturePriceNotFoundError('no price');
    expect(call(err)).toBe(err);
  });

  it('wraps a non-Error throwable', () => {
    expect(call('boom')).toEqual(new Error('Unexpected error: boom'));
  });
});
