import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  CanonicalParseUUIDPipe,
  NoFeatureGate,
  SuspensionAccess,
  throwProblemDetail,
  ZodValidationPipe,
} from '@ikaro/nestjs-http';
import { GenericErrorCode } from '@ikaro/types/protocol/errors';
import type { Response } from 'express';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { RequestContext } from '../../../../shared/request/request-context';
import {
  DryRunQueryDto,
  DryRunQuerySchema,
  FeaturePricePathDto,
  FeaturePricePathSchema,
  OwnerPutFeaturePriceDto,
  OwnerPutFeaturePriceSchema,
} from '../../application/dtos/feature-price-admin.dto';
import { ListTenantBillingStatusSchema } from '../../application/dtos/operator-billing.dto';
import type { ListTenantBillingStatusDto } from '../../application/dtos/operator-billing.dto';
import {
  OwnerAdjustFeaturePricesDto,
  ListPricesQuerySchema,
  OwnerAdjustFeaturePricesSchema,
  OwnerDeleteTenantDto,
  OwnerDeleteTenantSchema,
  OwnerExtendGraceDto,
  OwnerExtendGraceSchema,
  OwnerOperatorActionDto,
  OwnerOperatorActionSchema,
  OwnerScheduleFeaturePriceVersionDto,
  OwnerScheduleFeaturePriceVersionSchema,
  OwnerSetExemptDto,
  OwnerSetExemptSchema,
} from '../../application/dtos/owner-operator.dto';
import {
  AdjustFeaturePricesPreviewResult,
  AdjustFeaturePricesUseCase,
  AdjustFeaturePricesUseCaseResult,
} from '../../application/use-cases/adjust-feature-prices.use-case';
import { CreateFeaturePriceUseCase } from '../../application/use-cases/create-feature-price.use-case';
import {
  ExtendGraceUseCase,
  ExtendGraceUseCaseResult,
} from '../../application/use-cases/extend-grace.use-case';
import {
  ListOperatorAccountsUseCase,
  ListOperatorAccountsUseCaseResult,
} from '../../application/use-cases/list-operator-accounts.use-case';
import {
  ListOperatorPricesUseCase,
  ListOperatorPricesUseCaseResult,
} from '../../application/use-cases/list-operator-prices.use-case';
import {
  OperatorDeleteTenantUseCase,
  OperatorDeleteTenantUseCaseResult,
} from '../../application/use-cases/operator-delete-tenant.use-case';
import {
  RetryTenantPurgeUseCase,
  RetryTenantPurgeUseCaseResult,
} from '../../application/use-cases/retry-tenant-purge.use-case';
import {
  ScheduleFeaturePriceVersionPreviewResult,
  ScheduleFeaturePriceVersionUseCase,
  ScheduleFeaturePriceVersionUseCaseResult,
} from '../../application/use-cases/schedule-feature-price-version.use-case';
import {
  SetTenantExemptUseCase,
  SetTenantExemptUseCaseResult,
} from '../../application/use-cases/set-tenant-exempt.use-case';
import {
  SuspendTenantByOperatorUseCase,
  SuspendTenantByOperatorUseCaseResult,
} from '../../application/use-cases/suspend-tenant-by-operator.use-case';
import {
  UnsuspendTenantUseCase,
  UnsuspendTenantUseCaseResult,
} from '../../application/use-cases/unsuspend-tenant.use-case';
import { mapBillingError } from '../http/billing-error.mapper';
import { PlatformOwnerGuard } from '../http/platform-owner.guard';

type PutPriceResponse =
  { priceId: string; versionId: string } | { priceId: string; selectable: false };

// The owner's way in to the operator cases (UC-111, UC-112, UC-137) from the dashboard, on the
// manager's own session: the same use cases as the key-guarded `/internal/*` controllers, with the
// audit actor taken from `RequestContext.actorId` (the signed-in staff UUID), never from the
// request. `ManagerRoleGuard` then `PlatformOwnerGuard` (404 for any other tenant) on EVERY route
// of the class: the one place the owner decision is taken in the backend. The tenant of the caller
// is not a parameter; `:tenantId` is the account being acted on. The correlation id is the one the
// correlation middleware set on the request.
@Controller('billing/operator')
@NoFeatureGate()
@SuspensionAccess('ANY_AUTHENTICATED')
@UseGuards(ManagerRoleGuard, PlatformOwnerGuard)
export class BillingOwnerOperatorController {
  constructor(
    private readonly context: RequestContext,
    private readonly listAccounts: ListOperatorAccountsUseCase,
    private readonly suspendTenant: SuspendTenantByOperatorUseCase,
    private readonly unsuspendTenant: UnsuspendTenantUseCase,
    private readonly extendGrace: ExtendGraceUseCase,
    private readonly setTenantExempt: SetTenantExemptUseCase,
    private readonly listPrices: ListOperatorPricesUseCase,
    private readonly createFeaturePrice: CreateFeaturePriceUseCase,
    private readonly adjustFeaturePrices: AdjustFeaturePricesUseCase,
    private readonly scheduleFeaturePriceVersion: ScheduleFeaturePriceVersionUseCase,
    private readonly retryPurge: RetryTenantPurgeUseCase,
    private readonly deleteTenant: OperatorDeleteTenantUseCase,
  ) {}

  @Get('accounts')
  accounts(
    @Query(new ZodValidationPipe(ListTenantBillingStatusSchema)) query: ListTenantBillingStatusDto,
  ): Promise<ListOperatorAccountsUseCaseResult> {
    return this.listAccounts.execute(query).catch(mapBillingError);
  }

  @Post('accounts/:tenantId/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OwnerOperatorActionSchema)) dto: OwnerOperatorActionDto,
    @Headers('x-correlation-id') correlationId: string,
  ): Promise<SuspendTenantByOperatorUseCaseResult> {
    return this.suspendTenant
      .execute({ tenantId, correlationId, ...dto, operator: this.operator() })
      .catch(mapBillingError);
  }

  @Post('accounts/:tenantId/unsuspend')
  @HttpCode(HttpStatus.OK)
  unsuspend(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OwnerOperatorActionSchema)) dto: OwnerOperatorActionDto,
    @Headers('x-correlation-id') correlationId: string,
  ): Promise<UnsuspendTenantUseCaseResult> {
    return this.unsuspendTenant
      .execute({ tenantId, correlationId, ...dto, operator: this.operator() })
      .catch(mapBillingError);
  }

  @Post('accounts/:tenantId/grace')
  @HttpCode(HttpStatus.OK)
  grace(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OwnerExtendGraceSchema)) dto: OwnerExtendGraceDto,
  ): Promise<ExtendGraceUseCaseResult> {
    return this.extendGrace
      .execute({ tenantId, ...dto, operator: this.operator() })
      .catch(mapBillingError);
  }

  @Put('accounts/:tenantId/exempt')
  @HttpCode(HttpStatus.OK)
  exempt(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OwnerSetExemptSchema)) dto: OwnerSetExemptDto,
    @Headers('x-correlation-id') correlationId: string,
  ): Promise<SetTenantExemptUseCaseResult> {
    return this.setTenantExempt
      .execute({ tenantId, correlationId, ...dto, operator: this.operator() })
      .catch(mapBillingError);
  }

  // UC-147: asks for the erasure of a tenant suspended for at least 24 hours. The typed reason is
  // validated by the schema and goes no further: only the fixed reason code is audited.
  // `202`: the erasure runs asynchronously.
  @Post('accounts/:tenantId/delete')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteAccount(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OwnerDeleteTenantSchema)) { confirmSlug }: OwnerDeleteTenantDto,
    @Headers('x-correlation-id') correlationId: string,
  ): Promise<OperatorDeleteTenantUseCaseResult> {
    return this.deleteTenant
      .execute({ tenantId, confirmSlug, correlationId, operator: this.operator() })
      .catch(mapBillingError);
  }

  // UC-149: resumes a failed or stalled purge. No body: a retry records no reason, so no free text
  // can reach the audit row, an event or a log. `202`: the work resumes asynchronously.
  @Post('accounts/:tenantId/purge/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  retryTenantPurge(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Headers('x-correlation-id') correlationId: string,
  ): Promise<RetryTenantPurgeUseCaseResult> {
    return this.retryPurge
      .execute({ tenantId, correlationId, operator: this.operator() })
      .catch(mapBillingError);
  }

  @Get('prices')
  prices(
    @Query(new ZodValidationPipe(ListPricesQuerySchema)) { countryCode }: { countryCode: string },
  ): Promise<ListOperatorPricesUseCaseResult> {
    return this.listPrices.execute({ countryCode }).catch(mapBillingError);
  }

  // A body with `selectable: false` hides a price (200); any other creates one (201).
  @Put('prices')
  async putPrice(
    @Body(new ZodValidationPipe(OwnerPutFeaturePriceSchema)) dto: OwnerPutFeaturePriceDto,
    @Headers('x-correlation-id') correlationId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PutPriceResponse> {
    const common = {
      featureKey: dto.featureKey,
      countryCode: dto.countryCode,
      tier: dto.tier,
      cycle: dto.cycle,
      operator: this.operator(),
      reason: dto.reason,
      correlationId,
    };
    const result = await this.createFeaturePrice
      .execute(
        'selectable' in dto ? { kind: 'HIDE', ...common } : { kind: 'CREATE', ...common, ...dto },
      )
      .catch(mapBillingError);
    if (result.kind === 'HIDDEN') {
      response.status(HttpStatus.OK);
      return { priceId: result.priceId, selectable: result.selectable };
    }
    response.status(HttpStatus.CREATED);
    return { priceId: result.priceId, versionId: result.versionId };
  }

  @Post('prices/adjust')
  async adjust(
    @Query(new ZodValidationPipe(DryRunQuerySchema)) { dryRun }: DryRunQueryDto,
    @Body(new ZodValidationPipe(OwnerAdjustFeaturePricesSchema)) dto: OwnerAdjustFeaturePricesDto,
    @Headers('x-correlation-id') correlationId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AdjustFeaturePricesPreviewResult | AdjustFeaturePricesUseCaseResult> {
    const input = { ...dto, operator: this.operator(), correlationId };
    if (dryRun) {
      const preview = await this.adjustFeaturePrices.preview(input).catch(mapBillingError);
      response.status(HttpStatus.OK);
      return preview;
    }
    const { expectedPreviewHash } = dto;
    if (expectedPreviewHash === undefined) {
      throw throwProblemDetail(
        HttpStatus.BAD_REQUEST,
        GenericErrorCode.FIELD_REQUIRED,
        'expectedPreviewHash is required to apply an adjustment',
        'expectedPreviewHash',
      );
    }
    const applied = await this.adjustFeaturePrices
      .execute({ ...input, expectedPreviewHash })
      .catch(mapBillingError);
    response.status(HttpStatus.CREATED);
    return applied;
  }

  @Post('prices/:featureKey/:countryCode/:tier/versions')
  async schedule(
    @Param(new ZodValidationPipe(FeaturePricePathSchema)) path: FeaturePricePathDto,
    @Query(new ZodValidationPipe(DryRunQuerySchema)) { dryRun }: DryRunQueryDto,
    @Body(new ZodValidationPipe(OwnerScheduleFeaturePriceVersionSchema))
    dto: OwnerScheduleFeaturePriceVersionDto,
    @Headers('x-correlation-id') correlationId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ScheduleFeaturePriceVersionPreviewResult | ScheduleFeaturePriceVersionUseCaseResult> {
    const input = { ...path, ...dto, operator: this.operator(), correlationId };
    if (dryRun) {
      const preview = await this.scheduleFeaturePriceVersion.preview(input).catch(mapBillingError);
      response.status(HttpStatus.OK);
      return preview;
    }
    const scheduled = await this.scheduleFeaturePriceVersion.execute(input).catch(mapBillingError);
    response.status(HttpStatus.CREATED);
    return scheduled;
  }

  /**
   * The audit actor: the signed-in staff member's id (`X-Actor-ID` through `RequestContext`),
   * verified by the BFF, never a request field. A manager request always has one; a missing id is
   * refused rather than recorded as an anonymous audit row.
   */
  private operator(): string {
    const actorId = this.context.actorId;
    if (actorId === undefined) {
      throw throwProblemDetail(
        HttpStatus.FORBIDDEN,
        undefined,
        'An authenticated actor is required',
      );
    }
    return actorId;
  }
}
