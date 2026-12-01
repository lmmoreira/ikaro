import { describe, expect, it } from 'vitest';
import { formatMoney } from './format-money';
import { minorToMajor, minorUnitDigits } from './minor-units';

describe('minorUnitDigits', () => {
  it.each([
    ['BRL', 2],
    ['USD', 2],
    ['JPY', 0],
  ])('%s has %i digits', (currency, digits) => {
    expect(minorUnitDigits(currency)).toBe(digits);
  });
});

describe('minorToMajor', () => {
  it('converts the cents of a two-digit currency', () => {
    expect(minorToMajor(24500, 'BRL')).toBe(245);
    expect(minorToMajor(4905, 'USD')).toBe(49.05);
  });

  it('leaves a zero-digit currency unchanged', () => {
    expect(minorToMajor(500, 'JPY')).toBe(500);
  });

  it('feeds formatMoney the major amount', () => {
    expect(formatMoney(minorToMajor(24500, 'BRL'), 'pt-BR', 'BRL')).toBe('R$ 245,00');
  });
});
