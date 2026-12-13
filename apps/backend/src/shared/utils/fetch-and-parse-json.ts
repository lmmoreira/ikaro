import { fetch as undiciFetch, type RequestInit } from 'undici';
import { z } from 'zod';
import { GET_RESILIENT_DISPATCHER, POST_RESILIENT_DISPATCHER } from './resilient-dispatchers';

/**
 * Fetches `url`, verifies a 2xx response, parses the body as JSON, and validates it against
 * `schema` — the four-step "call an external JSON API safely" shape this codebase's outbound
 * HTTP clients need (OpenRouter chat completions, OpenRouter credits). Throws a plain `Error`
 * prefixed with `errorLabel` at every failure point (connect failure, non-2xx, invalid JSON,
 * schema mismatch) — callers decide how to handle/log the failure, this helper never swallows
 * one. Uses undici's own Agent + retry interceptors (GET_RESILIENT_DISPATCHER /
 * POST_RESILIENT_DISPATCHER in resilient-dispatchers.ts — see their comments for why they differ), not a hand-rolled
 * retry loop.
 */
export async function fetchAndParseJson<T>(
  url: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  errorLabel: string,
): Promise<T> {
  const dispatcher =
    init.method?.toUpperCase() === 'POST' ? POST_RESILIENT_DISPATCHER : GET_RESILIENT_DISPATCHER;

  let response;
  try {
    response = await undiciFetch(url, { ...init, dispatcher });
  } catch (err) {
    const cause = err instanceof Error ? err.message : String(err);
    throw new Error(`${errorLabel} request failed: ${cause}`);
  }

  if (!response.ok) {
    throw new Error(`${errorLabel} request failed: ${response.status} ${await response.text()}`);
  }

  // Read as text first (rather than response.json()) so the raw body is available to include in
  // the thrown error when it isn't valid JSON — response.json() consumes the body stream and
  // gives no way to inspect what was actually returned once it throws. Truncated to keep one bad
  // response from flooding the error log.
  const rawText = await response.text();
  let responseBody: unknown;
  try {
    responseBody = JSON.parse(rawText);
  } catch {
    throw new Error(
      `${errorLabel} returned a malformed response: invalid JSON: ${rawText.slice(0, 500)}`,
    );
  }

  const parsed = schema.safeParse(responseBody);
  if (!parsed.success) {
    throw new Error(`${errorLabel} returned a malformed response: ${parsed.error.message}`);
  }

  return parsed.data;
}
