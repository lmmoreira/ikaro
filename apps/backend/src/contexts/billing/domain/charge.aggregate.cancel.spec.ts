import { ChargeBuilder } from '../../../test/builders/billing';
import { IllegalChargeTransitionError } from './errors/illegal-charge-transition.error';

// `cancelLocally` is the local half of cancelling an unpaid charge, shared by the plan save, the
// status sweep, the manager's cancel and reactivate and the operator's exempt.
describe('Charge.cancelLocally', () => {
  it('cancels an open charge the provider knows and flags it for the provider cancel', () => {
    const charge = new ChargeBuilder().withProviderReady('ASAAS', 'pay_1').build();

    expect(charge.cancelLocally()).toBe(true);

    expect(charge.status).toBe('CANCELED');
    expect(charge.providerCancelPending).toBe(true);
  });

  it('cancels an open charge the provider never saw without a flag (nothing to cancel there)', () => {
    const charge = new ChargeBuilder().build();

    expect(charge.cancelLocally()).toBe(false);

    expect(charge.status).toBe('CANCELED');
    expect(charge.providerCancelPending).toBe(false);
  });

  it.each(['PENDING', 'OVERDUE'] as const)('cancels a %s charge', (status) => {
    const charge = new ChargeBuilder().withStatus(status).build();

    charge.cancelLocally();

    expect(charge.status).toBe('CANCELED');
  });

  it('never re-flags a charge that was already cancelled and whose provider cancel is done', () => {
    const charge = new ChargeBuilder()
      .withProviderReady('ASAAS', 'pay_1')
      .withStatus('CANCELED')
      .withProviderCancelPending(false)
      .build();

    expect(charge.cancelLocally()).toBe(false);

    expect(charge.providerCancelPending).toBe(false);
  });

  it.each(['PAID', 'REFUNDED', 'CHARGEBACK'] as const)(
    'refuses a %s charge: a settled charge is never cancelled',
    (status) => {
      const charge = new ChargeBuilder().withStatus(status).build();

      expect(() => charge.cancelLocally()).toThrow(IllegalChargeTransitionError);
    },
  );
});
