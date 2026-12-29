import { validateEnv } from './env.validation';

describe('validateEnv()', () => {
  const valid = {
    NODE_ENV: 'development',
    PORT: '3001',
    DB_HOST: 'localhost',
    DB_USER: 'ikaro',
    DB_PASSWORD: 'ikaro',
    DB_NAME: 'ikaro',
    PLATFORM_ADMIN_KEY: 'a'.repeat(32),
    INTERNAL_API_KEY: 'b'.repeat(32),
    JWT_SECRET: 'c'.repeat(64),
    HOTSITE_REVALIDATE_SECRET: 'd'.repeat(32),
  };

  // The shape a production deploy boots with: a provider secret that has no value yet must not stop it.
  const productionShaped = {
    ...valid,
    APP_ENV: 'production',
    DB_HOST: undefined,
    DB_INSTANCE_CONNECTION_NAME: 'proj:region:instance',
    PUBSUB_AUTO_CREATE: 'false',
    PUBSUB_CONSUMER_MODE: 'push',
    PUBSUB_PUSH_AUDIENCE: 'https://backend.example.com',
    PUBSUB_PUSH_SERVICE_ACCOUNT: 'push@proj.iam.gserviceaccount.com',
    EMAIL_ADAPTER: 'brevo',
    BREVO_SMTP_LOGIN: 'login',
    BREVO_SMTP_KEY: 'key',
  };

  it('returns parsed env when all required vars are present and valid', () => {
    const result = validateEnv(valid);
    expect(result.PORT).toBe(3001);
    expect(result.DB_HOST).toBe('localhost');
  });

  it('fills in schema defaults for fields not present in the input', () => {
    const result = validateEnv(valid);
    expect(result.PUBSUB_PROJECT_ID).toBe('ikaro-local');
    expect(result.FRONTEND_URL).toBe('http://localhost:3000');
    expect(result.DB_POOL_SIZE).toBe(10);
    expect(result.LOG_LEVEL).toBe('INFO');
    expect(result.LOG_VENDOR).toBe('gcp');
    expect(result.BREVO_SMTP_HOST).toBe('smtp-relay.brevo.com');
    expect(result.BREVO_SMTP_PORT).toBe(465);
    expect(result.BREVO_SMTP_SECURE).toBe(true);
  });

  it('throws when a required var is missing', () => {
    const withoutSecret = Object.fromEntries(
      Object.entries(valid).filter(([k]) => k !== 'JWT_SECRET'),
    );
    expect(() => validateEnv(withoutSecret)).toThrow('ENV validation failed');
  });

  it('throws when PLATFORM_ADMIN_KEY is too short', () => {
    expect(() => validateEnv({ ...valid, PLATFORM_ADMIN_KEY: 'short' })).toThrow(
      'ENV validation failed',
    );
  });

  it('throws when JWT_SECRET is shorter than 64 characters', () => {
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'c'.repeat(63) })).toThrow(
      'JWT_SECRET must be at least 64 characters',
    );
  });

  it('defaults APP_ENV to local and PUBSUB_CONSUMER_MODE to pull', () => {
    const result = validateEnv(valid);
    expect(result.APP_ENV).toBe('local');
    expect(result.PUBSUB_CONSUMER_MODE).toBe('pull');
  });

  it('throws when PUBSUB_CONSUMER_MODE=push and PUBSUB_AUTO_CREATE is left true', () => {
    expect(() =>
      validateEnv({
        ...valid,
        PUBSUB_CONSUMER_MODE: 'push',
        PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
        PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
      }),
    ).toThrow('PUBSUB_AUTO_CREATE must be false when PUBSUB_CONSUMER_MODE=push');
  });

  it('throws when APP_ENV is not local and PUBSUB_CONSUMER_MODE is not push', () => {
    expect(() =>
      validateEnv({
        ...valid,
        NODE_ENV: 'development',
        APP_ENV: 'staging',
        PUBSUB_AUTO_CREATE: 'false',
      }),
    ).toThrow('PUBSUB_CONSUMER_MODE must be "push" when APP_ENV is not "local"');
  });

  it('throws when PUBSUB_CONSUMER_MODE=push without PUBSUB_PUSH_AUDIENCE or PUBSUB_PUSH_SERVICE_ACCOUNT', () => {
    expect(() =>
      validateEnv({ ...valid, PUBSUB_CONSUMER_MODE: 'push', PUBSUB_AUTO_CREATE: 'false' }),
    ).toThrow('ENV validation failed');
  });

  it('accepts a fully configured push-mode env', () => {
    const result = validateEnv({
      ...valid,
      PUBSUB_CONSUMER_MODE: 'push',
      PUBSUB_AUTO_CREATE: 'false',
      PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
      PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
    });
    expect(result.PUBSUB_CONSUMER_MODE).toBe('push');
  });

  it('throws when APP_ENV is not local and EMAIL_ADAPTER=mailhog', () => {
    expect(() =>
      validateEnv({
        ...valid,
        NODE_ENV: 'development',
        APP_ENV: 'staging',
        PUBSUB_AUTO_CREATE: 'false',
        PUBSUB_CONSUMER_MODE: 'push',
        PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
        PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
        EMAIL_ADAPTER: 'mailhog',
      }),
    ).toThrow('EMAIL_ADAPTER=mailhog is not allowed when APP_ENV is not "local"');
  });

  it('throws when APP_ENV is not local and CHATBOT_LLM_FAKE=true (M19-S11 PR #385 review, M26-S21)', () => {
    expect(() =>
      validateEnv({
        ...valid,
        NODE_ENV: 'development',
        APP_ENV: 'staging',
        PUBSUB_AUTO_CREATE: 'false',
        PUBSUB_CONSUMER_MODE: 'push',
        PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
        PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
        DB_INSTANCE_CONNECTION_NAME: 'ikaro-staging:southamerica-east1:ikaro-db-staging',
        CHATBOT_LLM_FAKE: 'true',
      }),
    ).toThrow('CHATBOT_LLM_FAKE=true is not allowed when APP_ENV is not "local"');
  });

  it('accepts CHATBOT_LLM_FAKE=true when APP_ENV is local', () => {
    const result = validateEnv({ ...valid, CHATBOT_LLM_FAKE: 'true' });
    expect(result.CHATBOT_LLM_FAKE).toBe(true);
  });

  it('defaults CHATBOT_LLM_FAKE to false', () => {
    expect(validateEnv({ ...valid }).CHATBOT_LLM_FAKE).toBe(false);
  });

  it('refuses the retired CHATBOT_LLM_PROVIDER locally, so a stale .env never silently calls the billed provider (M26-S21)', () => {
    expect(() => validateEnv({ ...valid, CHATBOT_LLM_PROVIDER: 'fake' })).toThrow(
      'CHATBOT_LLM_PROVIDER was replaced by CHATBOT_LLM_FAKE=true',
    );
  });

  it('ignores the retired CHATBOT_LLM_PROVIDER outside local, so a revision deployed before Terraform drops it still boots (M26-S21)', () => {
    const result = validateEnv({
      ...valid,
      NODE_ENV: 'development',
      APP_ENV: 'staging',
      PUBSUB_AUTO_CREATE: 'false',
      PUBSUB_CONSUMER_MODE: 'push',
      PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
      PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
      EMAIL_ADAPTER: 'brevo',
      BREVO_SMTP_LOGIN: 'account@example.com',
      BREVO_SMTP_KEY: 'fake-smtp-key',
      DB_INSTANCE_CONNECTION_NAME: 'ikaro-staging:southamerica-east1:ikaro-db-staging',
      DB_POOL_SIZE: '3',
      CHATBOT_LLM_PROVIDER: 'openrouter',
    });

    expect(result.CHATBOT_LLM_FAKE).toBe(false);
  });

  it('accepts non-local APP_ENV when push mode and brevo are configured', () => {
    const result = validateEnv({
      ...valid,
      NODE_ENV: 'development',
      APP_ENV: 'staging',
      PUBSUB_AUTO_CREATE: 'false',
      PUBSUB_CONSUMER_MODE: 'push',
      PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
      PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
      EMAIL_ADAPTER: 'brevo',
      BREVO_SMTP_LOGIN: 'account@example.com',
      BREVO_SMTP_KEY: 'fake-smtp-key',
      DB_INSTANCE_CONNECTION_NAME: 'ikaro-staging:southamerica-east1:ikaro-db-staging',
      DB_POOL_SIZE: '3',
    });
    expect(result.DB_POOL_SIZE).toBe(3);
  });

  it('throws when EMAIL_ADAPTER=brevo and BREVO_SMTP_LOGIN is missing', () => {
    expect(() =>
      validateEnv({
        ...valid,
        EMAIL_ADAPTER: 'brevo',
        BREVO_SMTP_KEY: 'fake-smtp-key',
      }),
    ).toThrow('BREVO_SMTP_LOGIN is required when EMAIL_ADAPTER=brevo');
  });

  it('throws when EMAIL_ADAPTER=brevo and BREVO_SMTP_KEY is missing', () => {
    expect(() =>
      validateEnv({
        ...valid,
        EMAIL_ADAPTER: 'brevo',
        BREVO_SMTP_LOGIN: 'account@example.com',
      }),
    ).toThrow('BREVO_SMTP_KEY is required when EMAIL_ADAPTER=brevo');
  });

  it('throws when APP_ENV != local and PUBSUB_AUTO_CREATE is left true, even in pull mode', () => {
    expect(() => validateEnv({ ...valid, APP_ENV: 'staging' })).toThrow(
      'PUBSUB_AUTO_CREATE must be false when APP_ENV is not "local"',
    );
  });

  it('allows pull mode and MailHog when APP_ENV=local and NODE_ENV=development', () => {
    const result = validateEnv({
      ...valid,
      NODE_ENV: 'development',
      APP_ENV: 'local',
      PUBSUB_CONSUMER_MODE: 'pull',
      EMAIL_ADAPTER: 'mailhog',
    });
    expect(result.PUBSUB_AUTO_CREATE).toBe(true);
    expect(result.PUBSUB_CONSUMER_MODE).toBe('pull');
    expect(result.EMAIL_ADAPTER).toBe('mailhog');
  });

  describe('NODE_ENV=production needs a deployed APP_ENV (M26-S13)', () => {
    const production = { ...valid, NODE_ENV: 'production' };

    it('refuses an explicit APP_ENV=local', () => {
      expect(() => validateEnv({ ...production, APP_ENV: 'local' })).toThrow(
        'APP_ENV must be "staging" or "production" when NODE_ENV=production',
      );
    });

    it('refuses an APP_ENV that is not set at all (it defaults to local)', () => {
      expect(() => validateEnv(production)).toThrow(
        'APP_ENV must be "staging" or "production" when NODE_ENV=production',
      );
    });

    it('boots the staging shape: NODE_ENV=production with APP_ENV=staging', () => {
      const result = validateEnv({
        ...production,
        APP_ENV: 'staging',
        PUBSUB_AUTO_CREATE: 'false',
        PUBSUB_CONSUMER_MODE: 'push',
        PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
        PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
        EMAIL_ADAPTER: 'brevo',
        BREVO_SMTP_LOGIN: 'account@example.com',
        BREVO_SMTP_KEY: 'fake-smtp-key',
        DB_INSTANCE_CONNECTION_NAME: 'ikaro-staging:southamerica-east1:ikaro-db-staging',
      });
      expect(result.APP_ENV).toBe('staging');
    });

    it('does not touch NODE_ENV=development with the default APP_ENV', () => {
      expect(validateEnv({ ...valid, NODE_ENV: 'development' }).APP_ENV).toBe('local');
    });
  });

  it('accepts APP_ENV=staging with push mode and brevo', () => {
    const result = validateEnv({
      ...valid,
      APP_ENV: 'staging',
      PUBSUB_AUTO_CREATE: 'false',
      PUBSUB_CONSUMER_MODE: 'push',
      PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
      PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
      EMAIL_ADAPTER: 'brevo',
      BREVO_SMTP_LOGIN: 'account@example.com',
      BREVO_SMTP_KEY: 'fake-smtp-key',
      DB_INSTANCE_CONNECTION_NAME: 'ikaro-staging:southamerica-east1:ikaro-db-staging',
    });
    expect(result.APP_ENV).toBe('staging');
    expect(result.PUBSUB_AUTO_CREATE).toBe(false);
    expect(result.PUBSUB_CONSUMER_MODE).toBe('push');
  });

  it('throws when APP_ENV=local and DB_HOST is missing', () => {
    const withoutDbHost = Object.fromEntries(
      Object.entries(valid).filter(([k]) => k !== 'DB_HOST'),
    );
    expect(() => validateEnv(withoutDbHost)).toThrow('DB_HOST is required when APP_ENV=local');
  });

  it('throws when APP_ENV is not local and DB_INSTANCE_CONNECTION_NAME is missing', () => {
    expect(() =>
      validateEnv({
        ...valid,
        APP_ENV: 'staging',
        PUBSUB_AUTO_CREATE: 'false',
        PUBSUB_CONSUMER_MODE: 'push',
        PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
        PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
        EMAIL_ADAPTER: 'brevo',
        BREVO_SMTP_LOGIN: 'account@example.com',
        BREVO_SMTP_KEY: 'fake-smtp-key',
      }),
    ).toThrow('DB_INSTANCE_CONNECTION_NAME is required when APP_ENV is not "local"');
  });

  it('accepts APP_ENV=staging with DB_INSTANCE_CONNECTION_NAME and without DB_HOST', () => {
    const withoutDbHost = Object.fromEntries(
      Object.entries(valid).filter(([k]) => k !== 'DB_HOST'),
    );
    const result = validateEnv({
      ...withoutDbHost,
      APP_ENV: 'staging',
      PUBSUB_AUTO_CREATE: 'false',
      PUBSUB_CONSUMER_MODE: 'push',
      PUBSUB_PUSH_AUDIENCE: 'https://backend.internal/pubsub/push',
      PUBSUB_PUSH_SERVICE_ACCOUNT: 'ikaro-pubsub-invoker@project.iam.gserviceaccount.com',
      EMAIL_ADAPTER: 'brevo',
      BREVO_SMTP_LOGIN: 'account@example.com',
      BREVO_SMTP_KEY: 'fake-smtp-key',
      DB_INSTANCE_CONNECTION_NAME: 'ikaro-staging:southamerica-east1:ikaro-db-staging',
    });
    expect(result.DB_HOST).toBeUndefined();
    expect(result.DB_INSTANCE_CONNECTION_NAME).toBe(
      'ikaro-staging:southamerica-east1:ikaro-db-staging',
    );
  });

  it('accepts optional GCP_PROJECT for Cloud Logging trace correlation', () => {
    const result = validateEnv({
      ...valid,
      GCP_PROJECT: 'ikaro-staging',
    });
    expect(result.GCP_PROJECT).toBe('ikaro-staging');
  });

  it('accepts LOG_VENDOR=none to disable vendor-specific log fields', () => {
    const result = validateEnv({
      ...valid,
      LOG_VENDOR: 'none',
    });
    expect(result.LOG_VENDOR).toBe('none');
  });

  it('defaults the outbox config vars (TD24-S01)', () => {
    const result = validateEnv(valid);
    expect(result.OUTBOX_INLINE_DISPATCH_ENABLED).toBe(true);
    expect(result.OUTBOX_SWEEP_BATCH_SIZE).toBe(100);
    expect(result.OUTBOX_SWEEP_GRACE_SECONDS).toBe(30);
    expect(result.OUTBOX_CLAIM_LEASE_SECONDS).toBe(120);
    expect(result.OUTBOX_RETENTION_DAYS).toBe(14);
  });

  it('parses overridden outbox config vars from string env input', () => {
    const result = validateEnv({
      ...valid,
      OUTBOX_INLINE_DISPATCH_ENABLED: 'false',
      OUTBOX_SWEEP_BATCH_SIZE: '250',
      OUTBOX_SWEEP_GRACE_SECONDS: '60',
      OUTBOX_CLAIM_LEASE_SECONDS: '180',
      OUTBOX_RETENTION_DAYS: '30',
    });
    expect(result.OUTBOX_INLINE_DISPATCH_ENABLED).toBe(false);
    expect(result.OUTBOX_SWEEP_BATCH_SIZE).toBe(250);
    expect(result.OUTBOX_SWEEP_GRACE_SECONDS).toBe(60);
    expect(result.OUTBOX_CLAIM_LEASE_SECONDS).toBe(180);
    expect(result.OUTBOX_RETENTION_DAYS).toBe(30);
  });

  it('defaults INBOX_RETENTION_DAYS to 14', () => {
    const result = validateEnv(valid);
    expect(result.INBOX_RETENTION_DAYS).toBe(14);
  });

  it('parses an overridden INBOX_RETENTION_DAYS from string env input', () => {
    const result = validateEnv({ ...valid, INBOX_RETENTION_DAYS: '30' });
    expect(result.INBOX_RETENTION_DAYS).toBe(30);
  });

  it('throws when INBOX_RETENTION_DAYS is below 8 (D8 — must stay above Pub/Sub max redelivery)', () => {
    expect(() => validateEnv({ ...valid, INBOX_RETENTION_DAYS: '7' })).toThrow(
      'INBOX_RETENTION_DAYS must be >= 8',
    );
  });

  describe('ASAAS_API_KEY (M26-S01)', () => {
    it('is optional: unset resolves to undefined, so no environment needs it to boot', () => {
      expect(validateEnv(valid).ASAAS_API_KEY).toBeUndefined();
    });

    it('accepts a value', () => {
      expect(validateEnv({ ...valid, ASAAS_API_KEY: 'sandbox-key' }).ASAAS_API_KEY).toBe(
        'sandbox-key',
      );
    });

    it('rejects an empty string', () => {
      expect(() => validateEnv({ ...valid, ASAAS_API_KEY: '' })).toThrow(
        'ASAAS_API_KEY must not be empty when set',
      );
    });

    it('stays optional in production: no provider flag makes it required', () => {
      expect(validateEnv(productionShaped).ASAAS_API_KEY).toBeUndefined();
    });
  });

  describe('STRIPE_SECRET_KEY (M28-S03)', () => {
    it('is optional: unset resolves to undefined, so no environment needs it to boot', () => {
      expect(validateEnv(valid).STRIPE_SECRET_KEY).toBeUndefined();
    });

    it('accepts a value', () => {
      expect(
        validateEnv({ ...valid, STRIPE_SECRET_KEY: 'stripe-test-key' }).STRIPE_SECRET_KEY,
      ).toBe('stripe-test-key');
    });

    it('rejects an empty string', () => {
      expect(() => validateEnv({ ...valid, STRIPE_SECRET_KEY: '' })).toThrow(
        'STRIPE_SECRET_KEY must not be empty when set',
      );
    });

    it('stays optional in production: no provider flag makes it required', () => {
      expect(validateEnv(productionShaped).STRIPE_SECRET_KEY).toBeUndefined();
    });

    it('does not carry the BFF-only STRIPE_WEBHOOK_SECRET: the backend never receives it', () => {
      const result = validateEnv({ ...valid, STRIPE_WEBHOOK_SECRET: 'stripe-webhook-secret' });
      expect(result).not.toHaveProperty('STRIPE_WEBHOOK_SECRET');
    });
  });

  describe('PLATFORM_OWNER_TENANT_SLUG (M25-S07)', () => {
    it('is optional: unset resolves to undefined', () => {
      expect(validateEnv(valid).PLATFORM_OWNER_TENANT_SLUG).toBeUndefined();
    });

    it('accepts a valid tenant slug', () => {
      expect(
        validateEnv({ ...valid, PLATFORM_OWNER_TENANT_SLUG: 'ikaro' }).PLATFORM_OWNER_TENANT_SLUG,
      ).toBe('ikaro');
    });

    it.each(['Ikaro', 'ikaro_x', 'ikaro online', ''])('rejects the malformed slug "%s"', (slug) => {
      expect(() => validateEnv({ ...valid, PLATFORM_OWNER_TENANT_SLUG: slug })).toThrow(
        'PLATFORM_OWNER_TENANT_SLUG must match',
      );
    });
  });
});
