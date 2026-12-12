import 'server-only';
import { cache } from 'react';
import type { BillingOperatorContextResponse } from '@ikaro/types';
import { bffServerFetch } from '@/shared/lib/api/bff-server';

// Whether the signed-in manager belongs to the platform owner (M26-S42): one read of
// `GET /billing/operator/context`, answered by the backend, which is the only layer that decides it.
// React's `cache` makes a layout and the section's own layout share a single call per render.
//
// Fails CLOSED, unlike the access read next to it: "no usable answer" means "not the owner", so a
// failed read can never show the section to anyone, and the owner simply does not see it until the
// next render. A STAFF session never asks (the route is manager-only).
async function readOperatorContext(token: string): Promise<boolean> {
  try {
    const res = await bffServerFetch(token, '/billing/operator/context', { cache: 'no-store' });
    if (!res.ok) return false;
    const body = (await res.json()) as Partial<BillingOperatorContextResponse> | null;
    return body?.isPlatformOwner === true;
  } catch {
    return false;
  }
}

export const fetchIsPlatformOwner = cache(readOperatorContext);
