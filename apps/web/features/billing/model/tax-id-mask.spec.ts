import { describe, expect, it } from 'vitest';
import { normalizeTaxId } from './identity-form';
import { maskTaxId } from './tax-id-mask';

describe('maskTaxId', () => {
  it.each([
    ['1', '1'],
    ['123', '123'],
    ['1234', '123.4'],
    ['123456789', '123.456.789'],
    ['1234567890', '123.456.789-0'],
    ['12345678909', '123.456.789-09'],
  ])('draws up to eleven digits as a CPF (%s)', (typed, expected) => {
    expect(maskTaxId(typed)).toBe(expected);
  });

  it('switches to the CNPJ mask from the 12th character', () => {
    expect(maskTaxId('123456789012')).toBe('12.345.678/9012');
    expect(maskTaxId('12345678000190')).toBe('12.345.678/0001-90');
  });

  it('switches to the CNPJ mask as soon as a letter is typed and keeps the letters', () => {
    expect(maskTaxId('12abc3')).toBe('12.ABC.3');
    expect(maskTaxId('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
  });

  it('drops the punctuation and spaces typed or pasted, and re-masks', () => {
    expect(maskTaxId('123.456.789-09')).toBe('123.456.789-09');
    expect(maskTaxId(' 12.345.678/0001-90 ')).toBe('12.345.678/0001-90');
    expect(maskTaxId('12 345 678 0001 90')).toBe('12.345.678/0001-90');
  });

  it('caps the value at 14 characters', () => {
    expect(maskTaxId('12345678000190999')).toBe('12.345.678/0001-90');
  });

  it('keeps an empty value empty', () => {
    expect(maskTaxId('')).toBe('');
    expect(maskTaxId('...-/')).toBe('');
  });

  it('is stable: masking the masked text changes nothing', () => {
    for (const typed of ['12345', '123456789012', '12ABC34501DE35']) {
      const once = maskTaxId(typed);
      expect(maskTaxId(once)).toBe(once);
    }
  });

  it('normalises back to what was typed, so the request carries no punctuation', () => {
    expect(normalizeTaxId(maskTaxId('12.345.678/0001-90'))).toBe('12345678000190');
    expect(normalizeTaxId(maskTaxId('12abc34501de35'))).toBe('12ABC34501DE35');
  });
});
