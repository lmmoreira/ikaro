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
  UseGuards,
} from '@nestjs/common';
import {
  CanonicalParseUUIDPipe,
  NoFeatureGate,
  SuspensionAccess,
  ZodValidationPipe,
} from '@ikaro/nestjs-http';
import {
  type BillingChargesQuery,
  type BillingDiscardDto,
  BillingDiscardSchema,
  BillingChargesQuerySchema,
  type BillingIdentityUpdateDto,
  BillingIdentityUpdateSchema,
  type PlanPreviewDto,
  PlanPreviewSchema,
} from '@ikaro/validation';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { RequestContext } from '../../../../shared/request/request-context';
import {
  GetBillingIdentityUseCase,
  GetBillingIdentityUseCaseResult,
} from '../../application/use-cases/get-billing-identity.use-case';
import {
  GetBillingSummaryUseCase,
  GetBillingSummaryUseCaseResult,
} from '../../application/use-cases/get-billing-summary.use-case';
import {
  GetOrRegenerateChargePaymentLinkUseCase,
  GetOrRegenerateChargePaymentLinkUseCaseResult,
} from '../../application/use-cases/get-or-regenerate-charge-payment-link.use-case';
import {
  GetPlanCatalogUseCase,
  GetPlanCatalogUseCaseResult,
} from '../../application/use-cases/get-plan-catalog.use-case';
import {
  ListBillingChargesUseCase,
  ListBillingChargesUseCaseResult,
} from '../../application/use-cases/list-billing-charges.use-case';
import {
  PreviewPlanSelectionUseCase,
  PreviewPlanSelectionUseCaseResult,
} from '../../application/use-cases/preview-plan-selection.use-case';
import {
  CancelSubscriptionUseCase,
  CancelSubscriptionUseCaseResult,
} from '../../application/use-cases/cancel-subscription.use-case';
import {
  DiscardTrialUseCase,
  type DiscardTrialUseCaseResult,
} from '../../application/use-cases/discard-trial.use-case';
import {
  ConfirmPlanUseCase,
  ConfirmPlanUseCaseResult,
} from '../../application/use-cases/confirm-plan.use-case';
import {
  ReactivateSubscriptionUseCase,
  ReactivateSubscriptionUseCaseResult,
} from '../../application/use-cases/reactivate-subscription.use-case';
import {
  RecordPaymentReturnUseCase,
  RecordPaymentReturnUseCaseResult,
} from '../../application/use-cases/record-payment-return.use-case';
import {
  SavePlanUseCase,
  SavePlanUseCaseResult,
} from '../../application/use-cases/save-plan.use-case';
import {
  UpdateBillingIdentityUseCase,
  UpdateBillingIdentityUseCaseResult,
} from '../../application/use-cases/update-billing-identity.use-case';
import { mapBillingError } from '../http/billing-error.mapper';

// The manager's billing page (UC-117) and the way they pay (UC-119). The tenant is the caller's own,
// from `RequestContext` (never a parameter). No feature owns billing (`@NoFeatureGate()`), and a
// suspended manager must still reach it: it is the only page they can (`MANAGER_BILLING` admits
// `MANAGER` only, and the role guard repeats that at the route). The reads take no lock; the two
// payment routes lock one charge row inside their use cases.
@Controller('billing')
@NoFeatureGate()
@SuspensionAccess('MANAGER_BILLING')
@UseGuards(ManagerRoleGuard)
export class BillingController {
  constructor(
    private readonly getSummary: GetBillingSummaryUseCase,
    private readonly listCharges: ListBillingChargesUseCase,
    private readonly getPlanCatalog: GetPlanCatalogUseCase,
    private readonly previewPlanSelection: PreviewPlanSelectionUseCase,
    private readonly savePlanUseCase: SavePlanUseCase,
    private readonly confirmPlanUseCase: ConfirmPlanUseCase,
    private readonly cancelSubscription: CancelSubscriptionUseCase,
    private readonly discardTrial: DiscardTrialUseCase,
    private readonly reactivateSubscription: ReactivateSubscriptionUseCase,
    private readonly paymentLink: GetOrRegenerateChargePaymentLinkUseCase,
    private readonly paymentReturn: RecordPaymentReturnUseCase,
    private readonly getIdentity: GetBillingIdentityUseCase,
    private readonly updateIdentity: UpdateBillingIdentityUseCase,
    private readonly requestContext: RequestContext,
  ) {}

  @Get('summary')
  @HttpCode(HttpStatus.OK)
  summary(): Promise<GetBillingSummaryUseCaseResult> {
    return this.getSummary
      .execute({ tenantId: this.requestContext.tenantId })
      .catch(mapBillingError);
  }

  @Get('charges')
  @HttpCode(HttpStatus.OK)
  charges(
    @Query(new ZodValidationPipe(BillingChargesQuerySchema)) query: BillingChargesQuery,
  ): Promise<ListBillingChargesUseCaseResult> {
    return this.listCharges
      .execute({ tenantId: this.requestContext.tenantId, ...query })
      .catch(mapBillingError);
  }

  // The "Dados de cobrança" tab (UC-118, M26-S16). The save is a partial update under the account
  // row lock; it never calls the provider.
  @Get('identity')
  @HttpCode(HttpStatus.OK)
  identity(): Promise<GetBillingIdentityUseCaseResult> {
    return this.getIdentity
      .execute({ tenantId: this.requestContext.tenantId })
      .catch(mapBillingError);
  }

  @Put('identity')
  @HttpCode(HttpStatus.OK)
  saveIdentity(
    @Body(new ZodValidationPipe(BillingIdentityUpdateSchema)) body: BillingIdentityUpdateDto,
  ): Promise<UpdateBillingIdentityUseCaseResult> {
    return this.updateIdentity
      .execute({ ...body, tenantId: this.requestContext.tenantId })
      .catch(mapBillingError);
  }

  // The Plano tab (UC-136, M26-S17): read-only. The read-only states are reported in the answer,
  // never enforced here; the save is where a read-only plan is refused.
  @Get('plan')
  @HttpCode(HttpStatus.OK)
  plan(): Promise<GetPlanCatalogUseCaseResult> {
    return this.getPlanCatalog
      .execute({ tenantId: this.requestContext.tenantId })
      .catch(mapBillingError);
  }

  // A preview saves nothing and does not run the BOOKING-removal guard (checked at save only).
  @Post('plan/preview')
  @HttpCode(HttpStatus.OK)
  previewPlan(
    @Body(new ZodValidationPipe(PlanPreviewSchema)) body: PlanPreviewDto,
  ): Promise<PreviewPlanSelectionUseCaseResult> {
    return this.previewPlanSelection
      .execute({ tenantId: this.requestContext.tenantId, items: body.items })
      .catch(mapBillingError);
  }

  // UC-136 main flow 3 (M26-S19b): schedules the next-period selection under the subscription row
  // lock; during a trial it also confirms the plan. A manager of tenant A can only ever save A's plan.
  @Put('plan')
  @HttpCode(HttpStatus.OK)
  savePlan(
    @Body(new ZodValidationPipe(PlanPreviewSchema)) body: PlanPreviewDto,
  ): Promise<SavePlanUseCaseResult> {
    return this.savePlanUseCase
      .execute({
        tenantId: this.requestContext.tenantId,
        items: body.items,
        actorId: this.requestContext.actorId!,
        correlationId: this.requestContext.correlationId,
      })
      .catch(mapBillingError);
  }

  // UC-136 A13: the trial's default selection confirmed unchanged; no body.
  @Post('plan/confirm')
  @HttpCode(HttpStatus.OK)
  confirmPlan(): Promise<ConfirmPlanUseCaseResult> {
    return this.confirmPlanUseCase
      .execute({
        tenantId: this.requestContext.tenantId,
        correlationId: this.requestContext.correlationId,
      })
      .catch(mapBillingError);
  }

  // UC-133: cancel (scheduled to the end of the paid period, or immediate when nothing is paid).
  // The tenant is the caller's own; nothing is refunded. No body.
  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  cancel(): Promise<CancelSubscriptionUseCaseResult> {
    return this.cancelSubscription
      .execute({
        tenantId: this.requestContext.tenantId,
        correlationId: this.requestContext.correlationId,
      })
      .catch(mapBillingError);
  }

  // UC-141: the manager discards a never-paid tenant. A suspension (reason `SELF_DISCARD`), not a
  // purge request: the response is the earliest instant the daily sweep can erase it. The tenant is
  // the caller's own; `MANAGER_BILLING` keeps the route reachable once the tenant is suspended.
  @Post('discard')
  @HttpCode(HttpStatus.OK)
  discard(
    @Body(new ZodValidationPipe(BillingDiscardSchema)) body: BillingDiscardDto,
  ): Promise<DiscardTrialUseCaseResult> {
    return this.discardTrial
      .execute({
        tenantId: this.requestContext.tenantId,
        correlationId: this.requestContext.correlationId,
        confirmSlug: body.confirmSlug,
      })
      .catch(mapBillingError);
  }

  // UC-134: undo a scheduled cancel, or cancel the stale charge and issue the one-month recovery
  // charge. Reachable while suspended (`MANAGER_BILLING`). Never returns a payment URL. No body.
  @Post('reactivate')
  @HttpCode(HttpStatus.OK)
  reactivate(): Promise<ReactivateSubscriptionUseCaseResult> {
    return this.reactivateSubscription
      .execute({
        tenantId: this.requestContext.tenantId,
        correlationId: this.requestContext.correlationId,
      })
      .catch(mapBillingError);
  }

  // UC-119: the hosted payment URL of one of the tenant's own charges (a charge id of another
  // tenant is "not found"). The response is the one place a URL is returned.
  @Post('charges/:chargeId/payment-link')
  @HttpCode(HttpStatus.OK)
  getPaymentLink(
    @Param('chargeId', CanonicalParseUUIDPipe) chargeId: string,
  ): Promise<GetOrRegenerateChargePaymentLinkUseCaseResult> {
    return this.paymentLink
      .execute({ tenantId: this.requestContext.tenantId, chargeId })
      .catch(mapBillingError);
  }

  // UC-119 / UC-116: the manager is back from the hosted page. Never fails because the provider is
  // unreachable; the answer is the charge's current state.
  @Post('charges/:chargeId/payment-return')
  @HttpCode(HttpStatus.OK)
  recordPaymentReturn(
    @Param('chargeId', CanonicalParseUUIDPipe) chargeId: string,
  ): Promise<RecordPaymentReturnUseCaseResult> {
    return this.paymentReturn
      .execute({
        tenantId: this.requestContext.tenantId,
        chargeId,
        correlationId: this.requestContext.correlationId,
      })
      .catch(mapBillingError);
  }
}
