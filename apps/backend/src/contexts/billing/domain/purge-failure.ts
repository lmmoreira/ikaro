import {
  isPurgeParticipant,
  type PurgeParticipant,
} from '../../../shared/purge/purge-participants';
import {
  PURGE_FAILURE_CODES,
  type PurgeFailureCode,
} from '../../../shared/purge/tenant-purge-work.types';

/** What a `FAILED` job's `last_error` says: the participant, a short code and, when there is one, the constraint name. */
export interface PurgeFailureSummary {
  participant: PurgeParticipant;
  code: PurgeFailureCode;
  /** A PostgreSQL constraint name: a schema identifier, never tenant data. */
  constraint?: string;
}

const LAST_ERROR = /^\[([A-Z_]+)\] ([A-Z_]+)(?: (\S+))?$/;

/**
 * Reads `[PARTICIPANT] CODE constraint`, the one format `RecordTenantPurgeFailureUseCase` writes
 * into `tenant_purge_jobs.last_error`. Anything else (a null, an older or hand-edited value) is
 * `null`: the list then shows a failed job with no detail instead of failing the page.
 */
export function parsePurgeLastError(lastError: string | null): PurgeFailureSummary | null {
  const match = lastError === null ? null : LAST_ERROR.exec(lastError);
  if (!match) return null;
  const [, participant, code, constraint] = match;
  if (!isPurgeParticipant(participant)) return null;
  if (!(PURGE_FAILURE_CODES as readonly string[]).includes(code)) return null;
  return {
    participant,
    code: code as PurgeFailureCode,
    ...(constraint ? { constraint } : {}),
  };
}
