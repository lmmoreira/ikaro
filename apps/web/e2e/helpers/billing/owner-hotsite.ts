import type { Page } from '@playwright/test';
import { loginAsStaff } from '../auth';
import {
  getHotsiteConfig,
  publishHotsite,
  toUpdateRequest,
  unpublishHotsite,
  updateHotsiteConfig,
} from '../hotsite/hotsite-api';

// Ikaro's OWN hotsite (the seeded `ikaro` tenant, its manager `admin@ikaro.com`) is the only one that may
// carry the `TRIAL_SIGNUP_CTA` section (UC-131) and the one the `/ikaro-trial` pages are branded as. It is
// shared, tenant-wide state that several specs read, so a spec that changes it puts it back
// (`helpers/hotsite/hotsite-api.ts`, the same rule as the tenant settings): the functions below return the
// function that restores what they changed.

export const OWNER_SLUG = 'ikaro';
export const OWNER_MANAGER_EMAIL = 'admin@ikaro.com';

export async function signInAsOwnerManager(page: Page): Promise<void> {
  await loginAsStaff(page, OWNER_MANAGER_EMAIL, OWNER_SLUG);
}

type Restore = () => Promise<void>;

// Adds an enabled signup CTA to the owner's layout and publishes it. The seeded layout has no such
// section (the editor offers it as the extra row only the owner sees).
export async function publishOwnerSignupCta(
  page: Page,
  copy: { title: string; ctaLabel: string },
): Promise<Restore> {
  const before = await getHotsiteConfig(page);
  const original = toUpdateRequest(before);
  const request = toUpdateRequest({
    ...before,
    layout: [
      ...before.layout.filter((module) => module.type !== 'TRIAL_SIGNUP_CTA'),
      { type: 'TRIAL_SIGNUP_CTA', enabled: true, data: copy },
    ],
  });
  await updateHotsiteConfig(page, request);
  await publishHotsite(page);
  return async () => {
    await updateHotsiteConfig(page, original);
    await publishHotsite(page);
  };
}

// The owner's hotsite as a draft: the `/ikaro-trial` pages must still be served (UC-128: independent of
// `isPublished`).
export async function unpublishOwnerHotsite(page: Page): Promise<Restore> {
  await unpublishHotsite(page);
  return async () => {
    await publishHotsite(page);
  };
}

// Takes a snapshot of the owner's saved layout, so a spec that edits it through the editors can put it
// back: the same restore as the two functions above, for a change the spec makes itself.
export async function snapshotOwnerHotsite(page: Page): Promise<Restore> {
  const original = toUpdateRequest(await getHotsiteConfig(page));
  return async () => {
    await updateHotsiteConfig(page, original);
    await publishHotsite(page);
  };
}
