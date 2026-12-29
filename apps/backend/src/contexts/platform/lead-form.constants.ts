// Fallbacks for a tenant whose `settings.leadForm` omits a key, resolved as
// `tenant.settings.leadForm?.X ?? DEFAULT_X`. These are tenant-editable settings (UC-042), unlike
// chatbot.constants.ts's platform-wide overrides. Values: docs/TENANTS_SETTINGS_SCHEMA.md §8.
export const DEFAULT_LEAD_FORM_RETENTION_MONTHS = 6;
export const DEFAULT_MAX_SUBMISSIONS_PER_DAY = 100;
export const DEFAULT_MAX_SUBMISSIONS_PER_IP_PER_DAY = 3;
