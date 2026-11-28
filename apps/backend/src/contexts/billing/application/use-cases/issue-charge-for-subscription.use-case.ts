import { Injectable } from '@nestjs/common';
import {
  type IssueChargeOutcome,
  PeriodChargeIssuer,
  type PeriodChargeIssueResult,
  type PeriodChargeIssuerInput,
} from '../services/period-charge-issuer.service';

export type { IssueChargeOutcome };

export type IssueChargeForSubscriptionUseCaseInput = PeriodChargeIssuerInput;

export type IssueChargeForSubscriptionUseCaseResult = PeriodChargeIssueResult;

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
