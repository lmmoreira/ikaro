import { randomInt } from 'node:crypto';

// The inputs of one self-signup, unique per run. The trial rule refuses a tax id held by a
// never-paid account and a Google `sub` that already has a never-paid self-signup tenant (UC-127
// A3), and a signup that never pays holds both forever in the compose database, so nothing here is
// ever reused: a CPF with valid check digits, a fresh `googleSub`, a fresh e-mail and slug.
//
// Pure, so a unit spec can run it without the E2E environment keys (`signup.ts` holds the UI flow).

// One CPF check digit: the weighted sum of the digits before it (weights `length + 1` down to 2),
// times 10, modulo 11, where 10 counts as 0.
function checkDigit(digits: readonly number[]): number {
  const weightStart = digits.length + 1;
  const sum = digits.reduce((total, digit, index) => total + digit * (weightStart - index), 0);
  const remainder = (sum * 10) % 11;
  return remainder === 10 ? 0 : remainder;
}

// 11 digits. The nine-digit body is random and never one repeated digit (`11111111111` passes the
// check-digit rule and is refused as a CPF).
export function uniqueValidCpf(): string {
  let body: number[];
  do {
    body = Array.from({ length: 9 }, () => randomInt(0, 10));
  } while (body.every((digit) => digit === body[0]));
  const first = checkDigit(body);
  const second = checkDigit([...body, first]);
  return [...body, first, second].join('');
}

export function hasValidCpfCheckDigits(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf)) return false;
  const digits = [...cpf].map(Number);
  if (digits.every((digit) => digit === digits[0])) return false;
  return (
    checkDigit(digits.slice(0, 9)) === digits[9] && checkDigit(digits.slice(0, 10)) === digits[10]
  );
}

export interface SignupIdentity {
  readonly email: string;
  readonly name: string;
  readonly googleSub: string;
  readonly cpf: string;
  readonly businessName: string;
  readonly slug: string;
}

// Lowercase letters, digits and hyphens only (the slug rule), short enough for any slug limit.
export function uniqueSignupIdentity(prefix = 'e2e-trial'): SignupIdentity {
  const stamp = `${Date.now().toString(36)}${randomInt(0, 1296).toString(36)}`;
  const slug = `${prefix}-${stamp}`.slice(0, 40);
  return {
    email: `owner-${slug}@e2e.example.com`,
    name: `E2E Owner ${stamp}`,
    googleSub: `e2e-google-sub-${slug}`,
    cpf: uniqueValidCpf(),
    businessName: `E2E Business ${stamp}`,
    slug,
  };
}
