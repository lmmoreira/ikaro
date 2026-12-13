import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * PCI negative guarantee: Ikaro never holds card data (the payer types it on the provider's hosted
 * page). No Billing entity or DTO may declare a field named after a PAN, CVV or card expiry.
 */
const BILLING_ROOT = join(__dirname, '..', '..');
const CARD_FIELD =
  /\b(?:cardNumber|card_number|pan|cvv|cvc|securityCode|security_code|cardExpiry|card_expiry|expiryMonth|expiryYear|expiry_month|expiry_year|holderName)\b/i;

function sourcesIn(directory: string, suffix: RegExp): string[] {
  return readdirSync(directory)
    .filter((file) => suffix.test(file) && !file.endsWith('.spec.ts'))
    .map((file) => join(directory, file));
}

describe('Billing stores no card data', () => {
  const entityFiles = sourcesIn(join(BILLING_ROOT, 'infrastructure', 'entities'), /\.entity\.ts$/);
  const dtoFiles = sourcesIn(join(BILLING_ROOT, 'application', 'dtos'), /\.dto\.ts$/);

  it('finds the entity and DTO files it is meant to scan', () => {
    expect(entityFiles.length).toBeGreaterThan(5);
    expect(dtoFiles.length).toBeGreaterThan(1);
  });

  it.each([...entityFiles, ...dtoFiles].map((file) => [file.slice(BILLING_ROOT.length)]))(
    'declares no PAN, CVV or card-expiry field in %s',
    (relativePath) => {
      const source = readFileSync(join(BILLING_ROOT, relativePath), 'utf8');

      expect(source).not.toMatch(CARD_FIELD);
    },
  );
});
