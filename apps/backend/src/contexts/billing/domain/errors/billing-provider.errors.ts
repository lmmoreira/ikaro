import { GenericErrorCode } from '@ikaro/types/protocol/errors';
import type { DomainErrorShape } from '../../../../shared/domain/domain-error-shape';
import { BillingDomainError } from './billing-domain.error';

/** The provider refused to cancel because the charge was just paid; the payment wins. */
export class ChargeAlreadyPaidError extends BillingDomainError {
  constructor(readonly providerChargeId: string) {
    super(`Charge ${providerChargeId} is already paid and cannot be cancelled`);
    this.name = 'ChargeAlreadyPaidError';
  }
}

/** No adapter serves this merchant profile key yet (a sandbox, live or non-BRL key), or the adapter lacks the operation. */
export class ProviderNotSupportedError extends BillingDomainError {
  constructor(readonly subject: string) {
    super(`No billing provider supports ${subject}`);
    this.name = 'ProviderNotSupportedError';
  }
}

/** The inbound webhook body cannot be read as a provider event (not JSON, or a required field is missing). */
export class InvalidProviderWebhookError extends BillingDomainError {
  constructor(reason: string) {
    super(`Invalid provider webhook: ${reason}`);
    this.name = 'InvalidProviderWebhookError';
  }
}

/** A merchant profile key used in an environment it must never run in (fake in production, live elsewhere). */
export class MerchantProfileKeyNotAllowedError extends BillingDomainError {
  constructor(
    readonly merchantProfileKey: string,
    readonly appEnv: string,
  ) {
    super(`Merchant profile key ${merchantProfileKey} is not allowed when APP_ENV=${appEnv}`);
    this.name = 'MerchantProfileKeyNotAllowedError';
  }
}

/**
 * A provider API key whose mode does not match `APP_ENV` (a test key in production, a live key
 * anywhere else) or whose shape is not a key at all. It carries the provider, what kind of key it
 * looked like (`TEST`, `LIVE` or `UNRECOGNIZED`) and the environment, never any part of the key: the
 * message reaches the logs of a revision that failed to start.
 */
export class ProviderApiKeyNotAllowedError extends BillingDomainError {
  constructor(
    readonly provider: string,
    readonly keyKind: string,
    readonly appEnv: string,
  ) {
    super(`${provider} API key of kind ${keyKind} is not allowed when APP_ENV=${appEnv}`);
    this.name = 'ProviderApiKeyNotAllowedError';
  }
}

export type ProviderRequestFailure =
  | 'UNAVAILABLE'
  | 'LINK_EXPIRED'
  | 'INVALID_LOCATION'
  | 'INVALID_AMOUNT'
  | 'INVALID_CURRENCY'
  | 'INVALID_DUE_DATE'
  | 'INVALID_REFERENCE'
  | 'TAX_ID_REQUIRED'
  | 'EMAIL_REQUIRED'
  | 'NOT_CANCELLABLE'
  | 'NOT_FOUND';

/** A call to the provider failed: it was unreachable (5xx), the link expired, the charge input (location, amount, currency, due date, reference) or the customer tax id or email is missing or invalid, a refunded charge cannot be cancelled, or the id is unknown. */
export class ProviderRequestError extends BillingDomainError {
  constructor(readonly reason: ProviderRequestFailure) {
    super(`The billing provider request failed: ${reason}`);
    this.name = 'ProviderRequestError';
  }
}

/**
 * The fake cannot play a scenario control against a charge in its current state (a payment for a
 * charge that is not open, a refund for one that is not paid). Dev `simulate` only; the fake is the
 * one adapter that is asked to misbehave on purpose, so a state it refuses is the caller's request
 * not applying, never a defect.
 */
export class FakeScenarioNotApplicableError extends BillingDomainError implements DomainErrorShape {
  readonly code = GenericErrorCode.VALUE_INVALID;

  constructor(message: string) {
    super(message);
    this.name = 'FakeScenarioNotApplicableError';
  }
}
