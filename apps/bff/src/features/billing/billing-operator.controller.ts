import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CanonicalParseUUIDPipe, ZodValidationPipe } from '@ikaro/nestjs-http';
import type {
  BillingOperatorAccountsResponse,
  BillingOperatorAdjustAppliedResponse,
  BillingOperatorAdjustPreviewResponse,
  BillingOperatorContextResponse,
  BillingOperatorPricesResponse,
  BillingOperatorPurgeRequestedResponse,
  BillingOperatorPurgeRetryResponse,
  BillingOperatorPutPriceResponse,
  BillingOperatorScheduleAppliedResponse,
  BillingOperatorSchedulePreviewResponse,
  BillingOperatorStateResponse,
} from '@ikaro/types';
import { Roles } from '../../shared/decorators/roles.decorator';
import { BackendHttpService } from '../../shared/http/backend-http.service';
import {
  BackendOperatorAccountsSchema,
  BackendOperatorAdjustAppliedSchema,
  BackendOperatorAdjustPreviewSchema,
  BackendOperatorContextSchema,
  BackendOperatorPricesSchema,
  BackendOperatorPurgeRequestedSchema,
  BackendOperatorPurgeRetrySchema,
  BackendOperatorPutPriceSchema,
  BackendOperatorScheduleAppliedSchema,
  BackendOperatorSchedulePreviewSchema,
  BackendOperatorStateSchema,
  type OperatorAccountsQuery,
  OperatorAccountsQuerySchema,
  type OperatorAdjustBody,
  OperatorAdjustBodySchema,
  type OperatorDryRunQuery,
  OperatorDryRunQuerySchema,
  type OperatorActionBody,
  OperatorActionBodySchema,
  type OperatorDeleteBody,
  OperatorDeleteBodySchema,
  type OperatorExemptBody,
  OperatorExemptBodySchema,
  type OperatorGraceBody,
  OperatorGraceBodySchema,
  type OperatorPricePath,
  OperatorPricePathSchema,
  type OperatorPricesQuery,
  OperatorPricesQuerySchema,
  type OperatorPutPriceBody,
  OperatorPutPriceBodySchema,
  type OperatorScheduleBody,
  OperatorScheduleBodySchema,
} from './billing-operator.schemas';

// The platform owner's "Somente Ikaro" routes (M26-S42, UC-111 / UC-112 / UC-137). Manager-only,
// a pure forward: the BACKEND decides who the owner is and answers `404` to every other tenant
// (`PlatformOwnerGuard`), and it takes the audit actor from the signed-in session. This layer
// carries no owner check, no annotation and no cache of its own (CLAUDE.md §7: a layer never
// re-implements a decision another layer already makes), and forwards the backend's typed 404 / 409
// / 422 untouched. A body never carries an `operator`: it would be stripped here and ignored there.
@Controller('billing/operator')
export class BillingOperatorController {
  constructor(private readonly backendHttp: BackendHttpService) {}

  // The nav's one question: is this manager the platform owner? Answers `false` (never 404) for
  // any other tenant so the section's item simply stays hidden.
  @Get('context')
  @Roles('MANAGER')
  async getContext(): Promise<BillingOperatorContextResponse> {
    const raw = await this.backendHttp.get<unknown>('/billing/operator/context');
    return BackendOperatorContextSchema.parse(raw);
  }

  @Get('accounts')
  @Roles('MANAGER')
  async listAccounts(
    @Query(new ZodValidationPipe(OperatorAccountsQuerySchema)) query: OperatorAccountsQuery,
  ): Promise<BillingOperatorAccountsResponse> {
    const raw = await this.backendHttp.get<unknown>('/billing/operator/accounts', {
      status: query.status,
      tenantId: query.tenantId,
      limit: query.limit,
      offset: query.offset,
    });
    return BackendOperatorAccountsSchema.parse(raw);
  }

  @Post('accounts/:tenantId/suspend')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  suspend(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OperatorActionBodySchema)) body: OperatorActionBody,
  ): Promise<BillingOperatorStateResponse> {
    return this.write('post', `/billing/operator/accounts/${tenantId}/suspend`, body);
  }

  @Post('accounts/:tenantId/unsuspend')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  unsuspend(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OperatorActionBodySchema)) body: OperatorActionBody,
  ): Promise<BillingOperatorStateResponse> {
    return this.write('post', `/billing/operator/accounts/${tenantId}/unsuspend`, body);
  }

  @Post('accounts/:tenantId/grace')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  grace(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OperatorGraceBodySchema)) body: OperatorGraceBody,
  ): Promise<BillingOperatorStateResponse> {
    return this.write('post', `/billing/operator/accounts/${tenantId}/grace`, body);
  }

  @Put('accounts/:tenantId/exempt')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  exempt(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OperatorExemptBodySchema)) body: OperatorExemptBody,
  ): Promise<BillingOperatorStateResponse> {
    return this.write('put', `/billing/operator/accounts/${tenantId}/exempt`, body);
  }

  // UC-147: the backend owns every rule (the slug check, 24 h of suspension, the owner tenant, a job
  // in flight) and answers its typed 400 / 403 / 409; this forward carries none of them.
  @Post('accounts/:tenantId/delete')
  @HttpCode(HttpStatus.ACCEPTED)
  @Roles('MANAGER')
  async deleteTenant(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OperatorDeleteBodySchema)) body: OperatorDeleteBody,
  ): Promise<BillingOperatorPurgeRequestedResponse> {
    const raw = await this.backendHttp.post<unknown>(
      `/billing/operator/accounts/${tenantId}/delete`,
      body,
    );
    return BackendOperatorPurgeRequestedSchema.parse(raw);
  }

  // UC-149: no body; the backend re-checks "FAILED or stalled" under the job row lock.
  @Post('accounts/:tenantId/purge/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @Roles('MANAGER')
  async retryPurge(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
  ): Promise<BillingOperatorPurgeRetryResponse> {
    const raw = await this.backendHttp.post<unknown>(
      `/billing/operator/accounts/${tenantId}/purge/retry`,
      {},
    );
    return BackendOperatorPurgeRetrySchema.parse(raw);
  }

  @Get('prices')
  @Roles('MANAGER')
  async listPrices(
    @Query(new ZodValidationPipe(OperatorPricesQuerySchema)) query: OperatorPricesQuery,
  ): Promise<BillingOperatorPricesResponse> {
    const raw = await this.backendHttp.get<unknown>('/billing/operator/prices', {
      countryCode: query.countryCode,
    });
    return BackendOperatorPricesSchema.parse(raw);
  }

  // A body with `selectable: false` hides a price (backend 200); any other creates one (201). The
  // web only needs the body, so the status the backend chose is not re-derived here.
  @Put('prices')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async putPrice(
    @Body(new ZodValidationPipe(OperatorPutPriceBodySchema)) body: OperatorPutPriceBody,
  ): Promise<BillingOperatorPutPriceResponse> {
    const raw = await this.backendHttp.put<unknown>('/billing/operator/prices', body);
    return BackendOperatorPutPriceSchema.parse(raw);
  }

  // `?dryRun=true` previews and saves nothing; otherwise the body must carry the preview's hash.
  @Post('prices/adjust')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async adjust(
    @Query(new ZodValidationPipe(OperatorDryRunQuerySchema)) query: OperatorDryRunQuery,
    @Body(new ZodValidationPipe(OperatorAdjustBodySchema)) body: OperatorAdjustBody,
  ): Promise<BillingOperatorAdjustPreviewResponse | BillingOperatorAdjustAppliedResponse> {
    const dryRun = query.dryRun === 'true';
    const raw = await this.backendHttp.post<unknown>(
      `/billing/operator/prices/adjust${dryRun ? '?dryRun=true' : ''}`,
      body,
    );
    return dryRun
      ? BackendOperatorAdjustPreviewSchema.parse(raw)
      : BackendOperatorAdjustAppliedSchema.parse(raw);
  }

  @Post('prices/:featureKey/:countryCode/:tier/versions')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async schedule(
    @Param(new ZodValidationPipe(OperatorPricePathSchema)) path: OperatorPricePath,
    @Query(new ZodValidationPipe(OperatorDryRunQuerySchema)) query: OperatorDryRunQuery,
    @Body(new ZodValidationPipe(OperatorScheduleBodySchema)) body: OperatorScheduleBody,
  ): Promise<BillingOperatorSchedulePreviewResponse | BillingOperatorScheduleAppliedResponse> {
    const dryRun = query.dryRun === 'true';
    const raw = await this.backendHttp.post<unknown>(
      `/billing/operator/prices/${path.featureKey}/${path.countryCode}/${path.tier}/versions${dryRun ? '?dryRun=true' : ''}`,
      body,
    );
    return dryRun
      ? BackendOperatorSchedulePreviewSchema.parse(raw)
      : BackendOperatorScheduleAppliedSchema.parse(raw);
  }

  private async write(
    method: 'post' | 'put',
    path: string,
    body: unknown,
  ): Promise<BillingOperatorStateResponse> {
    const raw = await this.backendHttp[method]<unknown>(path, body);
    return BackendOperatorStateSchema.parse(raw);
  }
}
