import { ReconcileOneChargeUseCase } from './reconcile-one-charge.use-case';
import type { ChargeProviderSyncService } from '../services/charge-provider-sync.service';

describe('ReconcileOneChargeUseCase', () => {
  const input = {
    tenantId: 'tenant-1',
    chargeId: 'charge-1',
    correlationId: 'corr-1',
    scope: 'FULL' as const,
  };

  it('reads and applies one charge through the shared sync service and returns what it did', async () => {
    const sync = {
      sync: jest.fn().mockResolvedValue({ outcome: 'APPLIED', merchantProfileKey: 'BRL_FAKE' }),
    } as unknown as jest.Mocked<ChargeProviderSyncService>;

    const result = await new ReconcileOneChargeUseCase(sync).execute(input);

    // The daily pass is the origin the drift alert counts; the payment-return refresh passes REFRESH.
    expect(sync.sync).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      chargeId: 'charge-1',
      correlationId: 'corr-1',
      origin: 'RECONCILE_FULL',
    });
    expect(result).toEqual({ outcome: 'APPLIED', merchantProfileKey: 'BRL_FAKE' });
  });

  it('the hourly at-risk pass is its own origin: the drift alert does not count it', async () => {
    const sync = {
      sync: jest.fn().mockResolvedValue({ outcome: 'NO_CHANGE', merchantProfileKey: 'BRL_FAKE' }),
    } as unknown as jest.Mocked<ChargeProviderSyncService>;

    await new ReconcileOneChargeUseCase(sync).execute({ ...input, scope: 'AT_RISK' });

    expect(sync.sync).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'RECONCILE_AT_RISK' }),
    );
  });

  it('a failed read propagates, so the job can count that charge and go on with the others', async () => {
    const sync = {
      sync: jest.fn().mockRejectedValue(new Error('provider down')),
    } as unknown as jest.Mocked<ChargeProviderSyncService>;

    await expect(new ReconcileOneChargeUseCase(sync).execute(input)).rejects.toThrow(
      'provider down',
    );
  });
});
