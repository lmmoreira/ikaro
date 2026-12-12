import { BillingErrorCode } from '@ikaro/types/protocol/errors';
import type { DomainErrorShape } from '../../../../shared/domain/domain-error-shape';
import { BillingDomainError } from './billing-domain.error';

// The operator's price changes (M26-S38, UC-112): the refusals of the three price routes, one wire
// code each (`docs/ERROR_CATALOG.md`, the `BILLING_*` entry).

/**
 * An operator price change with less notice than the Terms promise (`422`, M26-S38, UC-112 A4):
 * `minNoticeDays` is what the change needed (40 for an increase, 1 for a decrease).
 */
export class PriceNoticeTooShortError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PRICE_NOTICE_TOO_SHORT;

  constructor(readonly minNoticeDays: number) {
    super(`A price change needs at least ${minNoticeDays} day(s) of notice before it takes effect`);
    this.name = 'PriceNoticeTooShortError';
  }
}

/** The operator's price change would not alter any price (`422`, UC-112 A7). */
export class PriceUnchangedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PRICE_UNCHANGED;

  constructor(message = 'The price change would not alter any price') {
    super(message);
    this.name = 'PriceUnchangedError';
  }
}

/** A price whose currency is not the one of its country (`422`, UC-112 A1). */
export class PriceCurrencyMismatchError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PRICE_CURRENCY_MISMATCH;

  constructor(message: string) {
    super(message);
    this.name = 'PriceCurrencyMismatchError';
  }
}

/** A price for a cycle that is not sold yet: only `MONTHLY` exists until slice H (`422`, UC-112 A3). */
export class PriceCycleNotAvailableError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.CYCLE_NOT_AVAILABLE;

  constructor(cycle: string) {
    super(`The ${cycle} cycle is not available yet`);
    this.name = 'PriceCycleNotAvailableError';
  }
}

/** The prices in force moved between the dry run and the apply (`409`, UC-112 A8). */
export class PriceBatchChangedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PRICE_BATCH_CHANGED;

  constructor() {
    super('The prices changed since the preview; run the preview again before applying');
    this.name = 'PriceBatchChangedError';
  }
}

/** A create for a price that already exists, or a concurrent duplicate create (`409`, UC-112 A9). */
export class PriceAlreadyExistsError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PRICE_ALREADY_EXISTS;

  constructor() {
    super('A price already exists for this feature, country, tier and cycle');
    this.name = 'PriceAlreadyExistsError';
  }
}
