// The stored hotsite configuration model and its constants. It is what the platform context
// persists, not an API response shape, so it is defined once here (docs/ANTI_PATTERNS.md).
export { HOTSITE_MODULE_FEATURE } from '../enums';
export {
  HOTSITE_IMAGE_PURPOSES,
  HOTSITE_LINK_TARGET_MODULE,
  NAVIGATION_CTA_REQUIRED_MODULE,
  OWNER_ONLY_HOTSITE_MODULE_TYPES,
} from '../hotsite';
export type {
  ContentBlockModuleData,
  HotsiteModulePresentation,
  HotsiteTemplateCapability,
  HotsiteTemplateId,
  NavigationCtaTarget,
  NavigationModuleData,
  ServiceDetailPageSettings,
  ServiceListItemAction,
  TrialSignupCtaModuleData,
} from '../hotsite';
