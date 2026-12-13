import { getMetadataArgsStorage } from 'typeorm';
import { z } from 'zod';
// Importing the module loads every Billing entity it registers, so a new entity is covered with no edit here.
import '../../billing.module';
import * as advanceClock from '../../application/dtos/advance-clock.dto';
import * as featurePriceAdmin from '../../application/dtos/feature-price-admin.dto';
import * as operatorBilling from '../../application/dtos/operator-billing.dto';
import * as ownerOperator from '../../application/dtos/owner-operator.dto';
import * as providerWebhook from '../../application/dtos/provider-webhook.dto';
import * as reserveSignupRegistration from '../../application/dtos/reserve-signup-registration.dto';
import * as signupEligibility from '../../application/dtos/signup-eligibility.dto';
import * as simulateProviderEvent from '../../application/dtos/simulate-provider-event.dto';

/**
 * PCI negative guarantee: Ikaro never holds card data (the payer types it on the provider's hosted
 * page), so no Billing entity column and no Billing request schema may be named after a PAN, a CVV or
 * a card expiry. The entities are read from TypeORM's own column metadata and the schemas from their
 * JSON-schema form, so nothing here reads a source file.
 */
const CARD_FIELD =
  /^(?:card_?number|pan|cvv|cvc|security_?code|card_?expiry|expiry_?(?:month|year)|holder_?name)$/i;

const DTO_MODULES: Readonly<Record<string, Record<string, unknown>>> = {
  advanceClock,
  featurePriceAdmin,
  operatorBilling,
  ownerOperator,
  providerWebhook,
  reserveSignupRegistration,
  signupEligibility,
  simulateProviderEvent,
};

function propertyNamesOf(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(propertyNamesOf);
  if (typeof node !== 'object' || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) =>
    key === 'properties' && typeof value === 'object' && value !== null
      ? [...Object.keys(value), ...Object.values(value).flatMap(propertyNamesOf)]
      : propertyNamesOf(value),
  );
}

function billingColumnNames(): string[] {
  const storage = getMetadataArgsStorage();
  const billingTables = storage.tables.filter((table) => table.schema === 'billing');
  return storage.columns
    .filter((column) => billingTables.some((table) => table.target === column.target))
    .flatMap((column) => [column.propertyName, column.options.name ?? column.propertyName]);
}

function billingSchemaFieldNames(): string[] {
  return Object.values(DTO_MODULES)
    .flatMap((moduleExports) => Object.values(moduleExports))
    .filter((value): value is z.ZodType => value instanceof z.ZodType)
    .flatMap((schema) =>
      propertyNamesOf(z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' })),
    );
}

describe('Billing stores no card data', () => {
  it('reads the entities and the schemas it is meant to check', () => {
    expect(billingColumnNames()).toEqual(
      expect.arrayContaining(['tenantId', 'providerCustomerId']),
    );
    expect(billingSchemaFieldNames().length).toBeGreaterThan(10);
  });

  it('declares no PAN, CVV or card-expiry column on a Billing entity', () => {
    expect(billingColumnNames().filter((name) => CARD_FIELD.test(name))).toEqual([]);
  });

  it('declares no PAN, CVV or card-expiry field in a Billing request schema', () => {
    expect(billingSchemaFieldNames().filter((name) => CARD_FIELD.test(name))).toEqual([]);
  });

  it('would catch a card field (the rule itself is pinned)', () => {
    expect(
      ['cardNumber', 'card_number', 'cvv', 'expiryMonth', 'pan'].every((n) => CARD_FIELD.test(n)),
    ).toBe(true);
    expect(['tenantId', 'panel', 'company'].some((n) => CARD_FIELD.test(n))).toBe(false);
  });
});
