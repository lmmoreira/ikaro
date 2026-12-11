import { expect, type Page } from '@playwright/test';
import { BFF_URL, INTERNAL_API_KEY, WEB_INTERNAL_KEY } from '../auth/shared';
import { loginAsStaff } from '../auth/staff-login';
import { assertCleanClockNow } from './billing-clock';
import type { SignupIdentity } from './signup-data';

// The self-signup journey of `/ikaro-trial` (UC-127) as a visitor lives it, shared by
// `ikaro-trial-signup.spec.ts` and `billing-self-signup-loop.spec.ts`. Google cannot run in an E2E, so
// the Google step is the dev/test signup-session issuer (`POST /auth/dev-signup-session`, gated like
// dev-login); Turnstile is Cloudflare's always-pass TEST sitekey, which never shows an interactive
// challenge, so a spec waits on the widget's hidden response input, not on an iframe
// (`docs/CI_TRAPS.md` § Cloudflare Turnstile's test sitekey).

// Gives the browser the signed signup-session cookie the Google step would have set. `page.request`
// shares the page's cookie jar, so the cookie reaches the web app and the `/v1` gateway.
export async function startSignupSession(page: Page, identity: SignupIdentity): Promise<void> {
  const res = await page.request.post(`${BFF_URL}/auth/dev-signup-session`, {
    headers: { 'X-Internal-Key': INTERNAL_API_KEY!, 'X-Web-Internal-Key': WEB_INTERNAL_KEY! },
    data: { email: identity.email, name: identity.name, googleSub: identity.googleSub },
  });
  if (!res.ok()) throw new Error(`dev-signup-session failed: ${res.status()} ${await res.text()}`);
}

export async function waitForTurnstileToken(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        (await page
          .locator('input[name="cf-turnstile-response"]')
          .first()
          .inputValue()
          .catch(() => '')) !== '',
      { message: 'the Turnstile test widget to answer', timeout: 30_000 },
    )
    .toBe(true);
}

export async function fillSignupForm(page: Page, identity: SignupIdentity): Promise<void> {
  await page.locator('#trial-business-name').fill(identity.businessName);
  // Leaving the name derives the site address from it; the address is then replaced by the one this
  // run reserved, and the field must hold exactly that before the form is submitted.
  await page.locator('#trial-business-name').blur();
  const slug = page.getByTestId('trial-slug');
  await expect(slug).not.toHaveValue('');
  await slug.fill(identity.slug);
  await expect(slug).toHaveValue(identity.slug);
  await page.locator('#trial-tax-id').fill(identity.cpf);
  await page.getByTestId('trial-terms').check();
}

// Submits the filled form once the widget has answered and waits for the account-created page, the
// slug carried in its address.
export async function submitSignupForm(page: Page, identity: SignupIdentity): Promise<void> {
  await waitForTurnstileToken(page);
  await expect(page.getByTestId('trial-submit')).toBeEnabled();
  await page.getByTestId('trial-submit').click();
  await expect(page).toHaveURL(
    new RegExp(`/ikaro-trial/account-created\\?tenant=${identity.slug}`),
    {
      timeout: 60_000,
    },
  );
}

// A visitor signs up from `/ikaro-trial/signup` with a dev signup session. The tenant is created by the
// real signup route (Turnstile verified by the backend, slug and tax id judged, the trial rule applied).
export async function signUpThroughUi(page: Page, identity: SignupIdentity): Promise<void> {
  // A tenant born while the dev clock is moved outside a clock scope would start in the wrong time.
  await assertCleanClockNow();
  await startSignupSession(page, identity);
  await page.goto('/ikaro-trial/signup');
  await expect(page.getByTestId('trial-signup-form')).toBeVisible();
  await fillSignupForm(page, identity);
  await submitSignupForm(page, identity);
}

// The first manager signs in through the dev login, the stand-in for the "Entrar com Google" click that
// Google would complete. The manager is created by an event handler after the signup answered, so the
// login is retried until the row exists. Returns the new tenant's id.
export async function signInFirstManager(page: Page, identity: SignupIdentity): Promise<string> {
  let tenantId = '';
  let lastError = 'no attempt made';
  try {
    await expect
      .poll(
        async () => {
          try {
            tenantId = (await loginAsStaff(page, identity.email, identity.slug)).tenantId;
            return true;
          } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
            return false;
          }
        },
        { message: `the first manager of ${identity.slug} to exist`, timeout: 30_000 },
      )
      .toBe(true);
  } catch (error) {
    // The poll only knows "false"; the reason the login kept failing is what a reader needs.
    throw new Error(
      `${identity.slug}'s first manager never signed in (last login error: ${lastError})`,
      {
        cause: error,
      },
    );
  }
  return tenantId;
}
