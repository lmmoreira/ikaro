import { ConfigModule } from '@nestjs/config';
import { schema } from '../../config/env.validation';

// The outbox settings, parsed the way the real app parses them. Without it a spec's
// `OUTBOX_INLINE_DISPATCH_ENABLED=false` would reach the publisher as the string "false", which is
// truthy, and the sweep grace seconds would arrive as a string.
const outboxSettings = schema.pick({
  OUTBOX_INLINE_DISPATCH_ENABLED: true,
  OUTBOX_SWEEP_BATCH_SIZE: true,
  OUTBOX_SWEEP_GRACE_SECONDS: true,
  OUTBOX_CLAIM_LEASE_SECONDS: true,
  OUTBOX_RETENTION_DAYS: true,
});

// Integration tests configure themselves through process.env alone (integration-global-setup.ts
// and each spec). ConfigModule.forRoot() with no options would also read a real, gitignored
// apps/backend/.env — which CI's fresh checkout never has — so a value set there for local dev or
// Playwright (CHATBOT_LLM_FAKE=true, say) would silently change what a spec exercises.
// process.env is still merged in, so everything the harness exports keeps working.
export function testConfigModule() {
  return ConfigModule.forRoot({
    isGlobal: true,
    ignoreEnvFile: true,
    validate: (config: Record<string, unknown>) => ({
      ...config,
      ...outboxSettings.parse(config),
    }),
  });
}
