// Amounts in the billing API are integer minor units (`*Minor`) of an ISO currency; `formatMoney`
// takes major units. The digits come from the currency itself (BRL and USD have 2, JPY 0), never a
// hard-coded `/ 100`.
export function minorUnitDigits(currency: string): number {
  const { maximumFractionDigits } = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).resolvedOptions();
  // A currency format always has its digits; failing here beats scaling money by a guessed factor.
  if (maximumFractionDigits === undefined) {
    throw new Error(`No minor-unit digits for currency ${currency}`);
  }
  return maximumFractionDigits;
}

export function minorToMajor(amountMinor: number, currency: string): number {
  return amountMinor / 10 ** minorUnitDigits(currency);
}
