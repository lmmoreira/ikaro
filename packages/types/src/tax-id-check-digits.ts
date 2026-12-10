// The Brazilian tax-id check digits, one copy for the backend `TaxId` value object (the authority on
// submit) and the signup form (the same rule on the field, before the Turnstile and the submit).
// Both take the stored form: no punctuation, upper case.

const CPF_PATTERN = /^\d{11}$/;
// An alphanumeric CNPJ (Receita Federal, since July 2026): 12 alphanumeric characters followed by
// 2 numeric check digits. A numeric CNPJ is the special case where every character is a digit.
const CNPJ_PATTERN = /^[0-9A-Z]{12}\d{2}$/;
const CNPJ_WEIGHTS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_WEIGHTS_SECOND = [6, ...CNPJ_WEIGHTS];

function allSame(value: string): boolean {
  return [...value].every((char) => char === value[0]);
}

function cpfDigit(digits: number[]): number {
  const weight = digits.length + 1;
  const sum = digits.reduce((total, digit, index) => total + digit * (weight - index), 0);
  return ((sum * 10) % 11) % 10;
}

export function isValidCpf(value: string): boolean {
  if (!CPF_PATTERN.test(value) || allSame(value)) return false;
  const digits = [...value].map(Number);
  const first = cpfDigit(digits.slice(0, 9));
  const second = cpfDigit([...digits.slice(0, 9), first]);
  return first === digits[9] && second === digits[10];
}

function cnpjDigit(characters: number[], weights: number[]): number {
  const sum = characters.reduce((total, char, index) => total + char * weights[index], 0) % 11;
  return sum < 2 ? 0 : 11 - sum;
}

export function isValidCnpj(value: string): boolean {
  if (!CNPJ_PATTERN.test(value) || allSame(value)) return false;
  // Each character is worth its ASCII code minus 48, so digits keep their value and 'A' is 17.
  // CNPJ_PATTERN already limited the value to ASCII digits and capitals, so codePointAt is defined.
  const characters = Array.from(value, (char) => (char.codePointAt(0) ?? 0) - 48);
  const first = cnpjDigit(characters.slice(0, 12), CNPJ_WEIGHTS);
  const second = cnpjDigit([...characters.slice(0, 12), first], CNPJ_WEIGHTS_SECOND);
  return first === characters[12] && second === characters[13];
}
