import { ArgumentsHost, Catch, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { BaseErrorFilter } from '@ikaro/nestjs-http';
import { AuthErrorCode, BillingErrorCode, buildProblemDetail } from '@ikaro/types';
import { AppLogger } from '../observability/app-logger';
import {
  TenantAdmissionUnavailableError,
  TenantPurgingError,
} from '../domain/tenant-admission.errors';
import { TransactionContentionError } from '../infrastructure/transaction-contention.error';

@Catch()
@Injectable()
export class ErrorFilter extends BaseErrorFilter {
  constructor() {
    super(new AppLogger(ErrorFilter.name));
  }

  // A transaction that lost a lock fight (lock_timeout or a deadlock abort — M23-S49) is a
  // retryable 503, not a 500. The body is built from a fixed message, never from the error: the
  // driver's text can name SQL, a lock key or another tenant's row. BaseErrorFilter then renders
  // the HttpException (problem+json, correlationId, Retry-After on every 503) like any other.
  override catch(exception: unknown, host: ArgumentsHost): void {
    super.catch(toHttpException(exception), host);
  }
}

// A write refused by the tenant write admission (M27-S03c): a purge that was requested answers
// like the access guard (403 TENANT_SUSPENDED), a purge read that failed is the same retryable 503
// as a lock fight (nothing was written, try again).
function toHttpException(exception: unknown): unknown {
  if (exception instanceof TransactionContentionError) return toServiceBusyException();
  if (exception instanceof TenantAdmissionUnavailableError) return toServiceBusyException();
  if (exception instanceof TenantPurgingError) {
    return new HttpException(
      buildProblemDetail(
        HttpStatus.FORBIDDEN,
        BillingErrorCode.TENANT_SUSPENDED,
        'The tenant is suspended',
      ),
      HttpStatus.FORBIDDEN,
    );
  }
  return exception;
}

function toServiceBusyException(): HttpException {
  return new HttpException(
    buildProblemDetail(
      HttpStatus.SERVICE_UNAVAILABLE,
      AuthErrorCode.TRANSACTION_CONTENTION,
      'The request was aborted by lock contention; retry shortly',
    ),
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}
