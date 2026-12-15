import { ChargeBuilder } from '../../../test/builders/billing';
import type { ChargeStatus } from './charge.aggregate';
import { ChargeInvariantError } from './errors/billing-domain.error';
import { IllegalChargeTransitionError } from './errors/illegal-charge-transition.error';

const EXPIRES = new Date('2026-06-01T00:00:00Z');
const NOW = new Date('2026-03-02T12:00:00Z');

describe('Charge — provider creation, cancel flag and payment return', () => {
  describe('markCreationReady', () => {
    it('stores the provider with the id, link and expiry, and marks the creation READY', () => {
      const charge = new ChargeBuilder().build();

      charge.markCreationReady('ASAAS', 'pay_1', 'https://pay.example/1', EXPIRES);

      expect(charge.provider).toBe('ASAAS');
      expect(charge.providerChargeId).toBe('pay_1');
      expect(charge.paymentUrl).toBe('https://pay.example/1');
      expect(charge.paymentUrlExpiresAt).toBe(EXPIRES);
      expect(charge.providerCreationStatus).toBe('READY');
      expect(charge.status).toBe('PENDING');
    });

    it.each(['PAID', 'CANCELED'] as ChargeStatus[])(
      'is legal on a %s charge (a webhook landed first) and never touches the status',
      (status) => {
        const charge = new ChargeBuilder().withStatus(status).build();

        charge.markCreationReady('ASAAS', 'pay_1', 'https://pay.example/1', null);

        expect(charge.status).toBe(status);
        expect(charge.providerChargeId).toBe('pay_1');
        expect(charge.providerCreationStatus).toBe('READY');
      },
    );

    it('raises ChargeIssued once, with the link, when it is given a notice', () => {
      const charge = new ChargeBuilder().build();

      charge.markCreationReady('ASAAS', 'pay_1', 'https://pay.example/1', EXPIRES, {
        correlationId: 'corr-1',
        recipientEmail: 'billing@acme.test',
      });

      const events = charge.clearDomainEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        correlationId: 'corr-1',
        data: {
          chargeId: charge.id,
          kind: 'PERIOD',
          dueDate: charge.dueDate.value,
          amountMinor: charge.amount.amountMinor,
          currency: 'BRL',
          paymentUrl: 'https://pay.example/1',
          recipientEmail: 'billing@acme.test',
        },
      });
    });

    it('raises nothing without a notice, and not again on an idempotent repeat', () => {
      const charge = new ChargeBuilder().build();
      const notice = { correlationId: 'corr-1', recipientEmail: null };

      charge.markCreationReady('ASAAS', 'pay_1', 'https://pay.example/1', EXPIRES);
      expect(charge.clearDomainEvents()).toHaveLength(0);

      const other = new ChargeBuilder().build();
      other.markCreationReady('ASAAS', 'pay_2', 'https://pay.example/2', EXPIRES, notice);
      other.clearDomainEvents();
      other.markCreationReady('ASAAS', 'pay_2', 'https://pay.example/2', EXPIRES, notice);
      expect(other.clearDomainEvents()).toHaveLength(0);
    });

    it.each(['PAID', 'CANCELED'] as ChargeStatus[])(
      'raises no ChargeIssued for a %s charge: it is stored but nobody is told to pay it',
      (status) => {
        const charge = new ChargeBuilder().withStatus(status).build();

        charge.markCreationReady('ASAAS', 'pay_1', 'https://pay.example/1', EXPIRES, {
          correlationId: 'corr-1',
          recipientEmail: null,
        });

        expect(charge.providerCreationStatus).toBe('READY');
        expect(charge.clearDomainEvents()).toHaveLength(0);
      },
    );

    it('is idempotent for the same provider charge', () => {
      const charge = new ChargeBuilder().build();
      charge.markCreationReady('ASAAS', 'pay_1', 'https://pay.example/1', null);

      expect(() =>
        charge.markCreationReady('ASAAS', 'pay_1', 'https://pay.example/1', null),
      ).not.toThrow();
    });

    it('rejects a second, different provider charge', () => {
      const charge = new ChargeBuilder().withProviderReady('ASAAS', 'pay_1').build();

      expect(() => charge.markCreationReady('ASAAS', 'pay_2', 'https://x', null)).toThrow(
        IllegalChargeTransitionError,
      );
    });

    it('rejects an empty provider charge id', () => {
      expect(() =>
        new ChargeBuilder().build().markCreationReady('ASAAS', ' ', 'https://x', null),
      ).toThrow(ChargeInvariantError);
    });
  });

  describe('markCreationFailed', () => {
    it('records nothing on the charge: it stays PENDING and the attempt count is the claim’s', () => {
      const charge = new ChargeBuilder().withCreationAttempts(1, NOW).build();

      charge.markCreationFailed();

      expect(charge.providerCreationStatus).toBe('PENDING');
      expect(charge.providerCreationAttempts).toBe(1);
      expect(charge.providerCreationLastAttemptAt).toBe(NOW);
    });

    it('provider_creation_status FAILED is unreachable in M26', () => {
      const charge = new ChargeBuilder().build();

      charge.markCreationFailed();
      charge.markCreationFailed();

      expect(charge.providerCreationStatus).not.toBe('FAILED');
    });

    it('is illegal once the creation is READY', () => {
      const charge = new ChargeBuilder().withProviderReady('ASAAS', 'pay_1').build();

      expect(() => charge.markCreationFailed()).toThrow(IllegalChargeTransitionError);
    });
  });

  describe('markCreationResolved and markCreationAbandoned (TD64)', () => {
    const ambiguous = () => new ChargeBuilder().withStatus('CANCELED').build();

    it('markCreationResolved stores the provider and its id, with no link, no event and the status untouched', () => {
      const charge = ambiguous();

      charge.markCreationResolved('ASAAS', 'pay_found');

      expect(charge.provider).toBe('ASAAS');
      expect(charge.providerChargeId).toBe('pay_found');
      expect(charge.providerCreationStatus).toBe('READY');
      expect(charge.paymentUrl).toBeNull();
      expect(charge.status).toBe('CANCELED');
      expect(charge.domainEvents).toEqual([]);
    });

    it('markCreationResolved repeated with the same id is a no-op, another id is illegal', () => {
      const charge = ambiguous();
      charge.markCreationResolved('ASAAS', 'pay_found');

      expect(() => charge.markCreationResolved('ASAAS', 'pay_found')).not.toThrow();
      expect(() => charge.markCreationResolved('ASAAS', 'pay_other')).toThrow(
        IllegalChargeTransitionError,
      );
    });

    it('markCreationResolved rejects an empty provider id', () => {
      expect(() => ambiguous().markCreationResolved('ASAAS', ' ')).toThrow(ChargeInvariantError);
    });

    it('markCreationAbandoned makes the creation FAILED and a repeat is a no-op', () => {
      const charge = ambiguous();

      charge.markCreationAbandoned();
      charge.markCreationAbandoned();

      expect(charge.providerCreationStatus).toBe('FAILED');
      expect(charge.providerChargeId).toBeNull();
      expect(charge.status).toBe('CANCELED');
    });

    it.each(['PENDING', 'OVERDUE', 'PAID'] as ChargeStatus[])(
      'both are illegal on a %s charge (only a cancelled charge can be ambiguous)',
      (status) => {
        const charge = new ChargeBuilder().withStatus(status).build();

        expect(() => charge.markCreationAbandoned()).toThrow(IllegalChargeTransitionError);
        expect(() => charge.markCreationResolved('ASAAS', 'pay_1')).toThrow(
          IllegalChargeTransitionError,
        );
      },
    );

    it('both are illegal on a cancelled charge whose creation already completed', () => {
      const charge = new ChargeBuilder()
        .withStatus('CANCELED')
        .withProviderReady('ASAAS', 'pay_known')
        .build();

      expect(() => charge.markCreationAbandoned()).toThrow(IllegalChargeTransitionError);
      expect(() => charge.markCreationResolved('ASAAS', 'pay_other')).toThrow(
        IllegalChargeTransitionError,
      );
    });
  });

  describe('recordPaymentReturn', () => {
    it('keeps the first return: a later one does not push the settlement margin out', () => {
      const charge = new ChargeBuilder().build();

      charge.recordPaymentReturn(NOW);
      charge.recordPaymentReturn(new Date('2026-03-09T00:00:00Z'));

      expect(charge.paymentReturnSeenAt).toBe(NOW);
    });
  });

  describe('provider cancel flag', () => {
    it('is set and cleared on a CANCELED charge', () => {
      const charge = new ChargeBuilder().withStatus('CANCELED').build();

      charge.markProviderCancelPending();
      expect(charge.providerCancelPending).toBe(true);

      charge.clearProviderCancelPending();
      expect(charge.providerCancelPending).toBe(false);
    });

    it.each(['PENDING', 'OVERDUE', 'PAID', 'REFUNDED', 'CHARGEBACK'] as ChargeStatus[])(
      'cannot be set on a %s charge',
      (status) => {
        const charge = new ChargeBuilder().withStatus(status).build();

        expect(() => charge.markProviderCancelPending()).toThrow(IllegalChargeTransitionError);
      },
    );

    it('clearing an unset flag is a no-op on any status', () => {
      const charge = new ChargeBuilder().withStatus('PAID').build();

      expect(() => charge.clearProviderCancelPending()).not.toThrow();
    });

    it('a flag still set on a charge that is not CANCELED cannot be cleared by hand', () => {
      const charge = new ChargeBuilder().withStatus('PAID').withProviderCancelPending().build();

      expect(() => charge.clearProviderCancelPending()).toThrow(IllegalChargeTransitionError);
    });
  });

  describe('persistence bookkeeping', () => {
    it('markPersisted moves the version the next save is checked against', () => {
      const charge = new ChargeBuilder().withVersion(undefined).build();
      expect(charge.version).toBeUndefined();

      charge.markPersisted(0);

      expect(charge.version).toBe(0);
    });

    it('open is true for PENDING and OVERDUE only', () => {
      const open = (status: ChargeStatus): boolean =>
        new ChargeBuilder().withStatus(status).build().open;

      expect([open('PENDING'), open('OVERDUE'), open('PAID'), open('CANCELED')]).toEqual([
        true,
        true,
        false,
        false,
      ]);
    });
  });
  describe('markCreationReadyForPurge (M27-S03b)', () => {
    it.each(['PENDING', 'PAID', 'CANCELED'] as ChargeStatus[])(
      'stores the provider and the id with no link and no event on a %s charge, and never touches the status',
      (status) => {
        const charge = new ChargeBuilder().withStatus(status).build();

        charge.markCreationReadyForPurge('ASAAS', 'pay_1');

        expect(charge.provider).toBe('ASAAS');
        expect(charge.providerChargeId).toBe('pay_1');
        expect(charge.paymentUrl).toBeNull();
        expect(charge.paymentUrlExpiresAt).toBeNull();
        expect(charge.providerCreationStatus).toBe('READY');
        expect(charge.status).toBe(status);
        expect(charge.clearDomainEvents()).toEqual([]);
      },
    );

    it('a repeat of the same provider and id is a no-op; a different id is a second provider charge', () => {
      const charge = new ChargeBuilder().build();
      charge.markCreationReadyForPurge('ASAAS', 'pay_1');

      expect(() => charge.markCreationReadyForPurge('ASAAS', 'pay_1')).not.toThrow();
      expect(() => charge.markCreationReadyForPurge('ASAAS', 'pay_2')).toThrow(
        IllegalChargeTransitionError,
      );
    });

    it('rejects an empty provider charge id', () => {
      expect(() => new ChargeBuilder().build().markCreationReadyForPurge('ASAAS', ' ')).toThrow(
        ChargeInvariantError,
      );
    });
  });
});
