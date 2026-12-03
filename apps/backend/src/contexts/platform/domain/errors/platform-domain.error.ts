import { PlatformErrorCode, SignupErrorCode } from '@ikaro/types/protocol/errors';
import { DomainErrorShape } from '../../../../shared/domain/domain-error-shape';

export class PlatformDomainError extends Error implements DomainErrorShape {
  readonly code: PlatformErrorCode;
  readonly field?: string;

  constructor(message: string, code: PlatformErrorCode, field?: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'PlatformDomainError';
    this.code = code;
    this.field = field;
  }
}

export class SlugAlreadyTakenError extends PlatformDomainError {
  constructor(slug: string) {
    super(`Slug '${slug}' is already in use`, PlatformErrorCode.SLUG_ALREADY_TAKEN, 'slug');
    this.name = 'SlugAlreadyTakenError';
  }
}

/**
 * A word the platform keeps for itself (UC-128). Its code is a `SignupErrorCode`, not a
 * `PlatformErrorCode`: the operator path and the public signup path answer the same `422`.
 */
export class SlugReservedError extends Error implements DomainErrorShape {
  readonly code = SignupErrorCode.SLUG_RESERVED;
  readonly field = 'slug';

  constructor(slug: string) {
    super(`Slug '${slug}' is reserved`);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'SlugReservedError';
  }
}

export class TenantNotFoundError extends PlatformDomainError {
  constructor(tenantId: string) {
    super(`Tenant '${tenantId}' not found`, PlatformErrorCode.TENANT_NOT_FOUND);
    this.name = 'TenantNotFoundError';
  }
}

export class TenantInactiveError extends PlatformDomainError {
  constructor(tenantId: string) {
    super(
      `Tenant '${tenantId}' is inactive and cannot be modified`,
      PlatformErrorCode.TENANT_INACTIVE,
    );
    this.name = 'TenantInactiveError';
  }
}

/**
 * The tenant's business timezone is set once, at provisioning, and a manager can never change it
 * (docs/TENANTS_SETTINGS_SCHEMA.md § 3). Billing keeps an immutable snapshot of it
 * (`Subscription.timezone`), so an edit here would silently drift every Billing date; only an
 * operator corrects it, by runbook, updating both rows together (TD61).
 */
export class TenantTimezoneImmutableError extends PlatformDomainError {
  constructor(tenantId: string) {
    super(
      `Tenant '${tenantId}' timezone is set at signup and cannot be changed`,
      PlatformErrorCode.TENANT_TIMEZONE_IMMUTABLE,
      'settings.businessHours.timezone',
    );
    this.name = 'TenantTimezoneImmutableError';
  }
}

export class HotsiteNotFoundError extends PlatformDomainError {
  constructor(tenantId: string) {
    super(`Hotsite config for tenant '${tenantId}' not found`, PlatformErrorCode.HOTSITE_NOT_FOUND);
    this.name = 'HotsiteNotFoundError';
  }
}

export class HotsiteTemplateNotFoundError extends PlatformDomainError {
  constructor(templateId: string) {
    super(
      `Hotsite template '${templateId}' not found`,
      PlatformErrorCode.HOTSITE_TEMPLATE_NOT_FOUND,
    );
    this.name = 'HotsiteTemplateNotFoundError';
  }
}

export class HotsiteImageNotUploadedError extends PlatformDomainError {
  constructor(storagePath: string) {
    super(
      `Image was not found in storage: ${storagePath}`,
      PlatformErrorCode.HOTSITE_IMAGE_NOT_UPLOADED,
    );
    this.name = 'HotsiteImageNotUploadedError';
  }
}

export class HotsiteConfigConcurrentModificationError extends PlatformDomainError {
  constructor() {
    super(
      'This hotsite configuration was changed by another request. Reload it and try again.',
      PlatformErrorCode.HOTSITE_CONCURRENT_MODIFICATION,
    );
    this.name = 'HotsiteConfigConcurrentModificationError';
  }
}

export class LeadFormConfigConcurrentModificationError extends PlatformDomainError {
  constructor() {
    super(
      'This form configuration was changed by another request. Reload it and try again.',
      PlatformErrorCode.LEAD_FORM_CONFIG_CONCURRENT_MODIFICATION,
    );
    this.name = 'LeadFormConfigConcurrentModificationError';
  }
}

/** Thrown from both Tenant.create() and Tenant.updateName() — reused across 2 call sites. */
export class TenantNameRequiredError extends PlatformDomainError {
  constructor() {
    super('Tenant name must not be empty', PlatformErrorCode.TENANT_NAME_REQUIRED, 'name');
    this.name = 'TenantNameRequiredError';
  }
}

export class TenantSlugInvalidError extends PlatformDomainError {
  constructor() {
    super(
      'Tenant slug must only contain lowercase letters, numbers, and hyphens',
      PlatformErrorCode.TENANT_SLUG_INVALID,
      'slug',
    );
    this.name = 'TenantSlugInvalidError';
  }
}

export class HotsiteNoEnabledModulesError extends PlatformDomainError {
  constructor() {
    super(
      'Cannot publish hotsite with no enabled modules',
      PlatformErrorCode.HOTSITE_NO_ENABLED_MODULES,
    );
    this.name = 'HotsiteNoEnabledModulesError';
  }
}

/** Thrown from the required and optional hex-color field loops — reused across both. */
export class HotsiteBrandingColorInvalidError extends PlatformDomainError {
  constructor(field: string) {
    super(
      `${field} must be a valid hex color (e.g. #FF5733)`,
      PlatformErrorCode.HOTSITE_BRANDING_COLOR_INVALID,
      `branding.${field}`,
    );
    this.name = 'HotsiteBrandingColorInvalidError';
  }
}

/** Thrown by validateEnum() — reused across borderRadius/buttonStyle/spacing/shadowStyle/heroBgStyle/dividerStyle. */
export class HotsiteBrandingOptionInvalidError extends PlatformDomainError {
  constructor(field: string, allowed: readonly string[]) {
    super(
      `${field} must be one of: ${allowed.join(', ')}`,
      PlatformErrorCode.HOTSITE_BRANDING_OPTION_INVALID,
      `branding.${field}`,
    );
    this.name = 'HotsiteBrandingOptionInvalidError';
  }
}

export class HotsiteModuleTypeInvalidError extends PlatformDomainError {
  constructor(moduleType: string) {
    super(
      `Unknown hotsite module type: '${moduleType}'`,
      PlatformErrorCode.HOTSITE_MODULE_TYPE_INVALID,
    );
    this.name = 'HotsiteModuleTypeInvalidError';
  }
}

export class HotsiteNavigationNotFirstError extends PlatformDomainError {
  constructor() {
    super(
      'The NAVIGATION module must be the first module of the layout',
      PlatformErrorCode.HOTSITE_NAVIGATION_NOT_FIRST,
      'layout',
    );
    this.name = 'HotsiteNavigationNotFirstError';
  }
}

export class HotsiteNavigationTargetNotEnabledError extends PlatformDomainError {
  constructor(target: string) {
    super(
      `Navigation target '${target}' must be an enabled module of the same layout`,
      PlatformErrorCode.HOTSITE_NAVIGATION_TARGET_NOT_ENABLED,
      'layout',
    );
    this.name = 'HotsiteNavigationTargetNotEnabledError';
  }
}

export class HotsiteModuleDuplicateError extends PlatformDomainError {
  constructor(moduleType: string) {
    super(
      `Hotsite module type '${moduleType}' appears more than once in the layout`,
      PlatformErrorCode.HOTSITE_MODULE_DUPLICATE,
      'layout',
    );
    this.name = 'HotsiteModuleDuplicateError';
  }
}

export class HotsiteModuleOwnerOnlyError extends PlatformDomainError {
  constructor(moduleType: string) {
    super(
      `Hotsite module type '${moduleType}' can only be used by the platform owner tenant`,
      PlatformErrorCode.HOTSITE_MODULE_OWNER_ONLY,
      'layout',
    );
    this.name = 'HotsiteModuleOwnerOnlyError';
  }
}

export class HotsitePresentationNotAllowedError extends PlatformDomainError {
  constructor(moduleType: string) {
    super(
      `Hotsite module type '${moduleType}' does not accept a presentation`,
      PlatformErrorCode.HOTSITE_PRESENTATION_NOT_ALLOWED,
      'layout',
    );
    this.name = 'HotsitePresentationNotAllowedError';
  }
}

export class HotsitePresentationBackgroundNotAllowedError extends PlatformDomainError {
  constructor(moduleType: string) {
    super(
      `Hotsite module type '${moduleType}' has its own background image; presentation.background is not allowed`,
      PlatformErrorCode.HOTSITE_PRESENTATION_BACKGROUND_NOT_ALLOWED,
      'layout',
    );
    this.name = 'HotsitePresentationBackgroundNotAllowedError';
  }
}

export class HotsiteCarouselDaysExceedsMaxAdvanceError extends PlatformDomainError {
  constructor(carouselDays: number, maxBookingAdvanceDays: number) {
    super(
      `carouselDays (${carouselDays}) cannot exceed maxBookingAdvanceDays (${maxBookingAdvanceDays})`,
      PlatformErrorCode.HOTSITE_CAROUSEL_DAYS_EXCEEDS_MAX_ADVANCE,
      'carouselDays',
    );
    this.name = 'HotsiteCarouselDaysExceedsMaxAdvanceError';
  }
}

export class HotsiteSeoTitleTooLongError extends PlatformDomainError {
  constructor(maxLength: number) {
    super(
      `seo.title must be at most ${maxLength} characters`,
      PlatformErrorCode.HOTSITE_SEO_TITLE_TOO_LONG,
      'seo.title',
    );
    this.name = 'HotsiteSeoTitleTooLongError';
  }
}

export class HotsiteSeoDescriptionTooLongError extends PlatformDomainError {
  constructor(maxLength: number) {
    super(
      `seo.description must be at most ${maxLength} characters`,
      PlatformErrorCode.HOTSITE_SEO_DESCRIPTION_TOO_LONG,
      'seo.description',
    );
    this.name = 'HotsiteSeoDescriptionTooLongError';
  }
}

/**
 * Relocated from `domain/value-objects/tenant-settings.vo.ts` (TD23 Story 7) for consistency
 * with every other named platform error living in `domain/errors/`. Kept as a single class
 * with a `code`/`field` constructor param (mirrors AddressValidationError's shape) rather than
 * split into ~23 named subclasses — TenantSettings validates many independent internal fields
 * the same way Address does, not distinct aggregate-level business rules.
 */
export class TenantSettingsValidationError extends PlatformDomainError {
  constructor(message: string, code: PlatformErrorCode, field?: string) {
    super(message, code, field);
    this.name = 'TenantSettingsValidationError';
  }
}
