import {
  Body,
  Controller,
  Headers,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  NoFeatureGate,
  SuspensionAccess,
  throwProblemDetail,
  ZodValidationPipe,
} from '@ikaro/nestjs-http';
import { GenericErrorCode } from '@ikaro/types/protocol/errors';
import type { Response } from 'express';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { PlatformAdminGuard } from '../../../../shared/guards/platform-admin.guard';
import {
  AdjustFeaturePricesDto,
  AdjustFeaturePricesSchema,
  DryRunQueryDto,
  DryRunQuerySchema,
  FeaturePricePathDto,
  FeaturePricePathSchema,
  PutFeaturePriceDto,
  PutFeaturePriceSchema,
  ScheduleFeaturePriceVersionDto,
  ScheduleFeaturePriceVersionSchema,
} from '../../application/dtos/feature-price-admin.dto';
import {
  AdjustFeaturePricesPreviewResult,
  AdjustFeaturePricesUseCase,
  AdjustFeaturePricesUseCaseResult,
} from '../../application/use-cases/adjust-feature-prices.use-case';
import { CreateFeaturePriceUseCase } from '../../application/use-cases/create-feature-price.use-case';
import {
  ScheduleFeaturePriceVersionPreviewResult,
  ScheduleFeaturePriceVersionUseCase,
  ScheduleFeaturePriceVersionUseCaseResult,
} from '../../application/use-cases/schedule-feature-price-version.use-case';
import { mapBillingError } from '../http/billing-error.mapper';

type PutFeaturePriceResponse =
  { priceId: string; versionId: string } | { priceId: string; selectable: false };

// The operator's price changes (UC-112), on both keys: `X-Internal-Key` and `X-Platform-Admin-Key`,
// reachable only from the relay VM (`scripts/billing-operator.sh`). Tenant-less like every
// `/internal/*` route. A thin forwarder: the notice rule, the lock, the hash check and the fan-out
// are the use cases'. The correlation id is the one the correlation middleware set on the request,
// so the announcement events link back to the operator call.
@UseGuards(InternalApiGuard, PlatformAdminGuard)
@NoFeatureGate()
@SuspensionAccess('ANY_AUTHENTICATED')
@Controller('internal/billing/feature-prices')
export class InternalBillingPricesAdminController {
  constructor(
    private readonly createFeaturePrice: CreateFeaturePriceUseCase,
    private readonly adjustFeaturePrices: AdjustFeaturePricesUseCase,
    private readonly scheduleFeaturePriceVersion: ScheduleFeaturePriceVersionUseCase,
  ) {}

  // A body with `selectable: false` hides a price (200); any other creates one (201).
  @Put()
  async put(
    @Body(new ZodValidationPipe(PutFeaturePriceSchema)) dto: PutFeaturePriceDto,
    @Headers('x-correlation-id') correlationId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PutFeaturePriceResponse> {
    const common = {
      featureKey: dto.featureKey,
      countryCode: dto.countryCode,
      tier: dto.tier,
      cycle: dto.cycle,
      operator: dto.operator,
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

  @Post('adjust')
  async adjust(
    @Query(new ZodValidationPipe(DryRunQuerySchema)) { dryRun }: DryRunQueryDto,
    @Body(new ZodValidationPipe(AdjustFeaturePricesSchema)) dto: AdjustFeaturePricesDto,
    @Headers('x-correlation-id') correlationId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AdjustFeaturePricesPreviewResult | AdjustFeaturePricesUseCaseResult> {
    const input = { ...dto, correlationId };
    if (dryRun) {
      const preview = await this.adjustFeaturePrices.preview(input).catch(mapBillingError);
      response.status(HttpStatus.OK);
      return preview;
    }
    const { expectedPreviewHash } = dto;
    if (expectedPreviewHash === undefined) {
      return Promise.reject(
        throwProblemDetail(
          HttpStatus.BAD_REQUEST,
          GenericErrorCode.FIELD_REQUIRED,
          'expectedPreviewHash is required to apply an adjustment',
          'expectedPreviewHash',
        ),
      );
    }
    const applied = await this.adjustFeaturePrices
      .execute({ ...input, expectedPreviewHash })
      .catch(mapBillingError);
    response.status(HttpStatus.CREATED);
    return applied;
  }

  @Post(':featureKey/:countryCode/:tier/versions')
  async schedule(
    @Param(new ZodValidationPipe(FeaturePricePathSchema)) path: FeaturePricePathDto,
    @Query(new ZodValidationPipe(DryRunQuerySchema)) { dryRun }: DryRunQueryDto,
    @Body(new ZodValidationPipe(ScheduleFeaturePriceVersionSchema))
    dto: ScheduleFeaturePriceVersionDto,
    @Headers('x-correlation-id') correlationId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ScheduleFeaturePriceVersionPreviewResult | ScheduleFeaturePriceVersionUseCaseResult> {
    const input = { ...path, ...dto, correlationId };
    if (dryRun) {
      const preview = await this.scheduleFeaturePriceVersion.preview(input).catch(mapBillingError);
      response.status(HttpStatus.OK);
      return preview;
    }
    const scheduled = await this.scheduleFeaturePriceVersion.execute(input).catch(mapBillingError);
    response.status(HttpStatus.CREATED);
    return scheduled;
  }
}
