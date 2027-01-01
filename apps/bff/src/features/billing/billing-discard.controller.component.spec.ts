// @tier critical

import { HttpException, HttpStatus, INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  MockBackendHttpService,
  MockHttpService,
  createTestApp,
  makeCustomerJwt,
  makeManagerJwt,
  makeStaffJwt,
  request,
  setupActiveGuardMock,
} from '../../test/component-test.helpers';

describe('BillingController — discard a never-paid tenant (component, M27-S16b, UC-141)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let httpService: MockHttpService;
  let backendHttpService: MockBackendHttpService;
  let restoreEnv: () => void;

  beforeAll(async () => {
    ({ app, jwtService, httpService, backendHttpService, restoreEnv } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
    restoreEnv();
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  const discard = (body: unknown, jwt?: string) => {
    const call = request(app.getHttpServer()).post('/v1/billing/discard');
    return (jwt ? call.set('Authorization', `Bearer ${jwt}`) : call).send(body as object);
  };

  // A guest has no JWT: the real global JwtAuthGuard answers 401 before anything reaches the backend.
  it('POST → 401 without a token, backend never called', async () => {
    const res = await discard({ confirmSlug: 'lava-rapido' });

    expect(res.status).toBe(401);
    expect(backendHttpService.post).not.toHaveBeenCalled();
  });

  it.each(['STAFF', 'CUSTOMER'])('POST → 403 for %s, backend never called', async (role) => {
    setupActiveGuardMock(httpService);
    const jwt = role === 'STAFF' ? makeStaffJwt(jwtService) : makeCustomerJwt(jwtService);

    const res = await discard({ confirmSlug: 'lava-rapido' }, jwt);

    expect(res.status).toBe(403);
    expect(backendHttpService.post).not.toHaveBeenCalled();
  });

  it('POST → 200 for a MANAGER: forwards only the typed slug and returns the purgeAt', async () => {
    setupActiveGuardMock(httpService);
    backendHttpService.post.mockResolvedValueOnce({ purgeAt: '2026-12-22T14:00:00.000Z' });

    const res = await discard(
      { confirmSlug: 'lava-rapido', tenantId: 'smuggled' },
      makeManagerJwt(jwtService),
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ purgeAt: '2026-12-22T14:00:00.000Z' });
    expect(backendHttpService.post).toHaveBeenCalledWith('/billing/discard', {
      confirmSlug: 'lava-rapido',
    });
  });

  it.each([
    ['no body', {}],
    ['an empty slug', { confirmSlug: '' }],
    ['a slug that is not a string', { confirmSlug: 7 }],
  ])('POST → 400 for %s, backend never called', async (_label, body) => {
    setupActiveGuardMock(httpService);

    const res = await discard(body, makeManagerJwt(jwtService));

    expect(res.status).toBe(400);
    expect(backendHttpService.post).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'BILLING_SLUG_CONFIRMATION_MISMATCH', HttpStatus.BAD_REQUEST],
    [409, 'BILLING_DISCARD_NOT_ALLOWED', HttpStatus.CONFLICT],
    [409, 'BILLING_PURGE_IN_PROGRESS', HttpStatus.CONFLICT],
  ])('POST forwards the backend %i %s refusal as it came', async (status, code, httpStatus) => {
    setupActiveGuardMock(httpService);
    backendHttpService.post.mockRejectedValueOnce(
      new HttpException(
        { type: 'about:blank', title: 'refused', status, code, detail: 'refused' },
        httpStatus,
      ),
    );

    const res = await discard({ confirmSlug: 'lava-rapido' }, makeManagerJwt(jwtService));

    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ code });
  });
});
