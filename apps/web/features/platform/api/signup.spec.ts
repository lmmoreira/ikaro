import MockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it } from 'vitest';
import { bffClient } from '@/shared/lib/api/bff-client';
import { AuthError } from '@/shared/lib/api/errors';
import {
  createTenantSignup,
  getSignupSession,
  getSlugAvailability,
  resendSignupInvitation,
} from './signup';

const mock = new MockAdapter(bffClient);

afterEach(() => {
  mock.reset();
});

describe('signup api', () => {
  it('reads the signup session', async () => {
    const session = {
      email: 'maria@example.com',
      name: 'Maria',
      trialAvailable: true,
      termsVersion: '2026-11',
    };
    mock.onGet('/public/signup/session').reply(200, session);

    await expect(getSignupSession()).resolves.toEqual(session);
  });

  it('surfaces a 401 session read as an AuthError', async () => {
    mock.onGet('/public/signup/session').reply(401, {});

    await expect(getSignupSession()).rejects.toBeInstanceOf(AuthError);
  });

  it('checks a slug with the slug as the query parameter', async () => {
    mock.onGet('/public/signup/slug-availability').reply(200, { status: 'available' });

    await expect(getSlugAvailability('lavacar')).resolves.toEqual({ status: 'available' });
    expect(mock.history.get[0]?.params).toEqual({ slug: 'lavacar' });
  });

  it('posts the tenant request body as given and returns the next path', async () => {
    mock
      .onPost('/public/signup/tenant')
      .reply(201, { tenantSlug: 'lavacar', nextPath: '/ikaro-trial/account-created' });
    const body = {
      businessName: 'Lavacar',
      slug: 'lavacar',
      countryCode: 'BR',
      taxId: '12345678000190',
      acceptedTermsVersion: '2026-11',
      turnstileToken: 'token',
    };

    await expect(createTenantSignup(body)).resolves.toEqual({
      tenantSlug: 'lavacar',
      nextPath: '/ikaro-trial/account-created',
    });
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual(body);
  });

  it('posts the resend with no body', async () => {
    mock.onPost('/public/signup/resend').reply(200, { sent: true, ready: false });

    await expect(resendSignupInvitation()).resolves.toEqual({ sent: true, ready: false });
  });
});
