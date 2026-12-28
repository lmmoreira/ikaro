import { DateTime } from 'luxon';
import type { CreateProviderChargeInput } from '../../application/ports/billing-provider.port';
import {
  FakeScenarioNotApplicableError,
  ProviderRequestError,
} from '../../domain/errors/billing-provider.errors';
import type { FakeCharge } from './fake-billing.types';

const MINIMUM_CHARGE_MINOR = 500;
const MAX_EXTERNAL_REFERENCE_LENGTH = 100;

function hasPositiveIntegerLines(lines: CreateProviderChargeInput['lines']): boolean {
  return lines.every((line) => Number.isInteger(line.amountMinor) && line.amountMinor > 0);
}

function assertValidAmount(lines: CreateProviderChargeInput['lines']): void {
  const total = lines.reduce((sum, line) => sum + line.amountMinor, 0);
  if (!hasPositiveIntegerLines(lines) || total < MINIMUM_CHARGE_MINOR) {
    throw new ProviderRequestError('INVALID_AMOUNT');
  }
}

/** The port's own contract: our charge id, at most 100 characters (`CreateProviderChargeInput.externalReference`). */
function assertValidReference(reference: string): void {
  if (reference === '' || reference.length > MAX_EXTERNAL_REFERENCE_LENGTH) {
    throw new ProviderRequestError('INVALID_REFERENCE');
  }
}

function assertValidDueDate(dueDate: string, today: string): void {
  const isCalendarDay = DateTime.fromFormat(dueDate, 'yyyy-MM-dd', { zone: 'utc' }).isValid;
  if (!isCalendarDay || dueDate < today) throw new ProviderRequestError('INVALID_DUE_DATE');
}

/**
 * The checks Asaas makes when a charge is created (docs/ASAAS_PROVIDER.md § 2): the customer's tax
 * id, the external reference length, BRL only, the R$ 5 minimum and a due date that is a real
 * calendar day not before `today` (the São Paulo day). They apply to a new charge only; a retry of
 * an existing reference is returned as it is.
 */
export function assertValidNewCharge(
  input: CreateProviderChargeInput,
  customerTaxId: string | null | undefined,
  today: string,
): void {
  if (!customerTaxId) throw new ProviderRequestError('TAX_ID_REQUIRED');
  assertValidReference(input.externalReference);
  if (input.currency !== 'BRL') throw new ProviderRequestError('INVALID_CURRENCY');
  if (!/^[A-Z]{2}$/.test(input.customerLocation.countryCode)) {
    throw new ProviderRequestError('INVALID_LOCATION');
  }
  assertValidAmount(input.lines);
  assertValidDueDate(input.dueDate, today);
}

/**
 * What the USD fake refuses: only what the port itself promises. No R$ 5 minimum, no past-due rule
 * and no location check: those are Asaas's, and what Stripe does about them is unobserved until
 * M28-S05 (docs/STRIPE_PROVIDER.md § 1 (item 13) shows it validates no address without tax). A zero
 * total is refused because Stripe finalises it straight to `paid` (§ 1 (item 15)): a free line set
 * is never a charge.
 */
export function assertValidNewUsdCharge(input: CreateProviderChargeInput): void {
  assertValidReference(input.externalReference);
  if (input.currency !== 'USD') throw new ProviderRequestError('INVALID_CURRENCY');
  const total = input.lines.reduce((sum, line) => sum + line.amountMinor, 0);
  if (!hasPositiveIntegerLines(input.lines) || total <= 0) {
    throw new ProviderRequestError('INVALID_AMOUNT');
  }
}

/** A scenario control the charge's current state does not allow (a refund of an unpaid charge). */
export function assertChargeState(
  charge: FakeCharge,
  allowed: FakeCharge['state'][],
  action: string,
): void {
  if (!allowed.includes(charge.state)) {
    throw new FakeScenarioNotApplicableError(
      `The fake cannot ${action} charge ${charge.id} while it is ${charge.state}`,
    );
  }
}
