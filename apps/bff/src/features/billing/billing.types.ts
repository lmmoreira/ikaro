import type { z } from 'zod';
import type { BackendPublicPricesSchema } from './billing.public.schemas';
import type {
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
  BackendTenantAccessSchema,
} from './billing.schemas';

/** What the BFF keeps of the backend's access answer (never the reason or the internal markers). */
export type BackendTenantAccess = z.infer<typeof BackendTenantAccessSchema>;

/** The backend's billing summary after the boundary parse: only the declared fields remain. */
export type BackendBillingSummary = z.infer<typeof BackendBillingSummarySchema>;

/** The backend's charge history page after the boundary parse. */
export type BackendBillingCharges = z.infer<typeof BackendBillingChargesSchema>;

/** The backend's plan catalog after the boundary parse. */
export type BackendBillingPlan = z.infer<typeof BackendBillingPlanSchema>;

/** The backend's plan preview after the boundary parse. */
export type BackendBillingPlanPreview = z.infer<typeof BackendBillingPlanPreviewSchema>;

/** The backend's plan save answer after the boundary parse. */
export type BackendBillingPlanSave = z.infer<typeof BackendBillingPlanSaveSchema>;

/** The backend's trial plan confirm answer after the boundary parse. */
export type BackendBillingPlanConfirm = z.infer<typeof BackendBillingPlanConfirmSchema>;

/** The backend's cancel answer after the boundary parse (UC-133). */
export type BackendBillingCancel = z.infer<typeof BackendBillingCancelSchema>;
export type BackendBillingDiscard = z.infer<typeof BackendBillingDiscardSchema>;

/** The backend's reactivate answer after the boundary parse (UC-134): the recovery charge, never a URL. */
export type BackendBillingReactivate = z.infer<typeof BackendBillingReactivateSchema>;

/** The backend's payment link after the boundary parse: the only place a provider URL survives. */
export type BackendBillingPaymentLink = z.infer<typeof BackendBillingPaymentLinkSchema>;

/** The backend's payment-return answer after the boundary parse. */
export type BackendBillingPaymentReturn = z.infer<typeof BackendBillingPaymentReturnSchema>;

/** The backend's public price list after the boundary parse (UC-128). */
export type BackendPublicPrices = z.infer<typeof BackendPublicPricesSchema>;

/** The backend's billing identity read after the boundary parse. */
export type BackendBillingIdentity = z.infer<typeof BackendBillingIdentitySchema>;

/** The backend's billing identity save answer after the boundary parse. */
export type BackendBillingIdentitySaved = z.infer<typeof BackendBillingIdentitySavedSchema>;
