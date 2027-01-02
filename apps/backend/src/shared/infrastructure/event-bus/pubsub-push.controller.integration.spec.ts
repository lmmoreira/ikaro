// @tier standard

import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EVENT_BUS, EVENT_BUS_TRANSPORT, IEventBus } from '../../ports/event-bus.port';
import { TENANT_ACCESS_PORT } from '../../ports/tenant-access.port';
import { InMemoryTenantAccessPort } from '../../../test/infrastructure/in-memory-tenant-access.port';
import { GatedEventBus } from './gated-event-bus';
import { PUSHABLE_EVENT_BUS } from '../../ports/pushable-event-bus.port';
import { OIDC_TOKEN_VERIFIER, IOidcTokenVerifier } from '../../ports/oidc-token-verifier.port';
import { DomainEvent } from '../../domain/domain-event';
import { PubSubPushGuard } from '../../guards/pubsub-push.guard';

jest.mock('@google-cloud/pubsub', () => ({
  PubSub: jest.fn().mockImplementation(() => ({
    topic: jest.fn(),
    subscription: jest.fn(),
    createTopic: jest.fn(),
  })),
}));

import { GcpPubSubEventBusAdapter } from './gcp-pubsub-event-bus.adapter';
import { PubSubPushController } from './pubsub-push.controller';

const AUDIENCE = 'https://backend.internal/pubsub/push';
const INVOKER_EMAIL = 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com';

const CONFIG_VALUES: Record<string, unknown> = {
  PUBSUB_PROJECT_ID: 'ikaro-local',
  APP_ENV: 'production',
  PUBSUB_CONSUMER_MODE: 'push',
  PUBSUB_AUTO_CREATE: false,
  PUBSUB_PUSH_AUDIENCE: AUDIENCE,
  PUBSUB_PUSH_SERVICE_ACCOUNT: INVOKER_EMAIL,
  PUBSUB_SUBSCRIPTION_SUFFIX: '',
};

const fakeConfigService = {
  get: (key: string, defaultValue?: unknown): unknown => CONFIG_VALUES[key] ?? defaultValue,
  getOrThrow: (key: string): unknown => {
    if (CONFIG_VALUES[key] === undefined) throw new Error(`Missing config: ${key}`);
    return CONFIG_VALUES[key];
  },
} as unknown as ConfigService;

const validVerifier: IOidcTokenVerifier = {
  verify: jest.fn().mockResolvedValue({
    iss: 'https://accounts.google.com',
    email: INVOKER_EMAIL,
    email_verified: true,
  }),
};

class StubEvent extends DomainEvent<{ value: string }> {
  readonly eventVersion = 1;
  readonly data: { value: string };
  constructor(data: { value: string }) {
    super('tenant-1', 'corr-1');
    this.data = data;
  }
}

function encode(event: DomainEvent): string {
  return Buffer.from(JSON.stringify(event)).toString('base64');
}

describe('PubSubPushController (integration)', () => {
  let app: INestApplication;
  let handlerSpy: jest.Mock;
  let gatedHandlerSpy: jest.Mock;
  let purgeGatedHandlerSpy: jest.Mock;
  let access: InMemoryTenantAccessPort;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PubSubPushController],
      providers: [
        { provide: ConfigService, useValue: fakeConfigService },
        { provide: EVENT_BUS_TRANSPORT, useClass: GcpPubSubEventBusAdapter },
        { provide: EVENT_BUS, useClass: GatedEventBus },
        { provide: TENANT_ACCESS_PORT, useClass: InMemoryTenantAccessPort },
        { provide: PUSHABLE_EVENT_BUS, useExisting: EVENT_BUS_TRANSPORT },
        { provide: OIDC_TOKEN_VERIFIER, useValue: validVerifier },
        PubSubPushGuard,
      ],
    }).compile();

    // Handlers register on the gated bus, exactly as in production; the push controller reaches
    // the adapter through PUSHABLE_EVENT_BUS, so a gated handler is what it dispatches.
    const bus = moduleRef.get<IEventBus>(EVENT_BUS);
    access = moduleRef.get<InMemoryTenantAccessPort>(TENANT_ACCESS_PORT);
    handlerSpy = jest.fn().mockResolvedValue(undefined);
    gatedHandlerSpy = jest.fn().mockResolvedValue(undefined);
    bus.subscribe(StubEvent.name, handlerSpy, 'test-consumer');
    bus.subscribe(StubEvent.name, gatedHandlerSpy, 'gated-consumer', {
      skipWhenSuspended: true,
    });
    purgeGatedHandlerSpy = jest.fn().mockResolvedValue(undefined);
    bus.subscribe(StubEvent.name, purgeGatedHandlerSpy, 'purge-gated-consumer', {
      skipWhenSuspended: false,
      skipWhenPurging: true,
    });

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    handlerSpy.mockClear();
    handlerSpy.mockResolvedValue(undefined);
    gatedHandlerSpy.mockClear();
    purgeGatedHandlerSpy.mockClear();
    access.getAccessError = null;
    access.reactivate('tenant-1');
  });

  describe('the event delivery gate on the push path', () => {
    function pushBody(subscription: string): Record<string, unknown> {
      return {
        message: {
          data: encode(new StubEvent({ value: 'gated' })),
          messageId: 'm-gate',
          attributes: {},
        },
        subscription: `projects/ikaro-local/subscriptions/${subscription}`,
      };
    }

    it('acknowledges (204) and skips a gated handler for a suspended tenant', async () => {
      access.seedSuspended('tenant-1');

      await request(app.getHttpServer())
        .post('/pubsub/push')
        .set('Authorization', 'Bearer fake-valid-token')
        .send(pushBody('ikaro-StubEvent-gated-consumer'))
        .expect(204);

      expect(gatedHandlerSpy).not.toHaveBeenCalled();
    });

    it('delivers the same event to a gated handler when the tenant is operational', async () => {
      await request(app.getHttpServer())
        .post('/pubsub/push')
        .set('Authorization', 'Bearer fake-valid-token')
        .send(pushBody('ikaro-StubEvent-gated-consumer'))
        .expect(204);

      expect(gatedHandlerSpy).toHaveBeenCalledTimes(1);
    });

    it('still delivers to an ungated handler of a suspended tenant', async () => {
      access.seedSuspended('tenant-1');

      await request(app.getHttpServer())
        .post('/pubsub/push')
        .set('Authorization', 'Bearer fake-valid-token')
        .send(pushBody('ikaro-StubEvent-test-consumer'))
        .expect(204);

      expect(handlerSpy).toHaveBeenCalledTimes(1);
    });
  });

  // M27-S21: a skipWhenPurging subscription over the real push path. A purging tenant is
  // acknowledged (204) and never reaches the handler; an unreadable access answer is a 5xx so
  // Pub/Sub redelivers (fail closed), and the redelivery after recovery runs the handler once.
  describe('skipWhenPurging on the push path (M27-S21)', () => {
    const pushBody = (): Record<string, unknown> => ({
      message: {
        data: encode(new StubEvent({ value: 'purge' })),
        messageId: 'm-purge',
        attributes: {},
      },
      subscription: 'projects/ikaro-local/subscriptions/ikaro-StubEvent-purge-gated-consumer',
    });
    const push = () =>
      request(app.getHttpServer())
        .post('/pubsub/push')
        .set('Authorization', 'Bearer fake-valid-token')
        .send(pushBody());

    it('acknowledges (204) a purging tenant without running the handler', async () => {
      access.seedPurging('tenant-1');

      await push().expect(204);

      expect(purgeGatedHandlerSpy).not.toHaveBeenCalled();
    });

    it('still runs the handler for a tenant that is only suspended', async () => {
      access.seedSuspended('tenant-1');

      await push().expect(204);

      expect(purgeGatedHandlerSpy).toHaveBeenCalledTimes(1);
    });

    it('returns 5xx with no side effect while the access read fails, then runs the handler once after recovery', async () => {
      access.getAccessError = new Error('billing unreachable');

      await push().expect(500);
      expect(purgeGatedHandlerSpy).not.toHaveBeenCalled();

      access.getAccessError = null;
      await push().expect(204);
      expect(purgeGatedHandlerSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('dispatches a synthetic push envelope to the correct handler and returns 204', async () => {
    const body = {
      message: {
        data: encode(new StubEvent({ value: 'hello' })),
        messageId: 'm-1',
        attributes: {},
      },
      subscription: 'projects/ikaro-local/subscriptions/ikaro-StubEvent-test-consumer',
    };

    await request(app.getHttpServer())
      .post('/pubsub/push')
      .set('Authorization', 'Bearer fake-valid-token')
      .send(body)
      .expect(204);

    expect(handlerSpy).toHaveBeenCalledTimes(1);
    const received = handlerSpy.mock.calls[0][0] as StubEvent;
    expect(received.eventName).toBe(StubEvent.name);
    expect(received.data.value).toBe('hello');
  });

  it('returns 500 when the handler throws, so Pub/Sub redelivers', async () => {
    handlerSpy.mockRejectedValueOnce(new Error('handler boom'));
    const body = {
      message: {
        data: encode(new StubEvent({ value: 'fails' })),
        messageId: 'm-2',
        attributes: {},
      },
      subscription: 'projects/ikaro-local/subscriptions/ikaro-StubEvent-test-consumer',
    };

    const response = await request(app.getHttpServer())
      .post('/pubsub/push')
      .set('Authorization', 'Bearer fake-valid-token')
      .send(body)
      .expect(500);

    expect(response.body.detail).toBe('handler boom');
    expect(handlerSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects with 403 when the Authorization header is missing', async () => {
    const body = {
      message: { data: encode(new StubEvent({ value: 'x' })), messageId: 'm-3', attributes: {} },
      subscription: 'projects/ikaro-local/subscriptions/ikaro-StubEvent-test-consumer',
    };

    await request(app.getHttpServer()).post('/pubsub/push').send(body).expect(403);

    expect(handlerSpy).not.toHaveBeenCalled();
  });
});
