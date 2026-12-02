import { JwtService } from '@nestjs/jwt';
import { HttpException } from '@nestjs/common';
import { HEADERS_METADATA } from '@nestjs/common/constants';
import type { Request, Response } from 'express';
import { SignupErrorCode } from '@ikaro/types';
import { SESSION_COOKIE_NAME } from '../auth/session-cookie';
import {
  SIGNUP_RESEND_COOKIE_NAME,
  SIGNUP_SESSION_COOKIE_NAME,
  SignupSessionService,
} from '../auth/signup-session.service';
import { THROTTLE_ERROR_CODE_KEY } from '../../shared/decorators/throttle-error-code.decorator';
import { IS_PUBLIC_KEY } from '../../shared/decorators/public.decorator';
import { makeBackendHttp } from '../../test/backend-http.mock';
import { SignupPublicController } from './signup.public.controller';
import { SignupTenantBodySchema, SlugAvailabilityQuerySchema } from './signup.public.schemas';

const THROTTLER_LIMIT = 'THROTTLER:LIMIT';
const THROTTLER_TTL = 'THROTTLER:TTL';

import { SignupService } from './signup.service';

const SECRET = 'test-secret-that-is-at-least-64-characters-long-for-jwt-signing!!';
const SESSION = { email: 'dona@gmail.com', name: 'Dona', googleSub: 'sub-123' };

function build() {
  const get = jest.fn();
  const postWithoutTenant = jest.fn();
  const signupSessions = new SignupSessionService(new JwtService({ secret: SECRET }));
  const signupFn = jest.fn();
  const controller = new SignupPublicController(
    makeBackendHttp({ get, postWithoutTenant }),
    signupSessions,
    {
      signup: signupFn,
    } as unknown as SignupService,
  );
  return { controller, get, postWithoutTenant, signupSessions, signupFn };
}

function reqWithSession(signupSessions: SignupSessionService): Request {
  const res = { cookie: jest.fn() };
  signupSessions.issueSession(res as unknown as Response, SESSION);
  const token = res.cookie.mock.calls[0][1] as string;
  return {
    headers: {
      cookie: `${SIGNUP_SESSION_COOKIE_NAME}=${token}`,
      'x-real-client-ip': '203.0.113.9',
    },
    ip: '10.0.0.1',
  } as unknown as Request;
}

// Test doubles of the two Express objects the resend route touches. Express's Request and Response
// have no cheap double, and the controller only reads `headers` and calls `cookie()` and
// `clearCookie()`, so each helper holds the one cast (the same shape as the doubles above and in
// the createTenant tests) instead of every call site repeating it.
function requestWithCookie(cookie: string, extra: Record<string, unknown> = {}): Request {
  return { headers: { cookie }, ...extra } as unknown as Request;
}

type ResponseMock = Response & { cookie: jest.Mock; clearCookie: jest.Mock };

function responseMock(): ResponseMock {
  return { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as ResponseMock;
}

function resendCredentialToken(
  signupSessions: SignupSessionService,
  credential = { tenantId: 'tenant-1', email: 'dona@gmail.com' },
): string {
  const res = responseMock();
  signupSessions.issueResendCredential(res, credential);
  return res.cookie.mock.calls[0][1] as string;
}

function reqWithResendCredential(
  signupSessions: SignupSessionService,
  credential?: { tenantId: string; email: string },
  extra: Record<string, unknown> = {},
): Request {
  const token = resendCredentialToken(signupSessions, credential);
  return requestWithCookie(`${SIGNUP_RESEND_COOKIE_NAME}=${token}`, extra);
}

const NO_COOKIE = { headers: {} } as unknown as Request;
const BODY = {
  businessName: 'Lava Car Top',
  slug: 'lavacar-top',
  countryCode: 'BR',
  taxId: '529.982.247-25',
  acceptedTermsVersion: '2026-11',
  turnstileToken: 't',
};

describe('SignupPublicController', () => {
  describe('getSlugAvailability', () => {
    it('forwards the slug to the backend slug check and returns its verdict as is', async () => {
      const { controller, get } = build();
      get.mockResolvedValue({ status: 'invalid', reason: 'TOO_SHORT' });

      await expect(controller.getSlugAvailability({ slug: 'ab' })).resolves.toEqual({
        status: 'invalid',
        reason: 'TOO_SHORT',
      });
      expect(get).toHaveBeenCalledWith('/internal/signup/slug-availability', { slug: 'ab' });
    });

    it('propagates a backend failure instead of inventing a verdict', async () => {
      const { controller, get } = build();
      get.mockRejectedValue(new Error('backend down'));

      await expect(controller.getSlugAvailability({ slug: 'lavacar' })).rejects.toThrow(
        'backend down',
      );
    });

    it('is public, never cached and throttled at 30 requests per minute', () => {
      const handler = SignupPublicController.prototype.getSlugAvailability;

      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
      expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
        { name: 'Cache-Control', value: 'no-store' },
      ]);
      expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, handler)).toBe(30);
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, handler)).toBe(60_000);
    });
  });

  describe('getSession', () => {
    it('answers the session identity plus the read-only trial answer and the terms version', async () => {
      const { controller, get, signupSessions } = build();
      get.mockResolvedValue({
        trialAvailable: false,
        existingTenantSlug: 'lava-1',
        termsVersion: '2026-11',
      });

      await expect(controller.getSession(reqWithSession(signupSessions))).resolves.toEqual({
        email: 'dona@gmail.com',
        name: 'Dona',
        trialAvailable: false,
        existingTenantSlug: 'lava-1',
        termsVersion: '2026-11',
      });
      expect(get).toHaveBeenCalledWith('/internal/billing/registrations/eligibility', {
        googleSub: 'sub-123',
      });
    });

    it('omits existingTenantSlug when there is none', async () => {
      const { controller, get, signupSessions } = build();
      get.mockResolvedValue({ trialAvailable: true, existingTenantSlug: null, termsVersion: 'v' });

      const result = await controller.getSession(reqWithSession(signupSessions));

      expect(Object.keys(result)).not.toContain('existingTenantSlug');
    });

    it('answers 401 without a valid cookie, before any backend call', async () => {
      const { controller, get } = build();

      await expect(controller.getSession(NO_COOKIE)).rejects.toMatchObject({ status: 401 });
      expect(get).not.toHaveBeenCalled();
    });

    it('is public and never cached', () => {
      const handler = SignupPublicController.prototype.getSession;

      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
      expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
        { name: 'Cache-Control', value: 'no-store' },
      ]);
    });
  });

  describe('createTenant', () => {
    function resMock() {
      return { cookie: jest.fn(), clearCookie: jest.fn() };
    }

    it('signs up with the session identity and the visitor IP, then swaps the cookies', async () => {
      const { controller, signupFn, signupSessions } = build();
      signupFn.mockResolvedValue({
        tenantId: 'tenant-1',
        tenantSlug: 'lavacar-top',
        nextPath: '/ikaro-trial/conta-criada',
      });
      const res = resMock();

      const result = await controller.createTenant(
        reqWithSession(signupSessions),
        res as unknown as Response,
        BODY,
      );

      expect(signupFn).toHaveBeenCalledWith(SESSION, BODY, '203.0.113.9');
      expect(result).toEqual({ tenantSlug: 'lavacar-top', nextPath: '/ikaro-trial/conta-criada' });
      expect(res.clearCookie).toHaveBeenCalledWith(SIGNUP_SESSION_COOKIE_NAME, expect.anything());
      expect(res.cookie).toHaveBeenCalledTimes(1);
      expect(res.cookie.mock.calls[0][0]).toContain('signup_resend');
    });

    // Negative guarantees: the tenant id never reaches the client, and no tenant JWT is issued.
    it('returns only the slug and the next path, and never sets the session cookie', async () => {
      const { controller, signupFn, signupSessions } = build();
      signupFn.mockResolvedValue({ tenantId: 'tenant-1', tenantSlug: 's', nextPath: '/p' });
      const res = resMock();

      const result = await controller.createTenant(
        reqWithSession(signupSessions),
        res as unknown as Response,
        BODY,
      );

      expect(Object.keys(result).sort()).toEqual(['nextPath', 'tenantSlug']);
      expect(res.cookie.mock.calls.map((call) => call[0])).not.toContain(SESSION_COOKIE_NAME);
    });

    it('keeps the signup session and sets no resend credential when the signup fails', async () => {
      const { controller, signupFn, signupSessions } = build();
      signupFn.mockRejectedValue(new Error('refused'));
      const res = resMock();

      await expect(
        controller.createTenant(reqWithSession(signupSessions), res as unknown as Response, BODY),
      ).rejects.toThrow('refused');

      expect(res.cookie).not.toHaveBeenCalled();
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it('answers 401 without a session, before the orchestration', async () => {
      const { controller, signupFn } = build();

      await expect(
        controller.createTenant(NO_COOKIE, resMock() as unknown as Response, BODY),
      ).rejects.toMatchObject({ status: 401 });
      expect(signupFn).not.toHaveBeenCalled();
    });

    it('is public, 201, never cached, throttled at 10 per minute and answers SIGNUP_RATE_LIMITED', () => {
      const handler = SignupPublicController.prototype.createTenant;

      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
      expect(Reflect.getMetadata('__httpCode__', handler)).toBe(201);
      expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
        { name: 'Cache-Control', value: 'no-store' },
      ]);
      expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, handler)).toBe(10);
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, handler)).toBe(60_000);
      expect(Reflect.getMetadata(THROTTLE_ERROR_CODE_KEY, handler)).toBe(
        SignupErrorCode.RATE_LIMITED,
      );
    });
  });

  describe('resendInvitation', () => {
    it('asks the backend with the credential tenant and email and answers { sent, ready }', async () => {
      const { controller, postWithoutTenant, signupSessions } = build();
      postWithoutTenant.mockResolvedValue({ sent: true, ready: true });
      const res = responseMock();

      const result = await controller.resendInvitation(
        reqWithResendCredential(signupSessions),
        res,
      );

      expect(result).toEqual({ sent: true, ready: true });
      expect(postWithoutTenant).toHaveBeenCalledWith(
        '/internal/staff/resend-first-manager-invitation',
        { tenantId: 'tenant-1', email: 'dona@gmail.com' },
      );
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    // Tenant isolation: the target is the credential's, whatever the request carries.
    it('ignores a tenant or email named by the query, the body or a header', async () => {
      const { controller, postWithoutTenant, signupSessions } = build();
      postWithoutTenant.mockResolvedValue({ sent: true, ready: true });
      const req = reqWithResendCredential(
        signupSessions,
        { tenantId: 'tenant-A', email: 'dona@gmail.com' },
        {
          query: { tenantId: 'tenant-B', email: 'victim@gmail.com' },
          body: { tenantId: 'tenant-B', email: 'victim@gmail.com' },
        },
      );
      req.headers['x-tenant-id'] = 'tenant-B';

      await controller.resendInvitation(req, responseMock());

      expect(postWithoutTenant).toHaveBeenCalledTimes(1);
      expect(postWithoutTenant.mock.calls[0][1]).toEqual({
        tenantId: 'tenant-A',
        email: 'dona@gmail.com',
      });
    });

    it('projects the backend answer to { sent, ready }: no other field reaches the client', async () => {
      const { controller, postWithoutTenant, signupSessions } = build();
      postWithoutTenant.mockResolvedValue({
        sent: true,
        ready: true,
        tenantId: 'tenant-1',
        staffId: 'staff-1',
        email: 'dona@gmail.com',
      });

      const result = await controller.resendInvitation(
        reqWithResendCredential(signupSessions),
        responseMock(),
      );

      expect(Object.keys(result).sort()).toEqual(['ready', 'sent']);
    });

    it('answers one generic 401 for a missing credential, before any backend call', async () => {
      const { controller, postWithoutTenant } = build();

      await expect(controller.resendInvitation(NO_COOKIE, responseMock())).rejects.toMatchObject({
        status: 401,
      });
      expect(postWithoutTenant).not.toHaveBeenCalled();
    });

    it('answers the same 401 for a signup-session token in the resend slot and for a tampered credential', async () => {
      const { controller, postWithoutTenant, signupSessions } = build();
      const sessionRes = responseMock();
      signupSessions.issueSession(sessionRes, SESSION);
      const sessionToken = sessionRes.cookie.mock.calls[0][1] as string;
      const wrongAudience = requestWithCookie(`${SIGNUP_RESEND_COOKIE_NAME}=${sessionToken}`);
      // A valid resend credential whose signature is altered: only the signature check can refuse it.
      const validToken = resendCredentialToken(signupSessions);
      const tamperedToken = `${validToken.slice(0, -5)}${validToken.endsWith('AAAAA') ? 'BBBBB' : 'AAAAA'}`;
      const tampered = requestWithCookie(`${SIGNUP_RESEND_COOKIE_NAME}=${tamperedToken}`);

      const errors: HttpException[] = [];
      for (const req of [NO_COOKIE, wrongAudience, tampered]) {
        errors.push(
          await controller
            .resendInvitation(req, responseMock())
            .then(() => {
              throw new Error('expected a 401');
            })
            .catch((e: unknown) => e as HttpException),
        );
      }

      expect(errors.map((e: HttpException) => e.getStatus())).toEqual([401, 401, 401]);
      expect(new Set(errors.map((e: HttpException) => JSON.stringify(e.getResponse()))).size).toBe(
        1,
      );
      expect(postWithoutTenant).not.toHaveBeenCalled();
    });

    it('clears the credential once the manager has signed in ({ sent: false, ready: true })', async () => {
      const { controller, postWithoutTenant, signupSessions } = build();
      postWithoutTenant.mockResolvedValue({ sent: false, ready: true });
      const res = responseMock();

      const result = await controller.resendInvitation(
        reqWithResendCredential(signupSessions),
        res,
      );

      expect(result).toEqual({ sent: false, ready: true });
      expect(res.clearCookie).toHaveBeenCalledTimes(1);
      expect(res.clearCookie.mock.calls[0][0]).toBe(SIGNUP_RESEND_COOKIE_NAME);
    });

    it('keeps the credential while the first manager does not exist yet ({ sent: false, ready: false })', async () => {
      const { controller, postWithoutTenant, signupSessions } = build();
      postWithoutTenant.mockResolvedValue({ sent: false, ready: false });
      const res = responseMock();

      await controller.resendInvitation(reqWithResendCredential(signupSessions), res);

      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it('propagates a backend failure instead of guessing { sent: false }', async () => {
      const { controller, postWithoutTenant, signupSessions } = build();
      postWithoutTenant.mockRejectedValue(new Error('backend down'));
      const res = responseMock();

      await expect(
        controller.resendInvitation(reqWithResendCredential(signupSessions), res),
      ).rejects.toThrow('backend down');
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it('is public, 200, never cached, throttled at 10 per minute and answers SIGNUP_RATE_LIMITED', () => {
      const handler = SignupPublicController.prototype.resendInvitation;

      expect(Reflect.getMetadata('path', handler)).toBe('resend');
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
      expect(Reflect.getMetadata('__httpCode__', handler)).toBe(200);
      expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
        { name: 'Cache-Control', value: 'no-store' },
      ]);
      expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, handler)).toBe(10);
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, handler)).toBe(60_000);
      expect(Reflect.getMetadata(THROTTLE_ERROR_CODE_KEY, handler)).toBe(
        SignupErrorCode.RATE_LIMITED,
      );
    });
  });

  describe('SignupTenantBodySchema', () => {
    it('rejects a blank or oversized business name before any backend call', () => {
      expect(SignupTenantBodySchema.safeParse({ ...BODY, businessName: '   ' }).success).toBe(
        false,
      );
      expect(
        SignupTenantBodySchema.safeParse({ ...BODY, businessName: 'a'.repeat(121) }).success,
      ).toBe(false);
    });

    it('takes no email or name: the visitor identity comes only from the signup session', () => {
      const parsed = SignupTenantBodySchema.parse({ ...BODY, email: 'x@y.z', name: 'Evil' });

      expect(Object.keys(parsed)).not.toContain('email');
      expect(Object.keys(parsed)).not.toContain('name');
    });

    it('checks only the shape: a blank tax id or terms version is left to Billing', () => {
      expect(
        SignupTenantBodySchema.safeParse({ ...BODY, taxId: undefined, acceptedTermsVersion: '' })
          .success,
      ).toBe(true);
      expect(SignupTenantBodySchema.safeParse({ ...BODY, turnstileToken: '' }).success).toBe(false);
    });
  });

  describe('SlugAvailabilityQuerySchema', () => {
    it('checks only the shape: a present string, whatever its length or characters', () => {
      for (const slug of ['', 'a', 'UPPER', 'a'.repeat(500), 'dashboard']) {
        expect(SlugAvailabilityQuerySchema.safeParse({ slug }).success).toBe(true);
      }
    });

    it('rejects a missing or non-string slug', () => {
      expect(SlugAvailabilityQuerySchema.safeParse({}).success).toBe(false);
      expect(SlugAvailabilityQuerySchema.safeParse({ slug: ['a', 'b'] }).success).toBe(false);
    });
  });
});
