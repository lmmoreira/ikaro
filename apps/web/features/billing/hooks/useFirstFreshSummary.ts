import { useBillingSummary } from './useBillingSummary';
import { useFirstValue } from './useFirstValue';

// The summary a billing confirmation page words itself from. The wording must come from a reading taken
// after the page opened and that SUCCEEDED, never from a cache an earlier visit left behind: a failed
// refetch keeps the old data and sets `isError`, and an old reading can state terms that are no longer
// true (a payment landed since). So the page waits for the refetch, and when it fails it shows the load
// error with a retry instead of a confirmation. The first such reading is kept for good.
export function useFirstFreshSummary() {
  const query = useBillingSummary();
  const reading = query.isFetchedAfterMount && !query.isError ? query.data : undefined;
  const summary = useFirstValue(reading);
  return { summary, isError: query.isError, refetch: query.refetch };
}
