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
  BillingAccessResponse,
  BillingCancelResponse,
  BillingDiscardResponse,
  BillingChargesResponse,
  BillingIdentityReadyResponse,
  BillingIdentityResponse,
  BillingPaymentLinkResponse,
  BillingPaymentReturnResponse,
  BillingPlanConfirmResponse,
  BillingPlanPreviewResponse,
  BillingPlanResponse,
  BillingPlanSaveResponse,
  BillingReactivateResponse,
  BillingSummaryResponse,
} from '@ikaro/types';
import {
  type BillingChargesQuery,
  BillingChargesQuerySchema,
  type BillingDiscardDto,
  BillingDiscardSchema,
  type BillingIdentityUpdateDto,
  BillingIdentityUpdateSchema,
  type PlanPreviewDto,
  PlanPreviewSchema,
} from '@ikaro/validation';
import { CurrentUser, CurrentUserPayload } from '../../shared/decorators/current-user.decorator';
import { Roles } from '../../shared/decorators/roles.decorator';
import { BackendHttpService } from '../../shared/http/backend-http.service';
import { AppLogger } from '../../shared/observability/app-logger';
import {
  toBillingAccessResponse,
  toBillingCancelResponse,
  toBillingDiscardResponse,
  toBillingChargesResponse,
  toBillingPlanConfirmResponse,
  toBillingPlanPreviewResponse,
  toBillingPlanResponse,
  toBillingPlanSaveResponse,
  toBillingReactivateResponse,
  toBillingSummaryResponse,
} from './billing.mapper';
import {
  toBillingIdentityResponse,
  toBillingIdentitySavedResponse,
} from './billing-identity.mapper';
import {
  toBillingPaymentLinkResponse,
  toBillingPaymentReturnResponse,
} from './billing-payment.mapper';
import {
  BackendBillingCancelSchema,
  BackendBillingDiscardSchema,
  BackendBillingChargesSchema,
  BackendBillingIdentitySavedSchema,
  BackendBillingIdentitySchema,
  BackendBillingPaymentLinkSchema,
  BackendBillingPaymentReturnSchema,
  BackendBillingPlanConfirmSchema,
  BackendBillingPlanPreviewSchema,
  BackendBillingPlanSaveSchema,
  BackendBillingPlanSchema,
  BackendBillingReactivateSchema,
  BackendBillingSummarySchema,
} from './billing.schemas';
import { AdmitTenantDenial } from '../../shared/decorators/admit-tenant-denial.decorator';
import { readTenantAccess } from './tenant-access.reader';

// The billing slice's authenticated routes. The tenant always comes from the JWT (the backend client
// forwards it), never from a parameter, and this layer adds no cache and no access check of its own:
// the backend owns entitlement and suspension (M25-S33).
@Controller('billing')
export class BillingController {
  private readonly logger = new AppLogger(BillingController.name);

  constructor(private readonly backendHttp: BackendHttpService) {}

  // The canonical read of operational state for the web (staff notice, customer badge, dashboard),
  // open to every authenticated role: no `@Roles`. The web reads this to learn that a tenant is
  // suspended (the suspended notice, the manager redirect), so it must answer for a suspended
  // tenant: no feature owns it, and every authenticated role may read it while suspended. The
  // backend port keeps the 300 s / 10 s cache.
  @Get('access')
  @AdmitTenantDenial()
  async getAccess(@CurrentUser() user: CurrentUserPayload): Promise<BillingAccessResponse> {
    const access = await readTenantAccess(this.backendHttp, user.tenantId, this.logger);
    return toBillingAccessResponse(user.role, access);
  }

  // The manager's billing page (UC-117). Manager-only; the backend route declares the suspension
  // policy that lets a suspended manager through, so this layer carries no annotation for it.
  @Get('summary')
  @Roles('MANAGER')
  async getSummary(): Promise<BillingSummaryResponse> {
    const raw = await this.backendHttp.get<unknown>('/billing/summary');
    return toBillingSummaryResponse(BackendBillingSummarySchema.parse(raw));
  }

  @Get('charges')
  @Roles('MANAGER')
  async getCharges(
    @Query(new ZodValidationPipe(BillingChargesQuerySchema)) query: BillingChargesQuery,
  ): Promise<BillingChargesResponse> {
    const raw = await this.backendHttp.get<unknown>('/billing/charges', {
      limit: query.limit,
      offset: query.offset,
    });
    return toBillingChargesResponse(BackendBillingChargesSchema.parse(raw));
  }

  // The "Dados de cobrança" tab (UC-118, M26-S16). Manager-only. The body rules are the shared
  // `BillingIdentityUpdateSchema` (the backend repeats them); the backend owns the country's tax id,
  // email and address validation and answers its typed errors, which this layer forwards.
  @Get('identity')
  @Roles('MANAGER')
  async getIdentity(): Promise<BillingIdentityResponse> {
    const raw = await this.backendHttp.get<unknown>('/billing/identity');
    return toBillingIdentityResponse(BackendBillingIdentitySchema.parse(raw));
  }

  @Put('identity')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async saveIdentity(
    @Body(new ZodValidationPipe(BillingIdentityUpdateSchema)) body: BillingIdentityUpdateDto,
  ): Promise<BillingIdentityReadyResponse> {
    const raw = await this.backendHttp.put<unknown>('/billing/identity', body);
    return toBillingIdentitySavedResponse(BackendBillingIdentitySavedSchema.parse(raw));
  }

  // The Plano tab (UC-136, M26-S17). Manager-only; the backend owns read-only and suspension.
  @Get('plan')
  @Roles('MANAGER')
  async getPlan(): Promise<BillingPlanResponse> {
    const raw = await this.backendHttp.get<unknown>('/billing/plan');
    return toBillingPlanResponse(BackendBillingPlanSchema.parse(raw));
  }

  // Nothing is saved: a preview of the proposed final selection and the plan it would cost.
  @Post('plan/preview')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async previewPlan(
    @Body(new ZodValidationPipe(PlanPreviewSchema)) body: PlanPreviewDto,
  ): Promise<BillingPlanPreviewResponse> {
    const raw = await this.backendHttp.post<unknown>('/billing/plan/preview', {
      items: body.items,
    });
    return toBillingPlanPreviewResponse(BackendBillingPlanPreviewSchema.parse(raw));
  }

  // UC-136 main flow 3 (M26-S19b): the backend validates, schedules and re-issues; this layer
  // forwards its typed refusals (read-only states, `BILLING_FEATURE_IN_USE` with its blockers) and
  // carries no check or annotation of its own (M25-S33).
  @Put('plan')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async savePlan(
    @Body(new ZodValidationPipe(PlanPreviewSchema)) body: PlanPreviewDto,
  ): Promise<BillingPlanSaveResponse> {
    const raw = await this.backendHttp.put<unknown>('/billing/plan', { items: body.items });
    return toBillingPlanSaveResponse(BackendBillingPlanSaveSchema.parse(raw));
  }

  // UC-136 A13: the trial's default selection confirmed unchanged; no body.
  @Post('plan/confirm')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async confirmPlan(): Promise<BillingPlanConfirmResponse> {
    const raw = await this.backendHttp.post<unknown>('/billing/plan/confirm', {});
    return toBillingPlanConfirmResponse(BackendBillingPlanConfirmSchema.parse(raw));
  }

  // UC-133: the backend owns every rule (the paid-period end, the immediate cases, the refusals)
  // and its typed errors pass through; this layer adds no check. No body.
  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async cancel(): Promise<BillingCancelResponse> {
    const raw = await this.backendHttp.post<unknown>('/billing/cancel', {});
    return toBillingCancelResponse(BackendBillingCancelSchema.parse(raw));
  }

  // UC-141: the manager discards a never-paid tenant. The backend owns every rule (the eligibility,
  // both rollout flags, the slug check) and its typed errors pass through; this layer adds none.
  @Post('discard')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async discard(
    @Body(new ZodValidationPipe(BillingDiscardSchema)) body: BillingDiscardDto,
  ): Promise<BillingDiscardResponse> {
    const raw = await this.backendHttp.post<unknown>('/billing/discard', body);
    return toBillingDiscardResponse(BackendBillingDiscardSchema.parse(raw));
  }

  // UC-134: undo a scheduled cancel or issue the recovery charge. The answer never carries a URL:
  // the web then calls `payment-link`. No body.
  @Post('reactivate')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async reactivate(): Promise<BillingReactivateResponse> {
    const raw = await this.backendHttp.post<unknown>('/billing/reactivate', {});
    return toBillingReactivateResponse(BackendBillingReactivateSchema.parse(raw));
  }

  // UC-119: the one route that returns a provider URL. The backend owns "is it payable" and
  // "is the tenant suspended" (the manager of a suspended tenant still reaches it); this layer
  // forwards its typed errors and adds no check of its own.
  @Post('charges/:chargeId/payment-link')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async getPaymentLink(
    @Param('chargeId', CanonicalParseUUIDPipe) chargeId: string,
  ): Promise<BillingPaymentLinkResponse> {
    const raw = await this.backendHttp.post<unknown>(
      `/billing/charges/${chargeId}/payment-link`,
      {},
    );
    return toBillingPaymentLinkResponse(BackendBillingPaymentLinkSchema.parse(raw));
  }

  // UC-119 / UC-116: called when the manager returns from the hosted page. The backend never fails
  // it because the provider is unreachable, so neither does this.
  @Post('charges/:chargeId/payment-return')
  @HttpCode(HttpStatus.OK)
  @Roles('MANAGER')
  async recordPaymentReturn(
    @Param('chargeId', CanonicalParseUUIDPipe) chargeId: string,
  ): Promise<BillingPaymentReturnResponse> {
    const raw = await this.backendHttp.post<unknown>(
      `/billing/charges/${chargeId}/payment-return`,
      {},
    );
    return toBillingPaymentReturnResponse(BackendBillingPaymentReturnSchema.parse(raw));
  }
}
