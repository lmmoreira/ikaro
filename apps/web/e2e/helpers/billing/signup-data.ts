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

// Every CPF this process handed out: a draw that repeats one is thrown away, so two calls of one run never
// collide (a run's own tests would otherwise fail now and then on a coincidence, about 0.05% per 1,000).
const issuedCpfs = new Set<string>();

// 11 digits. The nine-digit body is random and never one repeated digit (`11111111111` passes the
// check-digit rule and is refused as a CPF).
export function uniqueValidCpf(): string {
  for (;;) {
    const body = Array.from({ length: 9 }, () => randomInt(0, 10));
    if (body.every((digit) => digit === body[0])) continue;
    const first = checkDigit(body);
    const second = checkDigit([...body, first]);
    const cpf = [...body, first, second].join('');
    if (issuedCpfs.has(cpf)) continue;
    issuedCpfs.add(cpf);
    return cpf;
  }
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

// A process-local sequence: two calls in the same millisecond still differ, whatever the random part draws.
let identitySequence = 0;

// Lowercase letters, digits and hyphens only (the slug rule), short enough for any slug limit: the prefix is
// what gets shortened, never the part that makes the slug unique.
export function uniqueSignupIdentity(prefix = 'e2e-trial'): SignupIdentity {
  identitySequence += 1;
  const stamp = `${Date.now().toString(36)}${randomInt(0, 1296).toString(36)}${identitySequence.toString(36)}`;
  const slug = `${prefix.slice(0, 40 - stamp.length - 1)}-${stamp}`;
  return {
    email: `owner-${slug}@e2e.example.com`,
    name: `E2E Owner ${stamp}`,
    googleSub: `e2e-google-sub-${slug}`,
    cpf: uniqueValidCpf(),
    businessName: `E2E Business ${stamp}`,
    slug,
  };
}
