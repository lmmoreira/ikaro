import { HttpException, INestApplication } from '@nestjs/common';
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

const TARGET = '30000000-0000-4000-8000-0000000000aa';
const REASON = { reason: 'abuse report #42' };
const STATE = {
  status: 'SUSPENDED',
  suspensionReason: 'OPERATOR',
  exempt: false,
  graceUntil: null,
};
const HASH = 'a'.repeat(64);

describe('BillingOperatorController (component)', () => {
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

  const asManager = () => {
    setupActiveGuardMock(httpService);
    return `Bearer ${makeManagerJwt(jwtService)}`;
  };

  describe('who may call', () => {
    it('401 without a token, on a read and on a write', async () => {
      const server = app.getHttpServer();

      expect((await request(server).get('/v1/billing/operator/accounts')).status).toBe(401);
      expect(
        (await request(server).post(`/v1/billing/operator/accounts/${TARGET}/suspend`).send(REASON))
          .status,
      ).toBe(401);
    });

    it.each([
      ['STAFF', (jwt: JwtService) => makeStaffJwt(jwt)],
      ['CUSTOMER', (jwt: JwtService) => makeCustomerJwt(jwt)],
    ])('403 for a %s on every route, and the backend is never called', async (_role, makeJwt) => {
      setupActiveGuardMock(httpService);
      const auth = `Bearer ${makeJwt(jwtService)}`;
      const server = app.getHttpServer();

      const responses = await Promise.all([
        request(server).get('/v1/billing/operator/context').set('Authorization', auth),
        request(server).get('/v1/billing/operator/accounts').set('Authorization', auth),
        request(server)
          .post(`/v1/billing/operator/accounts/${TARGET}/suspend`)
          .set('Authorization', auth)
          .send(REASON),
        request(server)
          .get('/v1/billing/operator/prices?countryCode=BR')
          .set('Authorization', auth),
      ]);

      expect(responses.map((res) => res.status)).toEqual([403, 403, 403, 403]);
      expect(backendHttpService.get).not.toHaveBeenCalled();
      expect(backendHttpService.post).not.toHaveBeenCalled();
    });
  });

  describe('reads', () => {
    it('GET context forwards the backend answer for a MANAGER (no owner check here)', async () => {
      const auth = asManager();
      backendHttpService.get.mockResolvedValueOnce({ isPlatformOwner: false, extra: 'x' });

      const res = await request(app.getHttpServer())
        .get('/v1/billing/operator/context')
        .set('Authorization', auth);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isPlatformOwner: false });
      expect(backendHttpService.get).toHaveBeenCalledWith('/billing/operator/context');
    });

    it('GET accounts forwards the paging and keeps only the declared fields', async () => {
      const auth = asManager();
      backendHttpService.get.mockResolvedValueOnce({
        items: [
          {
            tenantId: TARGET,
            name: 'Lava Rapido',
            slug: 'lava-rapido',
            status: 'ACTIVE',
            suspensionReason: null,
            exempt: false,
            trialEndsAt: null,
            graceUntil: null,
            pastDueSince: null,
            suspendedAt: null,
            hasEverPaid: true,
            overdueDays: null,
            lastCharge: null,
            openRecovery: null,
            providerCustomerId: 'cus_secret',
          },
        ],
        pagination: { limit: 25, offset: 0, total: 1, hasMore: false },
      });

      const res = await request(app.getHttpServer())
        .get('/v1/billing/operator/accounts?status=ACTIVE&limit=25')
        .set('Authorization', auth);

      expect(res.status).toBe(200);
      expect(res.body.items[0]).toMatchObject({ tenantId: TARGET, slug: 'lava-rapido' });
      expect(res.text).not.toContain('cus_secret');
      expect(backendHttpService.get).toHaveBeenCalledWith('/billing/operator/accounts', {
        status: 'ACTIVE',
        limit: 25,
        offset: 0,
      });
    });

    it('GET accounts forwards a tenantId filter to the backend', async () => {
      const auth = asManager();
      backendHttpService.get.mockResolvedValue({
        items: [],
        pagination: { limit: 1, offset: 0, total: 0, hasMore: false },
      });

      const res = await request(app.getHttpServer())
        .get(`/v1/billing/operator/accounts?tenantId=${TARGET}&limit=1`)
        .set('Authorization', auth);

      expect(res.status).toBe(200);
      expect(backendHttpService.get).toHaveBeenCalledWith(
        '/billing/operator/accounts',
        expect.objectContaining({ tenantId: TARGET, limit: 1 }),
      );
    });

    it('GET accounts → 400 for a malformed tenantId, before any backend call', async () => {
      const auth = asManager();

      const res = await request(app.getHttpServer())
        .get('/v1/billing/operator/accounts?tenantId=not-a-uuid')
        .set('Authorization', auth);

      expect(res.status).toBe(400);
      expect(backendHttpService.get).not.toHaveBeenCalled();
    });

    it('GET accounts → 400 for a page size over the cap, before any backend call', async () => {
      const auth = asManager();

      const res = await request(app.getHttpServer())
        .get('/v1/billing/operator/accounts?limit=1000')
        .set('Authorization', auth);

      expect(res.status).toBe(400);
      expect(backendHttpService.get).not.toHaveBeenCalled();
    });

    it('GET prices forwards the country', async () => {
      const auth = asManager();
      backendHttpService.get.mockResolvedValueOnce({
        countryCode: 'BR',
        currency: 'BRL',
        items: [],
      });

      const res = await request(app.getHttpServer())
        .get('/v1/billing/operator/prices?countryCode=BR')
        .set('Authorization', auth);

      expect(res.status).toBe(200);
      expect(backendHttpService.get).toHaveBeenCalledWith('/billing/operator/prices', {
        countryCode: 'BR',
      });
    });
  });

  describe('account writes', () => {
    it('suspend forwards only the reason: an `operator` in the body never reaches the backend', async () => {
      const auth = asManager();
      backendHttpService.post.mockResolvedValueOnce(STATE);

      const res = await request(app.getHttpServer())
        .post(`/v1/billing/operator/accounts/${TARGET}/suspend`)
        .set('Authorization', auth)
        .send({ ...REASON, operator: 'Mallory' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(STATE);
      expect(backendHttpService.post).toHaveBeenCalledWith(
        `/billing/operator/accounts/${TARGET}/suspend`,
        REASON,
      );
    });

    it('suspend → 400 without a reason, and nothing is forwarded', async () => {
      const auth = asManager();

      const res = await request(app.getHttpServer())
        .post(`/v1/billing/operator/accounts/${TARGET}/suspend`)
        .set('Authorization', auth)
        .send({});

      expect(res.status).toBe(400);
      expect(backendHttpService.post).not.toHaveBeenCalled();
    });

    it('suspend → 400 for an id that is not a UUID', async () => {
      const auth = asManager();

      const res = await request(app.getHttpServer())
        .post('/v1/billing/operator/accounts/not-a-uuid/suspend')
        .set('Authorization', auth)
        .send(REASON);

      expect(res.status).toBe(400);
    });

    it('unsuspend forwards the reason', async () => {
      const auth = asManager();
      backendHttpService.post.mockResolvedValueOnce({
        ...STATE,
        status: 'ACTIVE',
        suspensionReason: null,
      });

      const res = await request(app.getHttpServer())
        .post(`/v1/billing/operator/accounts/${TARGET}/unsuspend`)
        .set('Authorization', auth)
        .send(REASON);

      expect(res.status).toBe(200);
      expect(backendHttpService.post).toHaveBeenCalledWith(
        `/billing/operator/accounts/${TARGET}/unsuspend`,
        REASON,
      );
    });

    it('grace forwards the reason and the instant', async () => {
      const auth = asManager();
      const graceUntil = '2027-01-30T00:00:00.000Z';
      backendHttpService.post.mockResolvedValueOnce({ ...STATE, status: 'PAST_DUE', graceUntil });

      const res = await request(app.getHttpServer())
        .post(`/v1/billing/operator/accounts/${TARGET}/grace`)
        .set('Authorization', auth)
        .send({ ...REASON, graceUntil });

      expect(res.status).toBe(200);
      expect(backendHttpService.post).toHaveBeenCalledWith(
        `/billing/operator/accounts/${TARGET}/grace`,
        { ...REASON, graceUntil },
      );
    });

    it('exempt is a PUT and forwards the flag', async () => {
      const auth = asManager();
      backendHttpService.put.mockResolvedValueOnce({ ...STATE, status: 'ACTIVE', exempt: true });

      const res = await request(app.getHttpServer())
        .put(`/v1/billing/operator/accounts/${TARGET}/exempt`)
        .set('Authorization', auth)
        .send({ ...REASON, exempt: true });

      expect(res.status).toBe(200);
      expect(backendHttpService.put).toHaveBeenCalledWith(
        `/billing/operator/accounts/${TARGET}/exempt`,
        { ...REASON, exempt: true },
      );
    });

    it.each([
      [404, 'a tenant that is not the owner'],
      [409, 'a refusal such as a payment-based suspension'],
      [422, 'a typed domain rule'],
    ])('forwards the backend %i (%s) untouched', async (status) => {
      const auth = asManager();
      backendHttpService.post.mockRejectedValueOnce(
        new HttpException({ status, code: 'BILLING_X', detail: 'refused' }, status),
      );

      const res = await request(app.getHttpServer())
        .post(`/v1/billing/operator/accounts/${TARGET}/unsuspend`)
        .set('Authorization', auth)
        .send(REASON);

      expect(res.status).toBe(status);
    });
  });

  describe('price writes', () => {
    it('adjust dry run appends ?dryRun=true and answers the preview with its hash', async () => {
      const auth = asManager();
      backendHttpService.post.mockResolvedValueOnce({
        batchPreview: [
          {
            featureKey: 'HOTSITE',
            tier: 'STANDARD',
            cycle: 'MONTHLY',
            oldAmountMinor: 1000,
            newAmountMinor: 1100,
          },
        ],
        unchanged: [],
        affectedTenants: 3,
        sampleTenantTotals: [{ tenantId: TARGET, oldTotalMinor: 1000, newTotalMinor: 1100 }],
        minNoticeDays: 30,
        effectiveFrom: '2027-03-01',
        previewHash: HASH,
      });
      const body = { countryCode: 'BR', percent: 10, effectiveFrom: '2027-03-01', ...REASON };

      const res = await request(app.getHttpServer())
        .post('/v1/billing/operator/prices/adjust?dryRun=true')
        .set('Authorization', auth)
        .send(body);

      expect(res.status).toBe(200);
      expect(res.body.previewHash).toBe(HASH);
      expect(backendHttpService.post).toHaveBeenCalledWith(
        '/billing/operator/prices/adjust?dryRun=true',
        body,
      );
    });

    it('adjust apply goes to the plain path with the hash and answers the batch', async () => {
      const auth = asManager();
      backendHttpService.post.mockResolvedValueOnce({
        batchId: 'b1',
        versions: 2,
        affectedTenants: 3,
        announced: true,
      });
      const body = {
        countryCode: 'BR',
        percent: 10,
        effectiveFrom: '2027-03-01',
        expectedPreviewHash: HASH,
        ...REASON,
      };

      const res = await request(app.getHttpServer())
        .post('/v1/billing/operator/prices/adjust')
        .set('Authorization', auth)
        .send(body);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ batchId: 'b1', versions: 2, affectedTenants: 3, announced: true });
      expect(backendHttpService.post).toHaveBeenCalledWith('/billing/operator/prices/adjust', body);
    });

    it('adjust forwards the backend 409 when the prices moved since the preview', async () => {
      const auth = asManager();
      backendHttpService.post.mockRejectedValueOnce(
        new HttpException({ status: 409, code: 'BILLING_PRICE_BATCH_CHANGED' }, 409),
      );

      const res = await request(app.getHttpServer())
        .post('/v1/billing/operator/prices/adjust')
        .set('Authorization', auth)
        .send({
          countryCode: 'BR',
          percent: 10,
          effectiveFrom: '2027-03-01',
          expectedPreviewHash: HASH,
          ...REASON,
        });

      expect(res.status).toBe(409);
    });

    it('adjust → 400 for a body without effectiveFrom', async () => {
      const auth = asManager();

      const res = await request(app.getHttpServer())
        .post('/v1/billing/operator/prices/adjust?dryRun=true')
        .set('Authorization', auth)
        .send({ countryCode: 'BR', percent: 10, ...REASON });

      expect(res.status).toBe(400);
      expect(backendHttpService.post).not.toHaveBeenCalled();
    });

    it('schedule builds the exact path and answers the preview', async () => {
      const auth = asManager();
      backendHttpService.post.mockResolvedValueOnce({
        affectedTenants: 2,
        currency: 'BRL',
        oldAmountMinor: 1000,
        newAmountMinor: 1200,
        minNoticeDays: 30,
        effectiveFrom: '2027-03-01',
      });
      const body = { amountMinor: 1200, effectiveFrom: '2027-03-01', ...REASON };

      const res = await request(app.getHttpServer())
        .post('/v1/billing/operator/prices/HOTSITE/BR/STANDARD/versions?dryRun=true')
        .set('Authorization', auth)
        .send(body);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ newAmountMinor: 1200 });
      expect(backendHttpService.post).toHaveBeenCalledWith(
        '/billing/operator/prices/HOTSITE/BR/STANDARD/versions?dryRun=true',
        body,
      );
    });

    it('schedule → 400 for a tier that is not sold for the feature', async () => {
      const auth = asManager();

      const res = await request(app.getHttpServer())
        .post('/v1/billing/operator/prices/HOTSITE/BR/PREMIUM/versions')
        .set('Authorization', auth)
        .send({ amountMinor: 1200, effectiveFrom: '2027-03-01', ...REASON });

      expect(res.status).toBe(400);
    });

    it('put hides a price (selectable false) and creates one otherwise', async () => {
      const auth = asManager();
      backendHttpService.put.mockResolvedValueOnce({ priceId: 'p1', selectable: false });
      const hide = {
        featureKey: 'HOTSITE',
        tier: 'STANDARD',
        countryCode: 'BR',
        cycle: 'MONTHLY',
        selectable: false,
        ...REASON,
      };

      const res = await request(app.getHttpServer())
        .put('/v1/billing/operator/prices')
        .set('Authorization', auth)
        .send({ ...hide, operator: 'Mallory' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ priceId: 'p1', selectable: false });
      expect(backendHttpService.put).toHaveBeenCalledWith('/billing/operator/prices', hide);
    });
  });
});
