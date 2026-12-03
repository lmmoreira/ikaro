import { z } from 'zod';

// `POST /internal/staff/resend-first-manager-invitation` (UC-127 A10). The BFF fills both fields
// from its signed resend credential, never from a client value.
export const ResendFirstManagerInvitationSchema = z.object({
  tenantId: z.uuid(),
  email: z.email().max(255),
});

export type ResendFirstManagerInvitationDto = z.infer<typeof ResendFirstManagerInvitationSchema>;
