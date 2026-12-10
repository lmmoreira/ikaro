import { Service } from '../../domain/service.aggregate';
import { resolveApprovalMode } from './service-result.mapper';

// TD65: a one-off booking is born APPROVED only when every service in the basket resolves to
// AUTO_CONFIRM. A service override (Service.bookingPolicy.defaultApprovalMode) wins; a null
// override falls back to the tenant default (tenants.settings.booking.autoApproveEnabled).
// resolveApprovalMode() is the one resolution rule, shared with the recurring path and the
// service read — never re-derived here.
export function resolvesToAutoConfirm(
  services: Iterable<Service>,
  tenantAutoApproveEnabled: boolean,
): boolean {
  let any = false;
  for (const service of services) {
    any = true;
    const { defaultApprovalMode } = resolveApprovalMode(
      service.bookingPolicy,
      tenantAutoApproveEnabled,
    );
    if (defaultApprovalMode !== 'AUTO_CONFIRM') return false;
  }
  return any;
}
