import { Injectable } from '@nestjs/common';
import {
  TenantPurgeRequest,
  TenantPurgeRequesterService,
  TenantPurgeRequestResult,
} from '../services/tenant-purge-requester.service';

export type RequestTenantPurgeUseCaseInput = TenantPurgeRequest;
export type RequestTenantPurgeUseCaseResult = TenantPurgeRequestResult;

/**
 * UC-132 step 2 for an operator's explicit request. The admission, the lock and the writes live in
 * `TenantPurgeRequesterService`, which the daily sweep shares.
 */
@Injectable()
export class RequestTenantPurgeUseCase {
  constructor(private readonly requester: TenantPurgeRequesterService) {}

  execute(input: RequestTenantPurgeUseCaseInput): Promise<RequestTenantPurgeUseCaseResult> {
    return this.requester.request(input);
  }
}
