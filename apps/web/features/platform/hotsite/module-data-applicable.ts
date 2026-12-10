import {
  ContentBlockModuleDataSchema,
  HotsiteModulePresentationSchema,
  NavigationModuleDataSchema,
  TrialSignupCtaModuleDataSchema,
  type HotsiteModuleType,
} from '@ikaro/types';
import { splitPresentation } from './module-presentation';

// NAVIGATION, CONTENT_BLOCK and TRIAL_SIGNUP_CTA are the strict, closed shapes a panel can leave
// momentarily incomplete (a collage with fewer than two images, a navigation item with no label, an
// emptied call-to-action title), and any module's `presentation` can hold a half-typed colour. The
// client drops a module whose data does not parse, and the backend would refuse the save, so such
// a buffer is never committed and the panel says what is missing.
export function isModuleDataApplicable(
  type: HotsiteModuleType,
  localData: Record<string, unknown>,
): boolean {
  const { data, presentation } = splitPresentation(localData);
  if (
    presentation !== undefined &&
    !HotsiteModulePresentationSchema.safeParse(presentation).success
  ) {
    return false;
  }
  if (type === 'NAVIGATION') return NavigationModuleDataSchema.safeParse(data).success;
  if (type === 'CONTENT_BLOCK') return ContentBlockModuleDataSchema.safeParse(data).success;
  if (type === 'TRIAL_SIGNUP_CTA') return TrialSignupCtaModuleDataSchema.safeParse(data).success;
  return true;
}
