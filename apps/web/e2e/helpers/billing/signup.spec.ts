// @tier standard
// @area billing

import { expect, test } from '@playwright/test';
import { hasValidCpfCheckDigits, uniqueSignupIdentity, uniqueValidCpf } from './signup-data';

// Unit specs of the signup test data (M26-S35): the trial rule refuses a tax id held by a never-paid
// account, so every self-signup E2E needs a CPF that is valid AND new.

test.describe('hasValidCpfCheckDigits', () => {
  test('accepts a known valid CPF', () => {
    expect(hasValidCpfCheckDigits('52998224725')).toBe(true);
  });

  test('refuses a wrong check digit, a wrong length and a repeated digit', () => {
    expect(hasValidCpfCheckDigits('52998224724')).toBe(false);
    expect(hasValidCpfCheckDigits('5299822472')).toBe(false);
    expect(hasValidCpfCheckDigits('11111111111')).toBe(false);
    expect(hasValidCpfCheckDigits('abcdefghijk')).toBe(false);
  });
});

test.describe('uniqueValidCpf', () => {
  test('returns 11 digits with valid check digits', () => {
    for (let draw = 0; draw < 200; draw += 1) {
      const cpf = uniqueValidCpf();
      expect(cpf).toMatch(/^\d{11}$/);
      expect(hasValidCpfCheckDigits(cpf), cpf).toBe(true);
    }
  });

  test('1,000 draws are unique', () => {
    const draws = new Set(Array.from({ length: 1000 }, () => uniqueValidCpf()));
    expect(draws.size).toBe(1000);
  });
});

test.describe('uniqueSignupIdentity', () => {
  test('every identity carries a valid CPF, a lowercase slug and its own e-mail and sub', () => {
    const first = uniqueSignupIdentity();
    const second = uniqueSignupIdentity();

    expect(hasValidCpfCheckDigits(first.cpf)).toBe(true);
    expect(first.slug).toMatch(/^[a-z0-9-]+$/);
    expect(first.slug.length).toBeLessThanOrEqual(40);
    expect(first.email).not.toBe(second.email);
    expect(first.googleSub).not.toBe(second.googleSub);
    expect(first.slug).not.toBe(second.slug);
  });
});
