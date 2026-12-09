import type {
  SignupResendResponse,
  SignupSessionResponse,
  SignupTenantResponse,
  SlugAvailabilityResponse,
} from '@ikaro/types';
import { bffClient } from '@/shared/lib/api/bff-client';

// The public self-signup calls (UC-127, UC-128), all through the same-origin `/v1` gateway: the
// signup cookie is httpOnly and the gateway is what sets it on the web origin. The BFF `platform`
// slice owns these routes, so the client calls live in the matching web slice. Every verdict (slug
// policy, tax id, Terms version, trial rule) is the backend's: nothing here checks one.

/** The body of `POST /v1/public/signup/tenant`. The visitor's email and name never travel: the BFF reads them from the signup session. */
export interface CreateTenantSignupRequest {
  readonly businessName: string;
  readonly slug: string;
  readonly countryCode: string;
  readonly taxId?: string;
  readonly acceptedTermsVersion?: string;
  readonly turnstileToken: string;
}

// A `401` is the normal "no signup session yet" answer: the caller shows the Google step.
export async function getSignupSession(): Promise<SignupSessionResponse> {
  const { data } = await bffClient.get<SignupSessionResponse>('/public/signup/session');
  return data;
}

export async function getSlugAvailability(slug: string): Promise<SlugAvailabilityResponse> {
  const { data } = await bffClient.get<SlugAvailabilityResponse>(
    '/public/signup/slug-availability',
    { params: { slug } },
  );
  return data;
}

// The gateway allows this one call 40 s (Turnstile, the reservation and the provisioning in one
// request), so the client waits for it: axios has no default timeout.
export async function createTenantSignup(
  body: CreateTenantSignupRequest,
): Promise<SignupTenantResponse> {
  const { data } = await bffClient.post<SignupTenantResponse>('/public/signup/tenant', body);
  return data;
}

export async function resendSignupInvitation(): Promise<SignupResendResponse> {
  const { data } = await bffClient.post<SignupResendResponse>('/public/signup/resend');
  return data;
}
