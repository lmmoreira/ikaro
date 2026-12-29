import { z } from 'zod';
import { validateEnvWithSchema } from '@ikaro/env-validation';
import { Slug } from '../shared/value-objects/slug.vo';

// Exported (not just validatedSchema below) so packages/infra-scripts'
// env-contract check can introspect the real key set via schema.shape,
// without a superRefine-wrapped ZodEffects in the way (M17-S18).
export const schema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  PORT: z.coerce.number().default(3001),
  LOG_LEVEL: z.enum(['DEBUG', 'INFO', 'WARN', 'ERROR', 'VERBOSE']).default('INFO'),
  LOG_VENDOR: z.enum(['gcp', 'none']).default('gcp'),
  GCP_PROJECT: z.string().optional(),
  // M17-S33 — OTel SDK bootstrap (tracing.ts). Read directly from process.env there (tracing.ts
  // is required before Nest/ConfigModule even initialises), so these entries exist for
  // documentation/schema-introspection purposes rather than runtime consumption via ConfigService.
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().default('http://localhost:4318'),
  OTEL_TRACES_SAMPLER_ARG: z.coerce.number().min(0).max(1).default(1.0),
  // No static default here — the real default is APP_ENV-dependent (disabled on 'local',
  // enabled on 'staging'/'production'; see packages/observability/src/otel-sdk-disabled.ts),
  // which a fixed schema default can't express. Optional and unset means "use that default."
  OTEL_SDK_DISABLED: z.stringbool().optional(),
  SERVICE_NAME: z.string().default('ikaro-backend'),
  // TD33 — DB_HOST is only used on APP_ENV=local (raw TCP to Testcontainers/docker-compose
  // Postgres). staging/production connect via Cloud SQL Connector using
  // DB_INSTANCE_CONNECTION_NAME instead — see validateDatabaseConfig below for which is required.
  DB_HOST: z.string().optional(),
  DB_INSTANCE_CONNECTION_NAME: z.string().optional(),
  DB_PORT: z.coerce.number().default(5432),
  DB_USER: z.string().min(1, { message: 'DB_USER is required' }),
  DB_PASSWORD: z.string().min(1, { message: 'DB_PASSWORD is required' }),
  DB_NAME: z.string().min(1, { message: 'DB_NAME is required' }),
  DB_POOL_SIZE: z.coerce.number().int().min(1).default(10),
  PLATFORM_ADMIN_KEY: z
    .string()
    .min(32, { message: 'PLATFORM_ADMIN_KEY must be at least 32 characters' }),
  INTERNAL_API_KEY: z
    .string()
    .min(32, { message: 'INTERNAL_API_KEY must be at least 32 characters' }),
  PUBSUB_EMULATOR_HOST: z.string().optional(),
  PUBSUB_PROJECT_ID: z.string().default('ikaro-local'),
  PUBSUB_MAX_DELIVERY_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  // z.stringbool() (not coerce.boolean(), which treats the *string* "false" as truthy)
  // correctly parses real .env string values: "true"/"false" (and common synonyms).
  PUBSUB_AUTO_CREATE: z.stringbool().default(true),
  PUBSUB_CONSUMER_MODE: z.enum(['pull', 'push']).default('pull'),
  PUBSUB_PUSH_AUDIENCE: z.string().optional(),
  PUBSUB_PUSH_SERVICE_ACCOUNT: z.string().optional(),
  GCS_EMULATOR_HOST: z.string().optional(),
  GCS_BUCKET_NAME: z.string().default('ikaro-local'),
  GCS_PUBLIC_BUCKET_NAME: z.string().default('ikaro-local-public'),
  GCS_PUBLIC_BASE_URL: z.string().default('https://storage.googleapis.com'),
  GCS_KEY_FILE: z.string().optional(),
  GCS_MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(10_485_760),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  EMAIL_ADAPTER: z.enum(['brevo', 'mailhog']).default('mailhog'),
  EMAIL_FROM: z
    .email({ message: 'EMAIL_FROM must be a valid email address' })
    .default('noreply@ikaro.example'),
  // Defaults are Brevo's implicit-TLS relay (SonarCloud S5332 flags STARTTLS's
  // secure:false as unverifiable cleartext); overridable only if that endpoint
  // ever needs to change without a code deploy (e.g. port 465 blocked egress).
  BREVO_SMTP_HOST: z.string().default('smtp-relay.brevo.com'),
  BREVO_SMTP_PORT: z.coerce.number().default(465),
  BREVO_SMTP_SECURE: z.stringbool().default(true),
  BREVO_SMTP_LOGIN: z.string().min(1).optional(),
  BREVO_SMTP_KEY: z.string().min(1).optional(),
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  JWT_SECRET: z.string().min(64, { message: 'JWT_SECRET must be at least 64 characters' }),
  HOTSITE_REVALIDATE_SECRET: z
    .string()
    .min(32, { message: 'HOTSITE_REVALIDATE_SECRET must be at least 32 characters' }),
  // TD24-S01 — shared.outbox / OutboxRelayService config.
  OUTBOX_INLINE_DISPATCH_ENABLED: z.stringbool().default(true),
  OUTBOX_SWEEP_BATCH_SIZE: z.coerce.number().int().min(1).default(100),
  OUTBOX_SWEEP_GRACE_SECONDS: z.coerce.number().int().min(0).default(30),
  OUTBOX_CLAIM_LEASE_SECONDS: z.coerce.number().int().min(1).default(120),
  OUTBOX_RETENTION_DAYS: z.coerce.number().int().min(1).default(14),
  // TD24-S04 — shared.inbox retention. Must stay above Pub/Sub's 7-day max redelivery window
  // (D8) or the dedup guarantee weakens — enforced here as a hard minimum, not just a default.
  INBOX_RETENTION_DAYS: z.coerce
    .number()
    .int()
    .min(8, { message: 'INBOX_RETENTION_DAYS must be >= 8 (Pub/Sub max redelivery is 7 days)' })
    .default(14),
  // M26-S21 — local-only switch (rejected anywhere but APP_ENV=local, see validateChatbotConfig):
  // every tenant's chatbot resolves to the free, non-billed fake adapter, for local runs and the
  // E2E stack. It replaces CHATBOT_LLM_PROVIDER: the provider and model of a real chatbot now come
  // from the tenant's tier (chatbot.constants.ts), or an operator override in the tenant's
  // settings, so no env var selects a provider any more.
  CHATBOT_LLM_FAKE: z.stringbool().default(false),
  // Optional: only needed when the OpenRouter adapter actually makes a real call. Automated
  // tests never call the real API (stubbed fetch), so local dev/CI work fine unset.
  OPENROUTER_API_KEY: z.string().optional(),
  // M19-S08 — a distinct Management/Provisioning key, not OPENROUTER_API_KEY above.
  // GET /api/v1/credits rejects a regular chat-completions key (confirmed against OpenRouter's
  // own live API reference). Optional for the same reason: ChatbotBalancePollJob treats a
  // failed credits call as a safe no-op (log a warning, leave the stored balance unchanged).
  OPENROUTER_MANAGEMENT_API_KEY: z.string().optional(),
  // M20-S14 — Cloudflare Turnstile verification, relocated here from the BFF (whose ALL_TRAFFIC
  // egress has no Cloud NAT). Optional, same reasoning as OPENROUTER_API_KEY above:
  // CloudflareTurnstileAdapter's own getOrThrow() is the only place a missing value actually
  // surfaces (a scoped fail-closed `false`, not a boot crash).
  TURNSTILE_SECRET_KEY: z.string().optional(),
  // M26-S01 — Asaas API key (sandbox value in staging, live value in production). Optional, with
  // no feature flag: no production Asaas account exists before M26-S39, so an unset key is the
  // state that keeps the live adapter off (S37 builds its live profile only when this is set; a
  // live merchant key then resolves to ProviderNotSupportedError, which the billing jobs skip and
  // log). An empty string is rejected so a blank secret never reads as "configured".
  ASAAS_API_KEY: z
    .string()
    .min(1, { message: 'ASAAS_API_KEY must not be empty when set' })
    .optional(),
  // The Stripe API key (M28-S03): the backend alone calls Stripe, so only this app reads it. Optional
  // in every environment with no feature flag: unset means the Stripe adapter is simply not built,
  // the state production keeps until the live key is populated. An empty string is rejected so a blank
  // secret never reads as "configured"; whether a set key is a test or a live one is decided by the
  // billing key-mode rule against APP_ENV (provider-config.guard.ts), not by this schema.
  STRIPE_SECRET_KEY: z
    .string()
    .min(1, { message: 'STRIPE_SECRET_KEY must not be empty when set' })
    .optional(),
  // Chatbot cost/abuse-prevention platform-wide backstops (M19-S05/S06) — deliberately env vars,
  // not tenants.settings fields (docs/USE_CASES.md UC-033): no tenant can opt
  // out, and all three can be changed via a Terraform var update + apply (a new Cloud Run
  // revision, no application code build/test/deploy) during a real incident, without waiting for
  // the next app release. Registered here (not a bare code constant) so
  // IApplicationConfig.getOrThrow() always resolves — the single source of truth for the default
  // value, not duplicated per call site. Positive-only: zero/negative would silently disable the
  // safety backstop instead of enforcing it.
  CHATBOT_GLOBAL_DAILY_SPEND_LIMIT_USD: z.coerce.number().positive().default(1),
  CHATBOT_MIN_PROVIDER_BALANCE_USD: z.coerce.number().positive().default(2),
  CHATBOT_PROVIDER_HEALTH_COOLDOWN_MINUTES: z.coerce.number().int().positive().default(5),
  // M25-S07 — slug of Ikaro's own tenant, whose subscription is permanently exempt (M25-S08/S11
  // resolve it into the aggregate's isPlatformOwner flag). Optional in the schema so local runs
  // without it; the env-contract check still requires it in both Terraform roots, so a deployed
  // environment can never silently lose the protection.
  PLATFORM_OWNER_TENANT_SLUG: z
    .string()
    .refine(Slug.isValid, {
      message: 'PLATFORM_OWNER_TENANT_SLUG must match ^[a-z0-9-]+$ (a tenant slug)',
    })
    .optional(),
});

export type Env = z.infer<typeof schema>;

function validateEmailConfig(data: Env, ctx: z.RefinementCtx): void {
  if (data.EMAIL_ADAPTER === 'brevo' && !data.BREVO_SMTP_LOGIN) {
    ctx.addIssue({
      code: 'custom',
      path: ['BREVO_SMTP_LOGIN'],
      message: 'BREVO_SMTP_LOGIN is required when EMAIL_ADAPTER=brevo',
    });
  }
  if (data.EMAIL_ADAPTER === 'brevo' && !data.BREVO_SMTP_KEY) {
    ctx.addIssue({
      code: 'custom',
      path: ['BREVO_SMTP_KEY'],
      message: 'BREVO_SMTP_KEY is required when EMAIL_ADAPTER=brevo',
    });
  }
  if (data.APP_ENV !== 'local' && data.EMAIL_ADAPTER === 'mailhog') {
    ctx.addIssue({
      code: 'custom',
      path: ['EMAIL_ADAPTER'],
      message: 'EMAIL_ADAPTER=mailhog is not allowed when APP_ENV is not "local" — use Brevo',
    });
  }
}

function validatePubSubConfig(data: Env, ctx: z.RefinementCtx): void {
  if (data.PUBSUB_CONSUMER_MODE === 'push' && data.PUBSUB_AUTO_CREATE) {
    ctx.addIssue({
      code: 'custom',
      path: ['PUBSUB_AUTO_CREATE'],
      message:
        'PUBSUB_AUTO_CREATE must be false when PUBSUB_CONSUMER_MODE=push — Terraform pre-provisions all Pub/Sub resources in push mode',
    });
  }
  if (data.APP_ENV !== 'local' && data.PUBSUB_AUTO_CREATE) {
    ctx.addIssue({
      code: 'custom',
      path: ['PUBSUB_AUTO_CREATE'],
      message:
        'PUBSUB_AUTO_CREATE must be false when APP_ENV is not "local" — Terraform owns all Pub/Sub resources in staging/production regardless of consumer mode',
    });
  }
  if (data.APP_ENV !== 'local' && data.PUBSUB_CONSUMER_MODE !== 'push') {
    ctx.addIssue({
      code: 'custom',
      path: ['PUBSUB_CONSUMER_MODE'],
      message:
        'PUBSUB_CONSUMER_MODE must be "push" when APP_ENV is not "local" — Cloud Run staging/production use push delivery, so pull consumers would silently stop processing events',
    });
  }
  if (data.PUBSUB_CONSUMER_MODE === 'push' && !data.PUBSUB_PUSH_AUDIENCE) {
    ctx.addIssue({
      code: 'custom',
      path: ['PUBSUB_PUSH_AUDIENCE'],
      message: 'PUBSUB_PUSH_AUDIENCE is required when PUBSUB_CONSUMER_MODE=push',
    });
  }
  if (data.PUBSUB_CONSUMER_MODE === 'push' && !data.PUBSUB_PUSH_SERVICE_ACCOUNT) {
    ctx.addIssue({
      code: 'custom',
      path: ['PUBSUB_PUSH_SERVICE_ACCOUNT'],
      message: 'PUBSUB_PUSH_SERVICE_ACCOUNT is required when PUBSUB_CONSUMER_MODE=push',
    });
  }
}

function validateDatabaseConfig(data: Env, ctx: z.RefinementCtx): void {
  if (data.APP_ENV === 'local' && !data.DB_HOST) {
    ctx.addIssue({
      code: 'custom',
      path: ['DB_HOST'],
      message: 'DB_HOST is required when APP_ENV=local',
    });
  }
  if (data.APP_ENV !== 'local' && !data.DB_INSTANCE_CONNECTION_NAME) {
    ctx.addIssue({
      code: 'custom',
      path: ['DB_INSTANCE_CONNECTION_NAME'],
      message: 'DB_INSTANCE_CONNECTION_NAME is required when APP_ENV is not "local"',
    });
  }
}

// M19-S11 PR #385 review (Codex): the fake chatbot provider had no environment guard at all — the
// fake/noop adapter (never billed, echoes the guest's own message) would have been silently
// accepted in staging/production, replacing the real assistant with an echo service. Mirrors
// validateEmailConfig's EMAIL_ADAPTER=mailhog guard above exactly: the fake is E2E/local-only
// (M26-S21 renamed the switch from CHATBOT_LLM_PROVIDER=fake to CHATBOT_LLM_FAKE=true).
function validateChatbotConfig(data: Env, ctx: z.RefinementCtx): void {
  if (data.APP_ENV !== 'local' && data.CHATBOT_LLM_FAKE) {
    ctx.addIssue({
      code: 'custom',
      path: ['CHATBOT_LLM_FAKE'],
      message: 'CHATBOT_LLM_FAKE=true is not allowed when APP_ENV is not "local"',
    });
  }
}

// `APP_ENV` defaults to `local`, and `local` switches the dev-only routes on (the dev clock
// and the billing simulate route are registered for every value but `production`). A deployed
// container (Cloud Run staging and production both run `NODE_ENV=production`) that forgot to set
// `APP_ENV` would silently boot as `local`, so that combination is refused. Staging is
// `NODE_ENV=production` with `APP_ENV=staging`; local compose and CI are `NODE_ENV=development`.
function validateAppEnvConfig(data: Env, ctx: z.RefinementCtx): void {
  if (data.NODE_ENV === 'production' && data.APP_ENV === 'local') {
    ctx.addIssue({
      code: 'custom',
      path: ['APP_ENV'],
      message:
        'APP_ENV must be "staging" or "production" when NODE_ENV=production — it is unset or "local", which would register the dev-only routes',
    });
  }
}

const validatedSchema = schema.superRefine((data, ctx) => {
  validateAppEnvConfig(data, ctx);
  validateEmailConfig(data, ctx);
  validatePubSubConfig(data, ctx);
  validateDatabaseConfig(data, ctx);
  validateChatbotConfig(data, ctx);
});

// M26-S21: CHATBOT_LLM_PROVIDER was replaced by CHATBOT_LLM_FAKE. The schema strips keys it does not
// know, so a developer's stale `apps/backend/.env` with CHATBOT_LLM_PROVIDER=fake would otherwise
// be ignored silently, and local runs (and local Playwright) would call the real, billed provider.
// Refused only when APP_ENV is local: a deployed revision that still carries the variable (Terraform
// not yet applied) must keep booting, the new code simply ignores it.
function rejectRetiredLocalVariables(config: Record<string, unknown>): void {
  const appEnv = config['APP_ENV'] ?? 'local';
  if (appEnv === 'local' && config['CHATBOT_LLM_PROVIDER'] !== undefined) {
    throw new Error(
      'CHATBOT_LLM_PROVIDER was replaced by CHATBOT_LLM_FAKE=true (M26-S21): remove it from apps/backend/.env, otherwise the chatbot calls the real, billed provider',
    );
  }
}

export function validateEnv(config: Record<string, unknown>): Env {
  rejectRetiredLocalVariables(config);
  return validateEnvWithSchema(validatedSchema, config);
}
