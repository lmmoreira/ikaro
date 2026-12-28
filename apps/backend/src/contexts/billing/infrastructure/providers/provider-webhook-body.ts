import { InvalidProviderWebhookError } from '../../domain/errors/billing-provider.errors';

/**
 * The shape every provider's webhook body is read through, shared by each provider's normalizer: a
 * body is parsed once into a plain record and read field by field, never trusted to have a field.
 */
export type JsonRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The raw body as a record; anything that is not a JSON object is an invalid webhook, not a crash. */
export function parseBody(rawBody: string): JsonRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new InvalidProviderWebhookError('the body is not JSON');
  }
  if (!isRecord(parsed)) throw new InvalidProviderWebhookError('the body is not an object');
  return parsed;
}

export function requireString(source: JsonRecord, field: string): string {
  const value = source[field];
  if (typeof value !== 'string' || value === '') {
    throw new InvalidProviderWebhookError(`"${field}" is missing`);
  }
  return value;
}

export function optionalString(source: JsonRecord, field: string): string | null {
  const value = source[field];
  return typeof value === 'string' && value !== '' ? value : null;
}
