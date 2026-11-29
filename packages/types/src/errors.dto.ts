export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  code?: string;
  field?: string;
  params?: Record<string, string | number>;
  detail?: string;
  instance?: string;
  // Attached centrally by BaseErrorFilter (the one place with access to both the
  // exception and the request) — never set at a throwProblemDetail()/buildProblemDetail()
  // call site, so every non-2xx response gets it uniformly regardless of where it's thrown.
  correlationId?: string;
  [key: string]: unknown;
}

// One occurrence of a recurring schedule that cannot be honored at creation (UC-070 A1), returned
// as `conflicts` on the BOOKING_RECURRING_SCHEDULE_CONFLICT 409. OCCUPIED — an existing booking
// or hold; CLOSED — a closure or a normally-closed day; OUTSIDE_HOURS — outside working hours.
export type RecurringScheduleConflictReason = 'OCCUPIED' | 'CLOSED' | 'OUTSIDE_HOURS';

export interface RecurringScheduleConflict {
  occurrenceStart: string; // ISO-8601 UTC
  reason: RecurringScheduleConflictReason;
}

export interface RecurringScheduleConflictProblemDetail extends ProblemDetail {
  conflicts?: RecurringScheduleConflict[];
}

/** One commitment that blocks removing BOOKING (M26-S18a): an id and a tenant-local date, never customer data. */
export interface BillingFeatureInUseBlocker {
  category: 'BOOKING' | 'RECURRING_SCHEDULE';
  id: string;
  /** `YYYY-MM-DD`: a booking's end day or a schedule's last day. */
  date: string;
}

/**
 * `409 BILLING_FEATURE_IN_USE` (M26-S19b, UC-136 A11). `params` carries the counts and the date for
 * the message (`effectiveFrom`, `bookings`, `recurringSchedules`); the bounded list of what blocks
 * (at most 10, bookings first) rides beside it, because `params` holds scalars only.
 */
export interface FeatureInUseProblemDetail extends ProblemDetail {
  blockers: BillingFeatureInUseBlocker[];
}

export interface ValidationViolation {
  field: string;
  code: string;
  params?: Record<string, string | number>;
}

export interface ValidationProblemDetail extends ProblemDetail {
  violations: ValidationViolation[];
}

const STATUS_TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

// Canonical single-cause envelope builder (TD23) — every backend/BFF site constructing a
// non-batch { code, field? } ProblemDetail should go through this instead of hand-writing the
// { type, title, status, ... } literal. Deliberately framework-agnostic (no @nestjs/common
// import) so it stays safe for apps/web to import too — the HttpException-throwing wrapper
// lives in @ikaro/nestjs-http instead, never here (see that package's own comment for why:
// a runtime @nestjs/common import inside this shared barrel breaks web's production build even
// when @nestjs/common is only a peer dependency).
export function buildProblemDetail(
  status: number,
  code: string | undefined,
  detail: string,
  field?: string,
): ProblemDetail {
  return {
    type: 'about:blank',
    title: STATUS_TITLES[status] ?? 'Error',
    status,
    ...(code ? { code } : {}),
    detail,
    ...(field ? { field } : {}),
  };
}
