import { Injectable } from '@nestjs/common';
import {
  PeriodChargeIssuer,
  type PeriodChargeIssuerInput,
  type PeriodChargeIssuerResult,
} from '../services/period-charge-issuer.service';

export type { IssueChargeOutcome } from '../services/period-charge-issuer.service';

export type IssueChargeForSubscriptionUseCaseInput = PeriodChargeIssuerInput;

export type IssueChargeForSubscriptionUseCaseResult = PeriodChargeIssuerResult;

/**
 * UC-113 for one subscription: the entry point of the issue job. The whole sequence (re-check due,
 * price, insert, advance `next_due_date`, then the provider step after commit) is `PeriodChargeIssuer`.
 */
@Injectable()
export class IssueChargeForSubscriptionUseCase {
  constructor(private readonly issuer: PeriodChargeIssuer) {}

  execute(
    input: IssueChargeForSubscriptionUseCaseInput,
  ): Promise<IssueChargeForSubscriptionUseCaseResult> {
    return this.issuer.execute(input);
  }
}
