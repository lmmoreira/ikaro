import { describe, expect, it } from 'vitest';
import {
  ApiError,
  parseRetryAfterSeconds,
  AuthError,
  assertOk,
  extractProblemDetailShape,
  FetchError,
  ForbiddenError,
  isBillingDenial,
  isFeatureNotEntitledResponse,
  isTenantSuspendedResponse,
  isSessionRejected,
  nullWhenNotEntitled,
  parseErrorBody,
} from './errors';

describe('parseErrorBody', () => {
  it('extracts code/field/violations/detail from a JSON error body', async () => {
    const res = new Response(
      JSON.stringify({
        code: 'BOOKING_NOT_FOUND',
        field: 'bookingId',
        detail: 'not found',
        violations: [{ field: 'bookingId', code: 'GENERIC_FIELD_REQUIRED' }],
      }),
    );
    await expect(parseErrorBody(res)).resolves.toEqual({
      code: 'BOOKING_NOT_FOUND',
      field: 'bookingId',
      detail: 'not found',
      violations: [{ field: 'bookingId', code: 'GENERIC_FIELD_REQUIRED' }],
    });
  });

  it('resolves to an empty object when the body is not valid JSON', async () => {
    const res = new Response('not json');
    await expect(parseErrorBody(res)).resolves.toEqual({});
  });

  it('resolves to an empty object when the body is empty', async () => {
    const res = new Response('');
    await expect(parseErrorBody(res)).resolves.toEqual({});
  });
});

describe('isTenantSuspendedResponse', () => {
  it('is true for the typed 403 of a suspended tenant, and leaves the body readable', async () => {
    const res = new Response(JSON.stringify({ code: 'BILLING_TENANT_SUSPENDED' }), {
      status: 403,
    });

    await expect(isTenantSuspendedResponse(res)).resolves.toBe(true);
    await expect(res.json()).resolves.toEqual({ code: 'BILLING_TENANT_SUSPENDED' });
  });

  it.each([
    [403, { code: 'BILLING_FEATURE_NOT_ENTITLED' }],
    [403, { code: 'GENERIC_FORBIDDEN' }],
    [500, { code: 'BILLING_TENANT_SUSPENDED' }],
    [200, {}],
  ])('is false for %s %j', async (status, body) => {
    await expect(
      isTenantSuspendedResponse(new Response(JSON.stringify(body), { status })),
    ).resolves.toBe(false);
  });
});

describe('isFeatureNotEntitledResponse', () => {
  it('is true for the typed 403 of a missing feature, and leaves the body readable', async () => {
    const res = new Response(JSON.stringify({ code: 'BILLING_FEATURE_NOT_ENTITLED' }), {
      status: 403,
    });

    await expect(isFeatureNotEntitledResponse(res)).resolves.toBe(true);
    await expect(res.json()).resolves.toEqual({ code: 'BILLING_FEATURE_NOT_ENTITLED' });
  });

  it.each([
    [403, { code: 'BILLING_TENANT_SUSPENDED' }],
    [403, { code: 'GENERIC_FORBIDDEN' }],
    [500, { code: 'BILLING_FEATURE_NOT_ENTITLED' }],
    [200, {}],
  ])('is false for status %i with %j', async (status, body) => {
    await expect(
      isFeatureNotEntitledResponse(new Response(JSON.stringify(body), { status })),
    ).resolves.toBe(false);
  });
});

describe('AuthError', () => {
  it('has name AuthError and is instanceof Error', () => {
    const err = new AuthError('not authenticated');
    expect(err.name).toBe('AuthError');
    expect(err.message).toBe('not authenticated');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(AuthError);
  });

  it('exposes the response body via data', () => {
    const body = { code: 'BFF_GUEST_TOKEN_INVALID' };
    const err = new AuthError('not authenticated', body);
    expect(err.data).toBe(body);
  });
});

describe('ForbiddenError', () => {
  it('has name ForbiddenError and is instanceof Error', () => {
    const err = new ForbiddenError('access denied');
    expect(err.name).toBe('ForbiddenError');
    expect(err.message).toBe('access denied');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ForbiddenError);
  });

  it('exposes the response body via data', () => {
    const body = { code: 'STAFF_SELF_DEACTIVATION' };
    const err = new ForbiddenError('access denied', body);
    expect(err.data).toBe(body);
  });
});

describe('ApiError', () => {
  it('has name ApiError, exposes status, and is instanceof Error', () => {
    const err = new ApiError(422, 'validation failed');
    expect(err.name).toBe('ApiError');
    expect(err.message).toBe('validation failed');
    expect(err.status).toBe(422);
    expect(err.detail).toBe('validation failed');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ApiError);
  });
});

describe('FetchError', () => {
  it('exposes status/code/field/detail as separate properties, keeping detail out of message', () => {
    const err = new FetchError(
      'Request failed',
      404,
      'BOOKING_NOT_FOUND',
      'bookingId',
      'raw backend detail',
    );
    expect(err.status).toBe(404);
    expect(err.code).toBe('BOOKING_NOT_FOUND');
    expect(err.field).toBe('bookingId');
    expect(err.detail).toBe('raw backend detail');
    expect(err.message).toBe('Request failed');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(FetchError);
  });

  it('a subclass keeps its own name and passes instanceof for both itself and FetchError', () => {
    class ExampleFetchError extends FetchError {
      constructor(status: number) {
        super(`Example failed (${status})`, status);
        this.name = 'ExampleFetchError';
      }
    }
    const err = new ExampleFetchError(500);
    expect(err.name).toBe('ExampleFetchError');
    expect(err).toBeInstanceOf(ExampleFetchError);
    expect(err).toBeInstanceOf(FetchError);
    expect(err).toBeInstanceOf(Error);
  });
});

describe('extractProblemDetailShape', () => {
  it('extracts code/field from ApiError.data', () => {
    const err = new ApiError(409, 'conflict', { code: 'SLOT_UNAVAILABLE' });
    expect(extractProblemDetailShape(err)).toEqual({ code: 'SLOT_UNAVAILABLE', field: undefined });
  });

  it('extracts the params the message interpolates', () => {
    const err = new ApiError(422, 'invalid', {
      code: 'BOOKING_SERVICE_POLICY_MAX_ADVANCE_EXCEEDS_TENANT',
      field: 'maxBookingAdvanceDaysOverride',
      params: { maxAdvanceDays: 90 },
    });
    expect(extractProblemDetailShape(err)).toEqual({
      code: 'BOOKING_SERVICE_POLICY_MAX_ADVANCE_EXCEEDS_TENANT',
      field: 'maxBookingAdvanceDaysOverride',
      params: { maxAdvanceDays: 90 },
    });
  });

  it('extracts code/field from AuthError.data', () => {
    const err = new AuthError('expired', { code: 'BFF_GUEST_TOKEN_INVALID' });
    expect(extractProblemDetailShape(err)).toEqual({
      code: 'BFF_GUEST_TOKEN_INVALID',
      field: undefined,
    });
  });

  it('extracts code/field from ForbiddenError.data', () => {
    const err = new ForbiddenError('forbidden', { code: 'STAFF_SELF_DEACTIVATION' });
    expect(extractProblemDetailShape(err)).toEqual({
      code: 'STAFF_SELF_DEACTIVATION',
      field: undefined,
    });
  });

  it('extracts code/field from a FetchError subclass thrown by assertOk', () => {
    class ExampleFetchError extends FetchError {
      constructor(status: number, code?: string, field?: string) {
        super('Example request failed', status, code, field);
      }
    }
    const err = new ExampleFetchError(403, 'BFF_STAFF_NOT_REGISTERED_IN_TENANT', 'staffId');
    expect(extractProblemDetailShape(err)).toEqual({
      code: 'BFF_STAFF_NOT_REGISTERED_IN_TENANT',
      field: 'staffId',
    });
  });

  it('returns null for an error class it does not recognize', () => {
    expect(extractProblemDetailShape(new Error('boom'))).toBeNull();
  });
});

describe('assertOk', () => {
  class ExampleFetchError extends FetchError {
    constructor(status: number, code?: string, field?: string, detail?: string) {
      super(`Example request failed (${status})`, status, code, field, detail);
      this.name = 'ExampleFetchError';
    }
  }

  it('resolves without throwing when the response is ok', async () => {
    await expect(
      assertOk(new Response(null, { status: 200 }), ExampleFetchError),
    ).resolves.toBeUndefined();
  });

  it('throws the given error class populated from the response body on failure', async () => {
    const res = new Response(
      JSON.stringify({
        code: 'GENERIC_FIELD_REQUIRED',
        field: 'phone',
        detail: 'Phone is required.',
      }),
      { status: 400 },
    );
    await expect(assertOk(res, ExampleFetchError)).rejects.toMatchObject({
      status: 400,
      code: 'GENERIC_FIELD_REQUIRED',
      field: 'phone',
      detail: 'Phone is required.',
    });
    await expect(
      assertOk(
        new Response(
          JSON.stringify({
            code: 'GENERIC_FIELD_REQUIRED',
            field: 'phone',
            detail: 'Phone is required.',
          }),
          { status: 400 },
        ),
        ExampleFetchError,
      ),
    ).rejects.toBeInstanceOf(ExampleFetchError);
  });
});

describe('isBillingDenial / isSessionRejected', () => {
  const fetchError = (status: number, code?: string) => new FetchError('x', status, code);

  it.each(['BILLING_FEATURE_NOT_ENTITLED', 'BILLING_TENANT_SUSPENDED'])(
    'reads a 403 %s as a billing denial, not a rejected session',
    (code) => {
      expect(isBillingDenial(fetchError(403, code))).toBe(true);
      expect(isSessionRejected(fetchError(403, code))).toBe(false);
    },
  );

  it('reads a 401 as a rejected session', () => {
    expect(isSessionRejected(fetchError(401))).toBe(true);
    expect(isSessionRejected(fetchError(401, 'BILLING_FEATURE_NOT_ENTITLED'))).toBe(true);
  });

  it.each([undefined, 'AUTH_TENANT_MISMATCH', 'GENERIC_FORBIDDEN'])(
    'still reads any other 403 (code %s) as a rejected session',
    (code) => {
      expect(isBillingDenial(fetchError(403, code))).toBe(false);
      expect(isSessionRejected(fetchError(403, code))).toBe(true);
    },
  );

  it('reads neither a 404 nor a 500 as a rejected session', () => {
    expect(isSessionRejected(fetchError(404))).toBe(false);
    expect(isSessionRejected(fetchError(500))).toBe(false);
  });
});

describe('nullWhenNotEntitled', () => {
  it('resolves with the value on success', async () => {
    await expect(nullWhenNotEntitled(Promise.resolve('ok'))).resolves.toBe('ok');
  });

  it('resolves to null when the tenant does not hold the feature', async () => {
    const denied = Promise.reject(new FetchError('x', 403, 'BILLING_FEATURE_NOT_ENTITLED'));

    await expect(nullWhenNotEntitled(denied)).resolves.toBeNull();
  });

  it.each([
    new FetchError('x', 403, 'BILLING_TENANT_SUSPENDED'),
    new FetchError('x', 403, 'AUTH_TENANT_MISMATCH'),
    new FetchError('x', 401),
    new FetchError('x', 500),
    new Error('network down'),
  ])('rethrows every other failure unchanged (%s)', async (error) => {
    await expect(nullWhenNotEntitled(Promise.reject(error))).rejects.toBe(error);
  });
});

describe('parseRetryAfterSeconds', () => {
  it.each([
    ['30', 30],
    [' 5 ', 5],
    [12, 12],
  ])('reads whole seconds from %j', (value, expected) => {
    expect(parseRetryAfterSeconds(value)).toBe(expected);
  });

  it.each([undefined, null, '', '0', 0, '-3', '1.5', 'soon', 'Wed, 21 Oct 2026 07:28:00 GMT'])(
    'returns undefined for %j',
    (value) => {
      expect(parseRetryAfterSeconds(value)).toBeUndefined();
    },
  );
});
