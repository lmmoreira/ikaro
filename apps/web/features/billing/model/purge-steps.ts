import { PURGE_PARTICIPANTS, type BillingOperatorPurgeJobDto } from '@ikaro/types';

// PLATFORM is the root step: it erases the tenant row and the slug, so it runs last (UC-132) and the
// page lists it last, with its own label.
const ROOT_PARTICIPANT = 'PLATFORM';
const KNOWN: readonly string[] = PURGE_PARTICIPANTS;

// Whether this build can name the participant; any other is shown by its raw code, never hidden.
export function isKnownPurgeStep(participant: string): boolean {
  return KNOWN.includes(participant);
}

export interface PurgeStepRow {
  // The raw participant code; the screen translates a known one and shows any other as it is.
  readonly participant: string;
  readonly known: boolean;
  readonly recorded: boolean;
  readonly failed: boolean;
}

// The step list the page draws: the eight non-root participants in the order the database CHECK lists
// them, any participant this build does not know yet (kept, never dropped), then PLATFORM.
export function purgeStepRows(job: BillingOperatorPurgeJobDto): readonly PurgeStepRow[] {
  const recorded = new Set(job.steps.map((step) => step.participant));
  const unknown = [...recorded, ...(job.failedParticipant ? [job.failedParticipant] : [])].filter(
    (participant, index, all) =>
      !isKnownPurgeStep(participant) && all.indexOf(participant) === index,
  );
  const ordered = [
    ...PURGE_PARTICIPANTS.filter((participant) => participant !== ROOT_PARTICIPANT),
    ...unknown,
    ROOT_PARTICIPANT,
  ];
  return ordered.map((participant) => ({
    participant,
    known: isKnownPurgeStep(participant),
    recorded: recorded.has(participant),
    failed: job.failedParticipant === participant && !recorded.has(participant),
  }));
}
