export interface BookingLineForResolution {
  lineId: string;
  serviceId: string;
  durationMinsAtBooking: number;
}

// One customer-chosen resource for one CUSTOMER_CHOICE requirement (M23-S01), identified by the
// requirement itself (TD72): a requirement id belongs to exactly one service or leg, so the service
// and the leg are implied. AUTO_ANY/AUTO_FUNGIBLE_POOL/NONE requirements never consult these — an
// entry for one of those is simply ignored, never an error, so approve-booking/reschedule-booking's
// "replay every existing assignment regardless of its original selectionMode" re-resolution stays
// safe. resource-selection-resolution.helpers.ts builds these from a request's picks.
export interface ResourceSelectionInput {
  requirementId: string;
  resourceId: string;
}
