// A confirmed purge: the tenant has `purge_requested_at` set. Never retried: the data this write
// would create is the data the purge erases. HTTP: 403 TENANT_SUSPENDED (the same answer the
// access guard gives). An event handler acknowledges it and writes nothing (S21, UC-132 A6).
export class TenantPurgingError extends Error {
  constructor(readonly tenantId: string) {
    super(`Tenant ${tenantId} has a purge requested`);
    this.name = 'TenantPurgingError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// The purge read did not answer, so the write cannot be admitted: fail closed. Retryable: nothing
// was written. HTTP: retryable 503; an event handler rethrows so the message is redelivered.
export class TenantAdmissionUnavailableError extends Error {
  constructor(
    readonly tenantId: string,
    cause: unknown,
  ) {
    super(`Could not read the purge state of tenant ${tenantId}`, { cause });
    this.name = 'TenantAdmissionUnavailableError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
