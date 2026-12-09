import { useCallback, useEffect, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { SlugAvailabilityResponse, SlugInvalidReason } from '@ikaro/types';
import { getSlugAvailability } from '@/features/platform/api/signup';
import { ApiError } from '@/shared/lib/api/errors';
import { suggestSlugs } from '../model/slug-suggestions';

// The slug field's live check (UC-127, UC-128). The verdict is the backend's `SlugPolicy`; this hook
// only schedules the calls: debounced, paused while the BFF throttle is on, and cached per slug.
const DEBOUNCE_MS = 400;
// The BFF caps the check at 30 per minute per IP; a `429` without a usable `Retry-After` pauses the
// checks for a minute, the throttle's own window.
const DEFAULT_PAUSE_SECONDS = 60;
const SLUG_STALE_MS = 30_000;

export type SlugCheck =
  | {
      readonly status:
        'idle' | 'checking' | 'paused' | 'available' | 'taken' | 'reserved' | 'error';
    }
  | { readonly status: 'invalid'; readonly reason: SlugInvalidReason };

export interface SlugAvailability {
  readonly check: SlugCheck;
  // Alternatives the backend itself reported free (at most three), only while the slug is taken or
  // reserved: a suggestion is never shown unchecked.
  readonly suggestions: readonly string[];
}

function useDebounced(value: string): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return debounced;
}

// A `429` pauses every check for `Retry-After` seconds, then lets them resume.
function useThrottlePause(): { paused: boolean; onThrottled: (error: ApiError) => void } {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (seconds === null) return undefined;
    const timer = setTimeout(() => setSeconds(null), seconds * 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  const onThrottled = useCallback(
    (error: ApiError) => setSeconds(error.retryAfterSeconds ?? DEFAULT_PAUSE_SECONDS),
    [],
  );
  return { paused: seconds !== null, onThrottled };
}

export function slugAvailabilityKey(slug: string): readonly ['signup', 'slug', string] {
  return ['signup', 'slug', slug];
}

function slugQuery(slug: string, enabled: boolean, onThrottled: (error: ApiError) => void) {
  return {
    queryKey: slugAvailabilityKey(slug),
    queryFn: async (): Promise<SlugAvailabilityResponse> => {
      try {
        return await getSlugAvailability(slug);
      } catch (error) {
        if (error instanceof ApiError && error.status === 429) onThrottled(error);
        throw error;
      }
    },
    enabled,
    retry: false,
    staleTime: SLUG_STALE_MS,
  };
}

interface CheckInputs {
  readonly data: SlugAvailabilityResponse | undefined;
  readonly empty: boolean;
  readonly paused: boolean;
  readonly waiting: boolean;
  readonly failed: boolean;
}

function toCheck({ data, empty, paused, waiting, failed }: CheckInputs): SlugCheck {
  if (empty) return { status: 'idle' };
  if (paused) return { status: 'paused' };
  if (waiting) return { status: 'checking' };
  if (failed) return { status: 'error' };
  if (!data) return { status: 'idle' };
  return data.status === 'invalid'
    ? { status: 'invalid', reason: data.reason }
    : { status: data.status };
}

export function useSlugAvailability(slug: string): SlugAvailability {
  const typed = slug.trim();
  const debounced = useDebounced(typed);
  const { paused, onThrottled } = useThrottlePause();
  const query = useQuery(slugQuery(debounced, debounced !== '' && !paused, onThrottled));

  const check = toCheck({
    data: query.data,
    empty: typed === '',
    paused,
    waiting: typed !== debounced || query.isFetching,
    failed: query.isError,
  });
  const wantsSuggestions = check.status === 'taken' || check.status === 'reserved';
  const candidates = wantsSuggestions ? suggestSlugs(debounced) : [];
  const answers = useQueries({
    queries: candidates.map((candidate) => slugQuery(candidate, !paused, onThrottled)),
  });
  const suggestions = candidates.filter((_, index) => answers[index]?.data?.status === 'available');

  return { check, suggestions };
}
