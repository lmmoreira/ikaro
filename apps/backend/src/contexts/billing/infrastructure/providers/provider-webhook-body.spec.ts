import { InvalidProviderWebhookError } from '../../domain/errors/billing-provider.errors';
import { isRecord, optionalString, parseBody, requireString } from './provider-webhook-body';

describe('provider webhook body helpers', () => {
  describe('isRecord', () => {
    it.each([[{}], [{ a: 1 }]])('accepts the object %j', (value) => {
      expect(isRecord(value)).toBe(true);
    });

    it.each([[null], [undefined], [[]], ['text'], [1]])('rejects %j', (value) => {
      expect(isRecord(value)).toBe(false);
    });
  });

  describe('parseBody', () => {
    it('reads a JSON object', () => {
      expect(parseBody('{"id":"evt_1"}')).toEqual({ id: 'evt_1' });
    });

    it('refuses a body that is not JSON', () => {
      expect(() => parseBody('not json')).toThrow(
        new InvalidProviderWebhookError('the body is not JSON'),
      );
    });

    it.each(['[]', '"text"', '1', 'null'])(
      'refuses the JSON value %s that is not an object',
      (body) => {
        expect(() => parseBody(body)).toThrow(
          new InvalidProviderWebhookError('the body is not an object'),
        );
      },
    );
  });

  describe('requireString', () => {
    it('returns a non-empty string', () => {
      expect(requireString({ id: 'evt_1' }, 'id')).toBe('evt_1');
    });

    it.each([[{}], [{ id: '' }], [{ id: 1 }], [{ id: null }]])(
      'names the field when it is missing or not a string: %j',
      (source) => {
        expect(() => requireString(source, 'id')).toThrow(
          new InvalidProviderWebhookError('"id" is missing'),
        );
      },
    );
  });

  describe('optionalString', () => {
    it('returns a non-empty string', () => {
      expect(optionalString({ customer: 'cus_1' }, 'customer')).toBe('cus_1');
    });

    it.each([[{}], [{ customer: '' }], [{ customer: 1 }], [{ customer: null }]])(
      'is null when the field is missing, empty or not a string: %j',
      (source) => {
        expect(optionalString(source, 'customer')).toBeNull();
      },
    );
  });
});
