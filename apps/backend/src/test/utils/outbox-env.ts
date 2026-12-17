/**
 * Sets the outbox settings a real `OutboxPublisher` and `OutboxRelayService` read from
 * `ConfigService` (`OUTBOX_INLINE_DISPATCH_ENABLED`, `OUTBOX_SWEEP_GRACE_SECONDS`, ...). The test
 * config module merges `process.env` in, and Jest gives each spec file its own `process.env`, so
 * the values apply to that spec only.
 */
export function setOutboxEnv(config: Readonly<Record<string, string | number | boolean>>): void {
  for (const [key, value] of Object.entries(config)) process.env[key] = String(value);
}
