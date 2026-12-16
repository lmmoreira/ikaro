import { Inject, Injectable } from '@nestjs/common';
import { Envelope } from '../../domain/envelope';
import { AppLogger } from '../../observability/app-logger';
import { EVENT_BUS_TRANSPORT, IEventBus, SubscribeOptions } from '../../ports/event-bus.port';
import {
  TENANT_ACCESS_PORT,
  type TenantAccess,
  type TenantAccessPort,
} from '../../ports/tenant-access.port';

/**
 * A `skipWhenPurging` subscription could not learn whether the tenant has a purge requested (the
 * access lookup threw or answered `degraded`). Thrown out of the delivery so the transport nacks
 * and redelivers; the handler never runs on an unknown answer (M27-S21).
 */
export class TenantAccessUnavailableError extends Error {
  constructor(consumerName: string, eventId: string, tenantId: string, reason: string) {
    super(
      `Tenant access unavailable for '${consumerName}' (event ${eventId}, tenant ${tenantId}): ${reason}`,
    );
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'TenantAccessUnavailableError';
  }
}

/**
 * The bus handlers inject (`EVENT_BUS`): a decorator over the transport that applies a
 * subscription's {@link SubscribeOptions} when its handler is registered (M25-S21a, UC-125).
 *
 * Why a decorator and not code inside the Pub/Sub adapter: the transport must not depend on
 * Billing. `TENANT_ACCESS_PORT` reaches `OUTBOX_PUBLISHER`, whose relay publishes through the
 * bus, so a transport that asked the access port would close a dependency cycle. Here the
 * transport sits below the gate and the relay, `TRIGGER_BUS` and `PUSHABLE_EVENT_BUS` stay on it.
 *
 * Because the wrapper is applied at `subscribe()`, the pull path, the push path and the in-memory
 * bus all run the same gate, and no handler contains access logic.
 */
@Injectable()
export class GatedEventBus implements IEventBus {
  private readonly logger = new AppLogger(GatedEventBus.name);

  constructor(
    @Inject(EVENT_BUS_TRANSPORT) private readonly transport: IEventBus,
    @Inject(TENANT_ACCESS_PORT) private readonly access: TenantAccessPort,
  ) {}

  publish(event: Envelope): Promise<void> {
    return this.transport.publish(event);
  }

  subscribe<T extends Envelope>(
    eventName: string,
    handler: (event: T) => Promise<void>,
    consumerName: string,
    options?: SubscribeOptions,
  ): void {
    // The default is to run: nothing to check, nothing to wrap, no lookup per delivery.
    if (!options?.skipWhenSuspended && !options?.requires && !options?.skipWhenPurging) {
      this.transport.subscribe(eventName, handler, consumerName);
      return;
    }
    this.transport.subscribe(
      eventName,
      (event: T) => this.deliver(event, handler, consumerName, options),
      consumerName,
    );
  }

  private async deliver<T extends Envelope>(
    event: T,
    handler: (event: T) => Promise<void>,
    consumerName: string,
    options: SubscribeOptions,
  ): Promise<void> {
    // Fail open on an envelope without a tenant (the dead-letter handler's may lack one).
    if (!event.tenantId) return handler(event);

    const access = await this.readAccess(event, consumerName, options);
    // null: the lookup failed and the subscription fails open, so the event is delivered.
    if (!access) return handler(event);
    if (options.skipWhenPurging && this.isPurgeSkip(access, event, consumerName)) return;

    if (this.shouldSkip(access, options)) {
      // Returning normally acknowledges the message: a skipped event is dropped, never replayed.
      this.logger.log('Event skipped for tenant', {
        tenantId: event.tenantId,
        eventId: event.eventId,
        eventName: event.eventName,
        consumerName,
      });
      return;
    }
    return handler(event);
  }

  // The access answer, or null when the lookup failed and the subscription fails open. A
  // purge-aware subscription fails closed instead: an unknown answer must not let a late event
  // write, so the error propagates and the transport nacks (the message is redelivered).
  private async readAccess<T extends Envelope>(
    event: T & { tenantId: string },
    consumerName: string,
    options: SubscribeOptions,
  ): Promise<TenantAccess | null> {
    let access: TenantAccess;
    try {
      access = await this.access.getAccess(event.tenantId);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (options.skipWhenPurging) {
        throw new TenantAccessUnavailableError(consumerName, event.eventId, event.tenantId, reason);
      }
      // Fail open on a lookup error: a Billing read failure must never stop event delivery.
      this.logger.warn('Tenant access lookup failed; delivering the event anyway', {
        tenantId: event.tenantId,
        eventId: event.eventId,
        consumerName,
        error: reason,
      });
      return null;
    }
    if (options.skipWhenPurging && access.degraded) {
      throw new TenantAccessUnavailableError(
        consumerName,
        event.eventId,
        event.tenantId,
        'the access answer is degraded',
      );
    }
    return access;
  }

  // True (and logged) when the tenant has a purge requested: the event is acknowledged and dropped.
  private isPurgeSkip(access: TenantAccess, event: Envelope, consumerName: string): boolean {
    if (!access.purging) return false;
    this.logger.log('Late event skipped: a purge is requested for the tenant', {
      event: 'late_event_skipped_purge',
      tenantId: event.tenantId,
      eventId: event.eventId,
      eventName: event.eventName,
      consumerName,
    });
    return true;
  }

  private shouldSkip(access: TenantAccess, options: SubscribeOptions): boolean {
    if (options.skipWhenSuspended && !access.operational) return true;
    if (options.requires) {
      const entitled =
        access.operational && access.features.some((feature) => feature.key === options.requires);
      if (!entitled) return true;
    }
    return false;
  }
}
