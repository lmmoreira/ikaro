import type { BackendHttpService } from '../../shared/http/backend-http.service';
import { BillingOperatorController } from './billing-operator.controller';

const TENANT = '30000000-0000-4000-8000-0000000000aa';
const STATE = {
  status: 'SUSPENDED',
  suspensionReason: 'OPERATOR',
  exempt: false,
  graceUntil: null,
};

// The route-level rules (roles, validation, status codes) are in the component spec; this one pins
// what the controller itself does: forward to the backend path, and parse the answer.
describe('BillingOperatorController', () => {
  const http = { get: jest.fn(), post: jest.fn(), put: jest.fn() };
  let controller: BillingOperatorController;

  beforeEach(() => {
    for (const fn of Object.values(http)) fn.mockReset();
    controller = new BillingOperatorController(http as unknown as BackendHttpService);
  });

  it('suspend forwards the body to the backend suspend route and returns its state', async () => {
    http.post.mockResolvedValue({ ...STATE, extra: 'dropped' });

    const result = await controller.suspend(TENANT, { reason: 'abuse' });

    expect(http.post).toHaveBeenCalledWith(`/billing/operator/accounts/${TENANT}/suspend`, {
      reason: 'abuse',
    });
    expect(result).toEqual(STATE);
  });

  it('exempt uses PUT, the others POST', async () => {
    http.put.mockResolvedValue({ ...STATE, exempt: true });

    await controller.exempt(TENANT, { reason: 'x', exempt: true });

    expect(http.put).toHaveBeenCalledWith(`/billing/operator/accounts/${TENANT}/exempt`, {
      reason: 'x',
      exempt: true,
    });
    expect(http.post).not.toHaveBeenCalled();
  });

  it.each([
    ['dryRun=true', 'true', '/billing/operator/prices/adjust?dryRun=true'],
    ['no dryRun', undefined, '/billing/operator/prices/adjust'],
  ])('adjust with %s calls %s', async (_label, dryRun, url) => {
    http.post.mockResolvedValue({});

    await controller
      .adjust({ dryRun } as never, { countryCode: 'BR' } as never)
      .catch(() => undefined);

    expect(http.post).toHaveBeenCalledWith(url, { countryCode: 'BR' });
  });

  it('NEGATIVE: an answer that does not have the declared shape is not passed on', async () => {
    http.post.mockResolvedValue({ unexpected: true });

    await expect(controller.suspend(TENANT, { reason: 'abuse' })).rejects.toBeDefined();
  });

  it('schedule builds the per-price path and the dry-run query', async () => {
    http.post.mockResolvedValue({});

    await controller
      .schedule(
        { featureKey: 'CHATBOT', countryCode: 'BR', tier: 'PLUS' } as never,
        { dryRun: 'true' } as never,
        { amountMinor: 7900 } as never,
      )
      .catch(() => undefined);

    expect(http.post).toHaveBeenCalledWith(
      '/billing/operator/prices/CHATBOT/BR/PLUS/versions?dryRun=true',
      { amountMinor: 7900 },
    );
  });
});
