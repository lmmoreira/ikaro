import { z } from 'zod';
import { validateEnvWithSchema } from '@ikaro/env-validation';

// Exported (not just validatedSchema below) so packages/infra-scripts'
// env-contract check can introspect the real key set via schema.shape,
// without a superRefine-wrapped ZodEffects in the way (M17-S18) — same split
// backend's env.validation.ts already uses.
export const schema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  PORT: z.coerce.number().default(3002),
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
  SERVICE_NAME: z.string().default('ikaro-bff'),
  BACKEND_INTERNAL_URL: z.url(),
  JWT_SECRET: z.string().min(64, 'JWT_SECRET must be at least 64 characters'),
  JWT_EXPIRES_IN: z
    .string()
    .regex(
      /^\d+(ms|s|m|h|d|w|y)$/,
      'JWT_EXPIRES_IN must be a duration string like "7d", "24h", "3600s" — plain numbers are not accepted (jsonwebtoken interprets them as milliseconds)',
    )
    .default('7d'),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_CALLBACK_URL: z.url(),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  FRONTEND_URL: z.url().default('http://localhost:3000'),
  ENABLE_DEV_AUTH: z.string().optional(),
  INTERNAL_API_KEY: z.string().min(32, 'INTERNAL_API_KEY must be at least 32 characters'),
  BACKEND_AUTH_MODE: z.enum(['none', 'iam']).default('none'),
  BACKEND_AUDIENCE: z.url().optional(),
  // TD38: app-layer defense-in-depth companion to the Cloud Run IAM lockdown — checked by
  // WebOnlyGuard against the X-Web-Internal-Key header ikaro-web sends on every call.
  WEB_INTERNAL_KEY: z.string().min(32, 'WEB_INTERNAL_KEY must be at least 32 characters'),
  // M26-S01 — static token Asaas sends in the `asaas-access-token` header of every webhook; the
  // BFF is the only verifier (the backend never receives it). Optional, with no feature flag: an
  // unset token makes the webhook route answer 401 and call no backend (M26-S04), the state
  // production keeps until the Asaas account exists (M26-S39). Empty strings are rejected.
  ASAAS_WEBHOOK_TOKEN: z
    .string()
    .min(1, { message: 'ASAAS_WEBHOOK_TOKEN must not be empty when set' })
    .optional(),
  // The signing secret of the Stripe webhook endpoint (M28-S03). The BFF is the only verifier (the
  // backend never receives it). Optional, with no feature flag: unset means no Stripe signature can
  // be verified, so the route answers 401 and calls no backend (M28-S06), the state production keeps
  // until the live endpoint exists. Empty strings are rejected.
  STRIPE_WEBHOOK_SECRET: z
    .string()
    .min(1, { message: 'STRIPE_WEBHOOK_SECRET must not be empty when set' })
    .optional(),
});

const validatedSchema = schema.superRefine((data, ctx) => {
  if (data.APP_ENV === 'production' && data.ENABLE_DEV_AUTH === 'true') {
    ctx.addIssue({
      code: 'custom',
      path: ['ENABLE_DEV_AUTH'],
      message:
        'ENABLE_DEV_AUTH=true is not allowed when APP_ENV=production — staging is the highest environment where dev auth may be enabled',
    });
  }

  if (data.NODE_ENV === 'production' && data.BACKEND_AUTH_MODE !== 'iam') {
    ctx.addIssue({
      code: 'custom',
      path: ['BACKEND_AUTH_MODE'],
      message:
        'BACKEND_AUTH_MODE must be "iam" when NODE_ENV=production — both staging and prod cloud builds set NODE_ENV=production, and the backend rejects unauthenticated Cloud Run traffic in both',
    });
  }
});

export type Env = z.infer<typeof schema>;

export function validateEnv(config: Record<string, unknown>): Env {
  return validateEnvWithSchema(validatedSchema, config);
}
