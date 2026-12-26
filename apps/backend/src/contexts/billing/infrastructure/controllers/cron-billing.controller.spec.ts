import { HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NO_FEATURE_GATE_KEY, SUSPENSION_ACCESS_KEY } from '@ikaro/nestjs-http';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import {
  CRON_BILLING_ISSUE_CHARGES_TRIGGER,
  CRON_BILLING_PROVIDER_EVENTS_PURGE_TRIGGER,
  CRON_BILLING_RECONCILE_TRIGGER,
  CRON_BILLING_REMINDERS_TRIGGER,
  CRON_BILLING_SELF_HEAL_TRIGGER,
  CRON_BILLING_STATUS_SWEEP_TRIGGER,
  CRON_BILLING_TENANT_PURGE_TRIGGER,
} from '../events/cron-trigger-names.constants';
import { CronBillingController } from './cron-billing.controller';

describe('CronBillingController', () => {
  let controller: CronBillingController;
  let triggerBus: InMemoryEventBus;

  beforeEach(() => {
    triggerBus = new InMemoryEventBus();
    controller = new CronBillingController(triggerBus);
  });

  it('is open to every tenant status and to no feature gate: the crons reach suspended tenants', () => {
    const reflector = new Reflector();

    expect(reflector.get(NO_FEATURE_GATE_KEY, CronBillingController)).toBe(true);
    expect(reflector.get(SUSPENSION_ACCESS_KEY, CronBillingController)).toBe('ANY_AUTHENTICATED');
  });

  describe('POST /cron/billing-issue-charges', () => {
    it('returns { ok: true }', async () => {
      await expect(controller.issueCharges()).resolves.toEqual({ ok: true });
    });

    it('publishes the cron-billing-issue-charges trigger', async () => {
      await controller.issueCharges();

      expect(triggerBus.publishedTriggers).toEqual([CRON_BILLING_ISSUE_CHARGES_TRIGGER]);
    });
  });

  describe('POST /cron/billing-status-sweep', () => {
    it('answers exactly 200', () => {
      expect(Reflect.getMetadata('__httpCode__', CronBillingController.prototype.statusSweep)).toBe(
        HttpStatus.OK,
      );
    });

    it('returns { ok: true }', async () => {
      await expect(controller.statusSweep()).resolves.toEqual({ ok: true });
    });

    it('publishes the cron-billing-status-sweep trigger and no other', async () => {
      await controller.statusSweep();

      expect(triggerBus.publishedTriggers).toEqual([CRON_BILLING_STATUS_SWEEP_TRIGGER]);
      expect(CRON_BILLING_STATUS_SWEEP_TRIGGER).toBe('cron-billing-status-sweep');
    });
  });

  describe('POST /cron/billing-reconcile', () => {
    it('answers exactly 200', () => {
      expect(Reflect.getMetadata('__httpCode__', CronBillingController.prototype.reconcile)).toBe(
        HttpStatus.OK,
      );
    });

    it('returns { ok: true }', async () => {
      await expect(controller.reconcile()).resolves.toEqual({ ok: true });
    });

    it('publishes the cron-billing-reconcile trigger and no other', async () => {
      await controller.reconcile();

      expect(triggerBus.publishedTriggers).toEqual([CRON_BILLING_RECONCILE_TRIGGER]);
      expect(CRON_BILLING_RECONCILE_TRIGGER).toBe('cron-billing-reconcile');
    });
  });

  describe('POST /cron/billing-self-heal', () => {
    it('answers exactly 200', () => {
      expect(Reflect.getMetadata('__httpCode__', CronBillingController.prototype.selfHeal)).toBe(
        HttpStatus.OK,
      );
    });

    it('returns { ok: true }', async () => {
      await expect(controller.selfHeal()).resolves.toEqual({ ok: true });
    });

    it('publishes the cron-billing-self-heal trigger and no other', async () => {
      await controller.selfHeal();

      expect(triggerBus.publishedTriggers).toEqual([CRON_BILLING_SELF_HEAL_TRIGGER]);
      expect(CRON_BILLING_SELF_HEAL_TRIGGER).toBe('cron-billing-self-heal');
    });
  });

  describe('POST /cron/billing-reminders', () => {
    it('answers exactly 200', () => {
      expect(Reflect.getMetadata('__httpCode__', CronBillingController.prototype.reminders)).toBe(
        HttpStatus.OK,
      );
    });

    it('returns { ok: true }', async () => {
      await expect(controller.reminders()).resolves.toEqual({ ok: true });
    });

    it('publishes the cron-billing-reminders trigger and no other', async () => {
      await controller.reminders();

      expect(triggerBus.publishedTriggers).toEqual([CRON_BILLING_REMINDERS_TRIGGER]);
      expect(CRON_BILLING_REMINDERS_TRIGGER).toBe('cron-billing-reminders');
    });
  });

  describe('POST /cron/billing-provider-events-purge', () => {
    it('answers exactly 200', () => {
      expect(
        Reflect.getMetadata('__httpCode__', CronBillingController.prototype.providerEventsPurge),
      ).toBe(HttpStatus.OK);
    });

    it('returns { ok: true }', async () => {
      await expect(controller.providerEventsPurge()).resolves.toEqual({ ok: true });
    });

    it('publishes the cron-billing-provider-events-purge trigger and no other', async () => {
      await controller.providerEventsPurge();

      expect(triggerBus.publishedTriggers).toEqual([CRON_BILLING_PROVIDER_EVENTS_PURGE_TRIGGER]);
      expect(CRON_BILLING_PROVIDER_EVENTS_PURGE_TRIGGER).toBe('cron-billing-provider-events-purge');
    });
  });

  describe('POST /cron/billing-tenant-purge', () => {
    it('answers exactly 200', () => {
      expect(Reflect.getMetadata('__httpCode__', CronBillingController.prototype.tenantPurge)).toBe(
        HttpStatus.OK,
      );
    });

    it('returns { ok: true }', async () => {
      await expect(controller.tenantPurge()).resolves.toEqual({ ok: true });
    });

    it('publishes the cron-billing-tenant-purge trigger and no other', async () => {
      await controller.tenantPurge();

      expect(triggerBus.publishedTriggers).toEqual([CRON_BILLING_TENANT_PURGE_TRIGGER]);
      expect(CRON_BILLING_TENANT_PURGE_TRIGGER).toBe('cron-billing-tenant-purge');
    });
  });
});
