import { Inject, Injectable } from '@nestjs/common';
import { BILLING_PLATFORM_PORT, type IBillingPlatformPort } from '../ports/billing-platform.port';

export interface GetOperatorContextUseCaseInput {
  tenantId: string;
}

export interface GetOperatorContextUseCaseResult {
  isPlatformOwner: boolean;
}

/**
 * Whether the caller's tenant is Ikaro's own, the one question the dashboard nav asks (M26-S42,
 * UC-111). Answers `false`, never an error, for every other tenant: it is how the nav decides to
 * hide the owner section, so it must not reveal anything by failing.
 */
@Injectable()
export class GetOperatorContextUseCase {
  constructor(@Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort) {}

  async execute(input: GetOperatorContextUseCaseInput): Promise<GetOperatorContextUseCaseResult> {
    return { isPlatformOwner: await this.platform.isPlatformOwner(input.tenantId) };
  }
}
