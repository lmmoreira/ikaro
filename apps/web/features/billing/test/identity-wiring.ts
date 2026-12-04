import { act, renderHook } from '@testing-library/react';
import { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import type { IdentityFieldWiring } from '../hooks/useBillingIdentityForm';

// The real field wiring of `useFormFeedback`, with the given field errors already set, for a spec that
// draws one field or the address fieldset on its own.
export function makeIdentityWiring(errors: Record<string, string> = {}): IdentityFieldWiring {
  const { result } = renderHook(() => useFormFeedback());
  act(() => result.current.setFieldErrors(errors));
  const { fieldProps, fieldErrors, fieldErrorId } = result.current;
  return { fieldProps, fieldErrors, fieldErrorId };
}
